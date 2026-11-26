# Phase 4 Pre-Implementation Audit — Student Success Predictor

**Audit Date:** 2026-11-26  
**Project Directory:** `C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app`  
**Mode:** Read-only pre-implementation audit (no code, datasets, tests, or configs modified)  
**Target Production Configuration:** `Random Forest` (`n_estimators=200, max_depth=8, random_state=42, class_weight=None`) with `P(Failure) >= 0.30`

---

## 1. Executive Summary

- **Repository & Reports:** All 7 prior reports exist and match the current codebase. Git is not initialized (`fatal: not a git repository`).
- **Dataset Integrity:** Active `DATA_PATH` points to `student_data_original.csv` (`395 × 33`, `0` missing values, `0` exact duplicates, `0` early-feature duplicates, `265` Pass / `130` Fail, `30` early features with `G1/G2/G3` excluded).
- **Critical Production Gaps Found:**
  1. `app.py` (`get_ready_predictor`) currently selects the active model using **test-set Pass F1** (which picks **Decision Tree**, NOT **Random Forest**).
  2. `src/predict.py` (`predict_student`) uses `pipeline.predict()` (hardcoded `0.50` cutoff) instead of applying `P(Failure) >= 0.30` via `predict_proba()` + `classes_.index(0)`.
  3. `app.py` (`page_predict_student`) displays `"Estimated probability: {prob_pct}%"` without distinguishing risk probability from pass probability when a `30%` risk threshold triggers.
  4. Automated tests lack coverage for `failure_threshold=0.30` boundary behavior (`< 0.30`, `== 0.30`, `> 0.30`) and `classes_` ordering safety.

---

## 2. Actual Repository Structure

```text
student_success_ml_app/
├── .streamlit/config.toml
├── assets/style.css
├── audit_results/                 # 7 PNGs + 4 CSVs from Dataset Audit
├── src/
│   ├── __init__.py
│   ├── audit.py
│   ├── charts.py
│   ├── concepts.py
│   ├── data_loader.py
│   ├── evaluate.py
│   ├── predict.py
│   ├── preprocessing.py
│   └── train.py
├── tests/
│   ├── test_audit.py
│   ├── test_pipeline.py
│   └── test_ui_app.py
├── app.py
├── requirements.txt
├── README.md
├── student_data.csv               # 790-row augmented file (not active)
├── student_data_original.csv      # 395-row verified original (active)
└── [7 Markdown reports]
```

- **4-Page Streamlit UI (`app.py`):** `Home`, `Explore Students`, `Understand Student Patterns`, `Predict a Student`.
- **Dependencies (`requirements.txt`):** `streamlit>=1.35.0`, `pandas>=2.1.0`, `numpy>=1.26.0`, `matplotlib>=3.8.0`, `seaborn>=0.13.0`, `scikit-learn>=1.4.0`.

---

## 3. Existing Implementation Analysis

- **`app.py` (`get_ready_predictor`, lines 99–121):**
  - Cached via `@st.cache_resource(show_spinner=False)` (does **not** retrain on every Streamlit rerun; does **not** store the pipeline in `st.session_state`).
  - Loads `student_data_original.csv`, splits 80/20 stratified (`random_state=42`), trains all 4 models in `MODEL_CATALOG`, evaluates on `X_test`, and picks `select_best_model(evals, metric="F1-score")`.
- **`src/train.py`:** `Random Forest` is defined as `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42)` (`class_weight=None`) with `scale_numeric=False`.
- **`src/predict.py`:**
  - `build_feature_schema()` builds metadata for all `30` early features.
  - `validate_and_align_input()` validates numeric ranges/finiteness and fills/aligns categoricals safely (`OneHotEncoder(handle_unknown="ignore")`).
  - `predict_student()` computes `prob_failure` and `prob_success` using `pipeline.classes_.index(0)` and `.index(1)`, but uses `pipeline.predict(input_df)[0]` for `predicted_class`.

---

## 4. Report Consistency Analysis

All 7 expected reports exist and are consistent with the codebase:
1. `DATASET_AUDIT_REPORT.md` (`12,060` bytes) — accurately documents the 790-row audit.
2. `DATASET_PROVENANCE_REPORT.md` (`8,691` bytes) — accurately documents `(i, i+395)` pairs.
3. `ORIGINAL_DATASET_VERIFICATION.md` (`2,977` bytes) — accurately documents `student_data_original.csv`.
4. `DATASET_SWITCH_REPORT.md` (`3,535` bytes) — accurately documents switching `app.py` and `test_pipeline.py` to `student_data_original.csv`.
5. `MODEL_EVALUATION_REPORT.md` (`8,504` bytes) — accurately documents Phase 2 baseline results.
6. `MODEL_IMPROVEMENT_REPORT.md` (`6,977` bytes) — accurately documents Phase 3 CV + single-shot test results (`TP=14, FN=12, FP=20, TN=33`).
7. `PHASE3_FINAL_VERIFICATION.md` (`6,083` bytes) — accurately documents OOF audit, threshold optimism, and production gaps.

---

## 5. Dataset Integrity Verification

Observed directly on active `app.DATA_PATH` (`student_data_original.csv`):
- **Shape:** `(395, 33)`
- **Missing Values:** `0`
- **Exact Duplicates:** `0` | **Early-Feature Duplicates (`G1–G3` excluded):** `0`
- **Target Distribution (`G3 >= 10`):** `265` Pass (`67.09%`), `130` Fail (`32.91%`)
- **Features in `X`:** `30` (`G1`, `G2`, `G3` excluded: `[]` leaked)
- **790-row `student_data.csv`:** Untouched and unused by `app.py`.

---

## 6. Model Configuration Verification (10-Point Checklist)

1. **Is the active model actually Random Forest?** **NO** — `app.py` currently selects `Decision Tree` via test-set Pass F1.
2. **Preprocessing inside Scikit-learn `Pipeline`?** **YES** (`ColumnTransformer` inside `Pipeline`).
3. **Probability extracted via `predict_proba()`?** **YES** (`src/predict.py`).
4. **Class `0` identified via `model.classes_`?** **YES** (`classes.index(0)` in `src/predict.py`).
5. **Threshold `0.30` applied to class `0` probability?** **NO** — `predict_student` uses `pipeline.predict()` (`0.50` default).
6. **Final prediction consistent with displayed probability?** Currently yes at `0.50`; at `0.30`, `page_predict_student` must clarify `"Risk of Failing: 35% (Chance of Passing: 65%)"` so beginners aren't confused when `35%` triggers `"At Risk of Failing"`.
7. **`G1`, `G2`, `G3` excluded from prediction inputs?** **YES**.
8. **Accidentally selecting model using test-set performance?** **YES** (`app.py` lines 118–119).
9. **Threshold selection using test-set predictions?** **NO** (`0.30` was chosen via training-only OOF CV).
10. **Reproducible training & evaluation?** **YES** (`random_state=42`).

---

## 7. Probability & Threshold Logic Audit

Current flow: `Streamlit form` → `validate_and_align_input` → `Pipeline(ColumnTransformer + Classifier)` → `pipeline.predict()` (0.50 cutoff) + `predict_proba()` → `page_predict_student`.  
**Gap:** `predict_student` must compute `pred_class = 0 if prob_failure >= failure_threshold else 1` directly from `prob_failure` (`classes.index(0)`), and `PredictionOutput` should record `threshold_used` for full transparency.

---

## 8. Data Leakage Audit

- **Feature Leakage:** **PASS** (`G1`, `G2`, `G3` never enter `X`).
- **Preprocessing Leakage:** **PASS** (`ColumnTransformer` fitted only on `X_train` inside `Pipeline`).
- **Model Selection Leakage in `app.py`:** **WARNING** — `get_ready_predictor` currently evaluates all 4 models on `X_test` to pick `best_name`. Switching `get_ready_predictor` to train the CV-selected `Random Forest` directly eliminates test-set model selection from production startup.

---

## 9. Production Integration Gaps

1. `app.py` (`get_ready_predictor`) trains 4 models and selects via `X_test` Pass F1 instead of using `train_single_model("Random Forest", ...)`.
2. `src/predict.py` (`predict_student`) lacks `failure_threshold: float = 0.50` and relies on `pipeline.predict()`.
3. `app.py` (`page_predict_student`) hardcodes single-probability display (`"Estimated probability: {prob_pct}%"`), which can confuse users when `P(Failure) = 35%` flags `"At Risk of Failing"`.

---

## 10. Automated Test Coverage Gaps

Existing `9` tests (`test_audit.py`, `test_pipeline.py`, `test_ui_app.py`) do **not** cover:
- Exact threshold boundary `P(Failure) == 0.30` → class `0` (`At Risk of Failing`).
- `P(Failure) = 0.299` → class `1` (`Likely to Pass`) and `P(Failure) = 0.301` → class `0`.
- Reordered `classes_` (`[1, 0]` vs `[0, 1]`) probability extraction.
- Consistency between `PredictionOutput.predicted_class` and `prob_failure >= 0.30`.
- UI verification that `"At Risk of Failing"` displays clear risk/pass wording at `th=0.30`.

---

## 11. Exact Phase 4 Implementation Roadmap

| Sub-Phase | Target Files | Current Problem | Proposed Change | Verification & Risks |
| :--- | :--- | :--- | :--- | :--- |
| **4A — Production Prediction Logic** | `src/predict.py` | `predict_student` uses `pipeline.predict()` (`0.50` cutoff) | Add `failure_threshold: float = 0.50` (validated `0 < th < 1`), derive `pred_class = 0 if prob_failure >= failure_threshold else 1` using `classes_.index(0)` | Unit test `< 0.30`, `== 0.30`, `> 0.30`, `[1,0]` classes; Risk: backward compatibility if callers expect default `0.50` (keep default `0.50`) |
| **4B — Model & Probability Consistency** | `app.py` (`get_ready_predictor`) | Trains 4 models and picks via `X_test` Pass F1 (picks Decision Tree) | Train `Random Forest` (`n_estimators=200, max_depth=8, random_state=42`) directly via `train_single_model` on `X_train` (or full `395` rows — see Section 12) | Verify returned pipeline is `RandomForestClassifier` with `n_estimators=200, max_depth=8`; Risk: cache invalidation on restart |
| **4C — UI Integration & Risk Explanation** | `app.py` (`page_predict_student`) | Displays single `"Estimated probability: X%"` without explaining `30%` risk threshold | Pass `failure_threshold=0.30`; show `"Estimated risk of failing: X%"` + `"Estimated chance of passing: Y%"` and a clear note on early-support threshold | Verify all 4 pages keep exact existing design; Risk: none to UI layout |
| **4D — Automated Regression Tests** | `tests/test_pipeline.py`, `tests/test_ui_app.py` | No tests for `0.30` threshold or `Random Forest` selection | Add unit tests for `0.29 / 0.30 / 0.31`, `classes_` lookup, invalid threshold, and UI prediction output | Run `MPLBACKEND=Agg python -m pytest -v` (all tests pass) |
| **4E — Human-Style Browser QA** | Live app (`localhost`) | Needs live verification after Phase 4A–4C | Start Streamlit, test all 4 pages + pass & at-risk student forms in browser | Verify HTTP 200 and expected UI text/probabilities |
| **4F — Final Technical Report** | `PHASE4_INTEGRATION_REPORT.md` | N/A | Document all Phase 4 changes, test results, and live QA evidence | Review against actual tool outputs |

---

## 12. Risks & Unresolved Questions

1. **Train Split vs Full `395` Rows for Final Production Fit:** Currently `get_ready_predictor` trains on `80%` (`316` rows). Should Phase 4B fit `Random Forest` on `X_train` (`316` rows, matching Phase 3 evaluation) or on all `395` rows of `student_data_original.csv` for maximum production data? *(Recommendation: keep `X_train` `316` rows if you want exact parity with Phase 3 test metrics, or fit on all `395` rows for deployment.)*
2. **False Alarm Tolerance (`20/53`):** At `P(Failure) >= 0.30`, ~`38%` of passing students in the test set were flagged as At-Risk. Confirm you are comfortable with this conservative early-warning sensitivity before Phase 4A–4C begins.
