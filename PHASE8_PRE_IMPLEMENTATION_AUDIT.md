# Phase 8 — Pre-Implementation Source Code Audit & Plan

**Date:** 2026-11-26  
**Project Directory:** `C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app`  
**Mode:** Audit-only (no production files, datasets, or models modified)

---

## 1. Verified Source Code & Environment Findings

- **Runtime Versions:** `scikit-learn 1.9.1`, `pandas 3.1.1`, `numpy 2.5.5`, `joblib 1.6.0`, `streamlit 1.67.0`. (`xgboost` and `lightgbm` are not installed; Scikit-learn provides `LogisticRegression`, `RandomForestClassifier`, `ExtraTreesClassifier`, `HistGradientBoostingClassifier`, `GradientBoostingClassifier`, `SVC`, `KNeighborsClassifier`, `DecisionTreeClassifier`, `AdaBoostClassifier`, and `DummyClassifier`.)
- **Current Architecture:**
  - `app.py`: 4-page Streamlit UI (`Home`, `Explore Students`, `Understand Student Patterns`, `Predict a Student`). `DATA_PATH = student_data_original.csv` (`395 × 33`). `get_ready_predictor()` caches via `@st.cache_resource` and refits `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42)` on all `395` rows (`30` early features; `G1`, `G2`, `G3` excluded).
  - `src/data_loader.py`: Defines `TARGET_COLUMN = "result"` (`1` if `G3 >= 10` else `0`), `LEAKAGE_COLUMNS = ["G1", "G2", "G3"]`, and column metadata.
  - `src/preprocessing.py`: `prepare_features_and_target()` drops `G1`, `G2`, `G3`, `result` (`X` has `13` numerical + `17` categorical = `30` features). `build_preprocessor()` creates an unfitted `ColumnTransformer` (`SimpleImputer(median)` + optional `StandardScaler`, `SimpleImputer(most_frequent)` + `OneHotEncoder(handle_unknown="ignore")`).
  - `src/train.py`: `MODEL_CATALOG` defines `Logistic Regression`, `Decision Tree`, `Random Forest`, `K-Nearest Neighbors (KNN)` wrapped in `Pipeline`.
  - `src/evaluate.py`: Computes Accuracy, Precision, Recall, F1, Failure Recall (`pos_label=0`), ROC-AUC, and Confusion Matrix.
  - `src/predict.py`: `PRODUCTION_FAILURE_THRESHOLD = 0.30`; `predict_student()` extracts `prob_failure` via `pipeline.classes_.index(0)` and classifies `0` if `prob_failure >= failure_threshold`.
  - `tests/`: `11` passing tests (`4` in `test_audit.py`, `6` in `test_pipeline.py`, `1` in `test_ui_app.py`).

---

## 2. Mid-Term `G1` Verification

- **Definition:** In `src/data_loader.py`, `G1` is `"First period grade (0 to 20)"` from the UCI Portuguese secondary math dataset (`G1` → 1st period, `G2` → 2nd period, `G3` → final grade).
- **Observed Statistics (`student_data_original.csv`, `n = 395`):** `G1` ranges `3..19` (mean `10.91`, median `11.0`); `corr(G1, G3) = 0.8015`, `corr(G1, G3 >= 10) = 0.6650`.
- **Availability Assumption & Limitation:** `G1` is available **only after the first grading period** (mid-term), **not** at the start of the academic year. `G2` and `G3` remain strictly excluded in both modes.

---

## 3. Confirmed Issues & Risks

1. **Single-Mode Preprocessing (`src/preprocessing.py`):** `prepare_features_and_target()` hardcodes dropping `["G1", "G2", "G3"]`. Supporting Mode B (Mid-Term) requires an explicit mode parameter so Mode A drops `["G1", "G2", "G3"]` and Mode B drops `["G2", "G3"]` with strict assertions.
2. **Test-Set Exhaustion:** The single fixed 80/20 split (`n = 79`) has already informed Phases 2–7. Phase 8 must use **Nested Stratified 5×5 Cross-Validation** (`outer=5`, `inner=5`) with identical outer folds for Early and Mid-Term comparisons, treating `n = 79` only as historical reference.
3. **No Saved Mid-Term Artifact:** Adding `models/` with `joblib` serialization (and explicit `joblib>=1.3.0` in `requirements.txt`) ensures Mode B's selected pipeline and threshold can be loaded reproducibly without re-running nested CV on Streamlit startup.
4. **Explanation Helper (`src/predict.py`):** `explain_student_inputs()` currently ignores `G1`; Mid-Term mode needs `G1`-aware plain-English explanations.

---

## 4. Reusable Files vs Proposed Changes

- **Reusable As-Is:** `student_data_original.csv`, `src/data_loader.py`, `src/charts.py`, `assets/style.css`, `.streamlit/config.toml`, `tests/test_audit.py`.
- **New Files Proposed (upon approval):**
  - `src/phase8_experiments.py` — Nested Stratified 5×5 CV engine for Mode A (Early) & Mode B (Mid-Term), feature engineering & permutation importance analysis, calibration & inner-fold threshold selection.
  - `models/midterm_pipeline.joblib` & `models/midterm_metadata.json` — Saved Mid-Term artifact (only if Mode B is validated and approved).
  - `tests/test_phase8.py` — Data, pipeline, prediction, mode-isolation, and regression tests for both modes.
  - Reports: `PHASE8_MODEL_EXPERIMENTS_REPORT.md`, `PHASE8_NESTED_CV_EVALUATION.md`, `PHASE8_FINAL_RECOMMENDATION.md`, `PHASE8_TESTING_REPORT.md`.
- **Minimal Modifications Proposed (upon approval):**
  - `src/preprocessing.py` — Add mode-aware `prepare_features_for_mode(df, mode="early"|"midterm")` preserving existing `prepare_features_and_target()` unchanged.
  - `src/predict.py` — Support `G1` explanation in `explain_student_inputs()` when `mode="midterm"`.
  - `app.py` — On **Predict a Student** (Page 4) only, add a simple mode selector (`Start of Year (Early)` vs `After 1st Period Grade (Mid-Term)`) while preserving the 4-page layout and Mode A's exact `Random Forest` (`th=0.30`).

---

## 5. Exact Implementation Plan & Safeguards (Revised — Awaiting Final Approval)

### Safeguard 1 — Strict Nested Stratified 5×5 Cross-Validation
- **Outer Loop:** `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` — used **exclusively** for final generalization evaluation. Outer splits are **identical** for Mode A (Early) and Mode B (Mid-Term).
- **Inner Loop:** `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` inside each outer training fold — **all** model selection, hyperparameter tuning, feature selection, probability calibration, and threshold selection occur strictly inside the inner loop.
- **Reporting:** Fold-level results (all 5 outer folds), mean, standard deviation, and 95% confidence intervals, compared against `DummyClassifier` baselines.

### Safeguard 2 — Explicit Failure-Detection Threshold Objective (Inner-Fold Only)
- Thresholds (`0.30, 0.35, 0.40, 0.45, 0.50, 0.55`) are evaluated **exclusively on inner-fold OOF predictions** (never outer folds or Accuracy alone).
- **Selection Objective:** Maximize **Inner-CV Failure F1 (`pos_label=0`)** + **Balanced Accuracy** tie-breaker, subject to **Failure Recall >= 0.55** (Early/Mid-Term risk detection priority) and **FPR <= 0.35** (or highest Failure F1 with `Failure Precision >= 0.45` if no candidate satisfies both, documented transparently).

### Safeguard 3 — `G1` Availability Assumption & Deployment Gate
- `G1` represents the first-period grade (`0–20`) and is **assumed available only when Mid-Term Prediction is performed** (after period 1, before `G2`/`G3` exist).
- Deployment readiness for Mode B is **not** claimed unless this timing assumption holds in the school's workflow and Nested CV demonstrates a reliable, statistically supported improvement over Mode A.

### Safeguard 4 — Existing Early Production Model Protection
- **Mode A (Early Prediction)** remains **100% unchanged**: `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42, class_weight=None)` with `P(Failure) >= 0.30`, `30` early features (`G1`, `G2`, `G3` excluded), and identical prediction behavior.

### Safeguard 5 — Final Mid-Term Training & Isolated Artifact Persistence
- Only if Mode B is validated as reliably superior:
  - Train the selected Mid-Term `Pipeline` (preprocessing + classifier) on all `395` approved original records (`30` early features + `G1`, strictly excluding `G2`, `G3`).
  - Save independently to `models/midterm_pipeline.joblib` + `models/midterm_metadata.json` (storing exact threshold, feature list/schema, and hyperparameters).
  - Verify programmatically that the loaded `joblib` artifact produces **exact identical predictions and probabilities** (`np.allclose`) to the in-memory fitted pipeline. Never mix Early and Mid-Term artifacts.

### Safeguard 6 — Controlled UI Integration, Automated Tests & Browser QA
- Preserve the existing 4 Streamlit pages (`Home`, `Explore Students`, `Understand Student Patterns`, `Predict a Student`) and visual design.
- Add the Mode A / Mode B selector **only** inside Page 4 (`Predict a Student`), clearly explaining Early vs Mid-Term timing, failure probability, risk classification, and limitations.
- Run all existing + new `pytest` suites (`tests/test_phase8.py`) and perform live Browser QA across all 4 pages and both modes.

### Safeguard 7 — Honest Final Decision
- Do **not** force `80%` Accuracy. If Mid-Term does not demonstrate reliable improvement, report that honestly.

### Execution Sequence (Upon Final Approval)
1. Implement `src/phase8_experiments.py` and run Strict Nested 5×5 CV + Permutation Importance + Calibration analysis for Mode A & Mode B.
2. Generate `PHASE8_MODEL_EXPERIMENTS_REPORT.md`, `PHASE8_NESTED_CV_EVALUATION.md`, and `PHASE8_FINAL_RECOMMENDATION.md`.
3. Train & save `models/midterm_pipeline.joblib` (with parity check) if justified, update `src/preprocessing.py`, `src/predict.py`, and `app.py` (Page 4 only), add `tests/test_phase8.py`, run full `pytest`, perform live Browser QA, and write `PHASE8_TESTING_REPORT.md`.
