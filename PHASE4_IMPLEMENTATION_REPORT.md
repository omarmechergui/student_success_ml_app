# Phase 4 — Controlled Production Integration Report

**Date:** 2026-11-26  
**Approved Dataset:** `student_data_original.csv` (`395` rows × `33` columns; `265` Success, `130` Failure; `30` early features, `G1`/`G2`/`G3` excluded)  
**Approved Production Model:** `Random Forest` (`n_estimators=200, max_depth=8, random_state=42, class_weight=None`)  
**Decision Threshold:** `P(Failure) >= 0.30`

---

## 1. Files Modified

- `src/predict.py` — Added `PRODUCTION_FAILURE_THRESHOLD = 0.30`, `threshold_used` on `PredictionOutput`, and thresholded classification inside `predict_student()` using `pipeline.predict_proba()` + `pipeline.classes_` index lookup.
- `app.py` — Updated `get_ready_predictor()` to refit the frozen `Random Forest` pipeline on all `395` approved original records (removing test-set model selection), and updated `page_predict_student()` to apply `failure_threshold=0.30`, display both Pass and Fail probabilities, and explain the 30% early-warning threshold.
- `tests/test_pipeline.py` — Added `test_threshold_boundaries_and_reordered_classes` (`0.299`, `0.300`, `0.301`, reordered `classes_ = [1, 0]`, invalid threshold) and `test_production_predictor_is_random_forest_on_395_rows`.
- `tests/test_ui_app.py` — Updated assertions to verify both Pass/Fail probabilities and the `30% threshold` explanation appear.

*(Original `student_data_original.csv` and `student_data.csv` were never modified; the 4-page UI design and architecture were preserved.)*

---

## 2. Production Model Configuration & Training Methodology

- **Model:** `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42, class_weight=None)` inside a Scikit-learn `Pipeline` with `ColumnTransformer` (`SimpleImputer(median)` for `13` numerical columns, `SimpleImputer(most_frequent)` + `OneHotEncoder(handle_unknown="ignore")` for `17` categorical columns).
- **Training Methodology:**
  - Historical held-out evaluation (Phase 3, 80/20 stratified split, `316` train / `79` test) selected `Random Forest (baseline)` at `P(Failure) >= 0.30` via training-only 5-fold CV (`CV Failure F1 = 0.565`, single-shot Test `Failure Recall = 0.538`, `Failure F1 = 0.467`, `Accuracy = 0.595`).
  - For production deployment, a fresh `Pipeline` with that frozen configuration was refitted on **all `395` verified original records** (`student_data_original.csv`).
  - **Distinction:** Because all `395` rows are used for the final production fit, the refitted production model does **not** have a separate independent held-out test score; Phase 3's held-out metrics (`Failure Recall = 0.538`, `Accuracy = 0.595` on `n=79`) remain the historical reference.

---

## 3. Probability Extraction & Threshold Implementation

- `predict_student()` in `src/predict.py`:
  1. Validates `0.0 < failure_threshold < 1.0`.
  2. Calls `pipeline.predict_proba(input_df)[0]`.
  3. Looks up `classes = list(pipeline.classes_)` and extracts `prob_failure = float(probs[classes.index(0)])` and `prob_success = float(probs[classes.index(1)])` (never assumes column `0` is class `0`).
  4. Classifies `pred_class = 0 if prob_failure >= failure_threshold else 1` (`pipeline.predict()` never overrides the threshold).

---

## 4. Before / After Behavior

| Aspect | Before Phase 4 | After Phase 4 |
| :--- | :--- | :--- |
| Model Selection | Trained 4 models and picked via `X_test` Pass F1 (`Decision Tree`) | Directly refits frozen `Random Forest` on all `395` rows |
| Decision Rule | `pipeline.predict()` (`0.50` default cutoff) | `P(Failure) >= 0.30` via `predict_proba()` + `classes_` |
| Probability Display | Single percentage (`"Estimated probability: X%"`) | Shows both Passing % and Failing % + 30% threshold explanation |

---

## 5. Automated Test Results

Command: `MPLBACKEND=Agg python -m pytest -v` → **`11 passed, 3 warnings in 5.79s`**:
- `tests/test_audit.py`: `4 / 4` passed
- `tests/test_pipeline.py`: `6 / 6` passed (including `0.299` → `1`, `0.300` → `0`, `0.301` → `0`, reordered `classes_ = [1, 0]`, and `RandomForestClassifier` verification on `395` rows / `30` features)
- `tests/test_ui_app.py`: `1 / 1` passed

---

## 6. Live Browser QA Results (`http://localhost:8506`)

Verified all 4 pages in a real browser (`visited_origins: http://localhost:8506`, `blocked_origins: none`):
1. **Home:** Title `"Student Success Predictor"`, 3-step guide, Dataset Overview (`395 students`, `265 students passed`, `130 students failed`), and **Start Prediction** button navigated to **Predict a Student**.
2. **Explore Students:** Summary cards (`395`, `265`, `130`), table loaded (`Showing 395 of 395 students`), filtering by `Failed` updated to `Showing 130 of 395 students`.
3. **Understand Student Patterns:** All 3 charts (*Study Time vs Success Rate*, *Previous Failures vs Success Rate*, *Absences vs Student Results*) rendered cleanly.
4. **Predict a Student:**
   - **Default student profile:** `Estimated probability of failing: 33% | Estimated probability of passing: 67%` → **`Prediction: At Risk of Failing`** (correctly triggered by `33% >= 30%`), with both the 30% threshold explanation and early-warning disclaimer visible.
   - **At-risk student profile (`Previous Failed Classes = 2`, `Number of School Absences = 15`):** `Estimated probability of failing: 66% | Estimated probability of passing: 34%` → **`Prediction: At Risk of Failing`**, with matching `"Why?"` explanations.

---

## 7. Known Limitations & Remaining Risks

- **Conservative False-Alarm Rate:** At `P(Failure) >= 0.30`, the default example profile (`failures=0`, `studytime=2`, `absences=4`) already estimates `33%` failure risk and is flagged `"At Risk of Failing"`, consistent with the Phase 3 test false-alarm rate (`20/53`).
- **Small Sample Size (`395` rows):** Probability estimates have natural variance; predictions are **decision-support estimates**, never definitive assessments of a student's ability or future.
- **No Separate Post-Refit Test Score:** Historical held-out metrics (`53.8%` Failure Recall, `59.5%` Accuracy) come from the Phase 3 `316`/`79` split prior to refitting on all `395` rows.
