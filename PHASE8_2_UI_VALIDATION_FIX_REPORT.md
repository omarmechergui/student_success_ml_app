# Phase 8.2 — UI & Backend `G1` Validation Fix Report

**Date:** 2026-11-26  
**Scope:** Fixed Mid-Term `G1` (`0–20`) range validation in UI + backend, explicit empty/missing `G1` rejection, and Phase 8.1 pooled vs per-fold metric & CI documentation clarifications. No model parameters, preprocessing, thresholds, or saved artifacts were modified.

---

## 1. Files Modified

- `src/predict.py`:
  - `build_feature_schema()`: Explicitly set `G1` bounds to `min_val = 0.0`, `max_val = 20.0` (instead of observed `3.0..19.0`).
  - `validate_and_align_input()`: Added explicit missing/`None`/empty check for `G1` so missing or blank `G1` raises `InputValidationError` instead of falling back to `default_val`.
- `app.py`:
  - `_render_feature_input()`: Changed `G1` widget to `st.text_input("First Period Grade (0–20)", value=str(int(item.default_val)), ...)` so out-of-range (`-1`, `21`) and empty (`""`) values reach `validate_and_align_input()` and display explicit `st.error(...)` messages rather than being silently reverted by the browser.
- `tests/test_phase8.py`:
  - Added `test_midterm_g1_full_range_boundaries_and_missing()` covering `0`, `3`, `10`, `19`, `20`, `-1`, `21`, missing key, `None`, and `""`.
  - Updated `test_streamlit_dual_mode_ui()` to assert `st.error` on empty `G1` and valid prediction on `G1 = "15"`.
- `PHASE8_1_METRIC_REPRODUCTION.md` & `PHASE8_1_INDEPENDENT_VERIFICATION_REPORT.md`:
  - Added explicit comparison between **mean of per-fold metrics** and **pooled confusion matrix metrics** (e.g., Mode B Fail Precision `0.7146` per-fold mean vs `0.7032` pooled).
  - Documented the $t_{4, 0.975} = 2.776$ CI (`[0.7942, 0.8665]`) vs normal $1.96$ (`[0.8048, 0.8559]`) and fold-dependence limitation.

---

## 2. Automated Test Results

**Command:** `MPLBACKEND=Agg python -m pytest -v`  
**Result:** **`16 passed, 3 warnings in 9.95s`** (`0` failed, `0` skipped)

---

## 3. Live Browser QA (`http://localhost:8509`, Mid-Term Mode)

- **`G1 = 0`:** `Prediction: At Risk of Failing` (`100%` fail / `0%` pass).
- **`G1 = 20`:** `Prediction: Likely to Pass` (`100%` pass / `0%` fail).
- **`G1 = 15`:** `Prediction: Likely to Pass` (`99%` pass / `1%` fail — unchanged).
- **`G1 = -1`:** `Please check the entered values: 'First Period Grade' (G1) must be at least 0.` (no prediction shown).
- **`G1 = 21`:** `Please check the entered values: 'First Period Grade' (G1) must be at most 20.` (no prediction shown).
- **Empty `G1` (`""`):** `Please check the entered values: 'First Period Grade' (G1) is required and must be between 0 and 20.` (does not silently reset to `11`).
