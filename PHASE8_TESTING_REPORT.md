# Phase 8 — Testing & Browser QA Report

**Date:** 2026-11-26  
**Test Environment:** Python `3.12.10`, `scikit-learn 1.9.1`, `streamlit 1.67.0`, `joblib 1.6.0`, `pytest 9.2.0`

---

## 1. Automated Test Suite (`pytest`)

**Command:** `MPLBACKEND=Agg python -m pytest -v`  
**Result:** **`15 passed, 3 warnings in 6.31s`** (`0` failed, `0` skipped)

- `tests/test_audit.py` (`4 / 4` passed): Structure, missing values, target/leakage exclusion, duplicate/half comparison, audit output generation.
- `tests/test_pipeline.py` (`6 / 6` passed): Dataset loading, `G1/G2/G3` exclusion, train/test split & prediction, error handling, `0.299 / 0.300 / 0.301` threshold boundaries & reordered `classes_`, Early `Random Forest` configuration.
- `tests/test_ui_app.py` (`1 / 1` passed): Simplified 4-page Streamlit flow.
- `tests/test_phase8.py` (`4 / 4` passed):
  - `test_mode_feature_isolation_and_leakage_guards`: Verified `30` features in Early (`G1/G2/G3` excluded) and `31` features in Mid-Term (`G1` present, `G2/G3` excluded).
  - `test_early_production_model_remains_protected`: Verified Early `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42)` at `0.30`.
  - `test_midterm_artifact_load_schema_and_prediction_parity`: Verified `models/midterm_pipeline.joblib` + `midterm_metadata.json`, `np.allclose` parity, strong vs weak `G1` predictions, `G1` explanation text, unknown categories, and invalid `G1` rejection.
  - `test_streamlit_dual_mode_ui`: Verified Mode B switching and prediction submission in Streamlit `AppTest`.

---

## 2. Live Browser QA (`http://localhost:8507`)

Verified all 4 pages in Chromium (`visited_origins: http://localhost:8507`, `blocked_origins: none`):
1. **Home:** Title `"Student Success Predictor"`, 3-step guide, Dataset Overview (`395` students, `265` passed, `130` failed), **Start Prediction** navigation.
2. **Explore Students:** `395` / `265` / `130` cards and student dataframe loaded cleanly.
3. **Understand Student Patterns:** All 3 charts rendered cleanly.
4. **Predict a Student — Mode A (Early Prediction):**
   - Selected by default; confirmed **no `G1` input**.
   - Default values: **`Prediction: At Risk of Failing`** (`Estimated probability of failing: 33% | Estimated probability of passing: 67%`), `30% threshold` text visible.
5. **Predict a Student — Mode B (Mid-Term Prediction):**
   - Switched to `Mid-Term Prediction (After 1st Period Grade G1)`; confirmed Mid-Term info box and `First Period Grade` input appeared.
   - **Strong `G1` (`G1=16`, `failures=0`, `absences=2`):** **`Prediction: Likely to Pass`** (`Estimated probability of passing: 100% | Estimated probability of failing: 0%`), `50% threshold` text, `G1 = 16 / 20` explanation.
   - **Struggling `G1` (`G1=6`, `failures=2`, `absences=12`):** **`Prediction: At Risk of Failing`** (`Estimated probability of failing: 98% | Estimated probability of passing: 2%`), `50% threshold` text, `G1 = 6 / 20` explanation.
