# Controlled Dataset Switch Report — Original 395-Row Dataset

**Date:** 2026-11-26  
**Approved Dataset:** `student_data_original.csv` (`395` rows × `33` columns)

---

## 1. Files Modified

- `app.py` (line 49): Switched `DATA_PATH` from `student_data.csv` to `student_data_original.csv`.
- `tests/test_pipeline.py` (lines 33–80): Switched `CSV_PATH` to `student_data_original.csv` and replaced hardcoded `395` / `265` / `130` / `316` / `79` counts with dynamically computed expectations derived from `raw_df` and `test_size`.

*(No UI layout, ML architecture, model definitions, or audit test targets were altered.)*

---

## 2. Previous and New Dataset Paths

- **Previous `DATA_PATH` in `app.py`:** `APP_DIR / "student_data.csv"` (`790 × 33`)
- **New `DATA_PATH` in `app.py`:** `APP_DIR / "student_data_original.csv"` (`395 × 33`)
- **Previous `CSV_PATH` in `tests/test_pipeline.py`:** `APP_ROOT / "student_data.csv"`
- **New `CSV_PATH` in `tests/test_pipeline.py`:** `APP_ROOT / "student_data_original.csv"`
- **Note:** `tests/test_audit.py` and `src/audit.py` intentionally remain pointed at `student_data.csv` (`790 × 33`) to preserve the 790-row audit suite.

---

## 3. Dataset Verification Results (Active Dataset: `student_data_original.csv`)

| Verification Check | Result | Observed Value |
| :--- | :---: | :--- |
| Shape (Rows × Columns) | **PASS** | `(395, 33)` |
| Missing Values | **PASS** | `0` |
| Exact Duplicate Rows | **PASS** | `0` |
| Duplicate Early-Feature Profiles (`G1–G3` excluded) | **PASS** | `0` |
| Target Success (`G3 >= 10`) | **PASS** | `265` (`67.09%`) |
| Target Failure (`G3 < 10`) | **PASS** | `130` (`32.91%`) |
| Leakage Columns (`G1`, `G2`, `G3`) in `X` | **PASS** | `[]` (excluded; `30` early features) |

---

## 4. Tests Executed and Exact Results

Command: `MPLBACKEND=Agg python -m pytest -v`

- **`9 passed, 3 warnings in 5.61s`** (0 failed, 0 skipped):
  - `tests/test_audit.py::test_audit_structure_and_missing_values` — **PASSED**
  - `tests/test_audit.py::test_audit_target_and_leakage_exclusion` — **PASSED**
  - `tests/test_audit.py::test_audit_duplicate_and_half_comparison` — **PASSED**
  - `tests/test_audit.py::test_full_audit_outputs_exist` — **PASSED**
  - `tests/test_pipeline.py::test_load_and_target_generation` — **PASSED**
  - `tests/test_pipeline.py::test_no_data_leakage_in_features` — **PASSED**
  - `tests/test_pipeline.py::test_train_test_split_train_evaluate_and_predict` — **PASSED**
  - `tests/test_pipeline.py::test_error_handling_edge_cases` — **PASSED**
  - `tests/test_ui_app.py::test_simplified_four_page_flow` — **PASSED**

---

## 5. Any Remaining Issues

- No functional failures or regressions.
- Non-blocking library warnings only: `seaborn.boxplot` emits a Matplotlib 3.11 deprecation warning (`vert: bool`), and `seaborn.heatmap` emits a `PendingDeprecationWarning` (`set_bad`).

---

## 6. Confirmation That 790-Row & Original Datasets Remain Unchanged

- `student_data_original.csv` SHA-256: `659f3984643c2def53ba5e49f551c6ce3657039f9c25306cacb8f43b818a5190` *(unchanged)*
- `student_data.csv` SHA-256: `edcb6015eba66f37ad3d2274e8ad27f05b555e279a493c231c3c663a8b4715e7` *(unchanged)*
- `C:\Users\USER\Downloads\student_data_x2.csv` SHA-256: `edcb6015eba66f37ad3d2274e8ad27f05b555e279a493c231c3c663a8b4715e7` *(unchanged)*

---

## 7. Confirmation That No Model Retraining Occurred

No standalone model retraining, hyperparameter tuning, or ML architecture changes were performed as part of this dataset switch task.
