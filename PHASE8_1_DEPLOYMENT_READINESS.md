# Phase 8.1 — Deployment Readiness & Regression Audit

**Date:** 2026-11-26  
**Automated Suite (`MPLBACKEND=Agg python -m pytest -v`):** **`15 passed, 3 warnings in 6.41s`**  
**Live Browser QA (`http://localhost:8508`):** All 4 pages verified (`visited_origins: http://localhost:8508`, `blocked_origins: none`).

---

## 1. Regression & Edge-Case Findings

- **4-Page UI & Mode A (Early):** Passed cleanly (`395` / `265` / `130`, `3` charts, Mode A default returns `At Risk of Failing` at `33%` fail / `67%` pass).
- **Mode B (Mid-Term) Valid Input (`G1 = 15`):** Returned `Likely to Pass` (`99%` pass / `1%` fail, `50%` threshold note, `G1 = 15 / 20` explanation).
- **Edge-Case Issue Discovered (`First Period Grade` UI Bounds):**
  - **Symptom:** The `First Period Grade` (`G1`) numeric input in Streamlit enforces `min="3"`, `max="19"`, whereas the Mode B banner and tooltip state `0–20`. Entering `0`, `1`, `2`, `20`, or `25` triggers a red invalid border without a custom inline error message, and clearing the input reverts to the last valid value (`11`) on submit.
  - **Root Cause:** `build_feature_schema()` in `src/predict.py` sets `min_val` and `max_val` from the dataset's observed `min`/`max` (`3` and `19` in `student_data_original.csv`), rather than the domain range `[0, 20]`.
  - **Proposed Fix (not yet applied):** Explicitly bound `G1` to `min_val=0, max_val=20` in `build_feature_schema()` / `_render_feature_input()`.

---

## 2. Deployment Readiness Assessment

- **Status:** **READY FOR EDUCATIONAL / DECISION-SUPPORT USE (with minor UI bound fix recommended for `G1` `[0, 20]`).**
- **Conditions:**
  1. Mode B must only be used after Period 1 when `G1` is available (`G2` and `G3` remain excluded).
  2. External generalization beyond the two Portuguese schools (`n = 395`) is unverified.
  3. Predictions remain probabilistic estimates, not definitive student assessments.
