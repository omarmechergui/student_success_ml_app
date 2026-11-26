# Original 395-Row Dataset Verification Report

**Created File:** `student_data_original.csv` (`student_success_ml_app/student_data_original.csv`)  
**Source Located:** `C:\Users\USER\Downloads\student_data.csv` (`395` rows × `33` columns)  
**Comparison Reference:** `C:\Users\USER\Downloads\student_data_x2.csv` (`790` rows × `33` columns, identical to active `student_data.csv`)

> **Note on `Pasted markdown(2).md`:** `Pasted markdown(2).md` was not present on disk or in the session upload directory. Instead, the exact `395 × 33` original CSV at `C:\Users\USER\Downloads\student_data.csv` was located and verified byte-for-byte against `rows 0–394` of `student_data_x2.csv` (`0` mismatched cells).

---

## 1. Verification Results

| Check | Result | Evidence |
| :--- | :---: | :--- |
| Exact row count | **PASS** | `395` rows |
| Exact column count | **PASS** | `33` columns |
| Column names & order | **PASS** | Exact match with `student_data_x2.csv` (`school` through `G3`) |
| Missing values | **PASS** | `0` missing cells (`0.00%`) |
| Exact duplicate rows | **PASS** | `0` exact duplicate rows |
| Duplicate early-feature profiles (`G1–G3` excluded) | **PASS** | `0` duplicate early-feature profiles |
| Match vs `rows 0–394` of `student_data_x2.csv` | **PASS** | `395 / 395` rows match (`0` mismatched cells) |

---

## 2. Target Distribution (`G3 >= 10`)

- **Total Students:** `395`
- **Success (`G3 >= 10`):** `265` (`67.09%`)
- **Failure (`G3 < 10`):** `130` (`32.91%`)

---

## 3. Integrity Confirmation (Original Files Unchanged)

- `student_data_original.csv`: `395 × 33`, SHA-256 `659f3984643c2def53ba5e49f551c6ce3657039f9c25306cacb8f43b818a5190`
- `student_data.csv` (active app file): `790 × 33`, SHA-256 `edcb6015eba66f37ad3d2274e8ad27f05b555e279a493c231c3c663a8b4715e7` *(unchanged)*
- `C:\Users\USER\Downloads\student_data_x2.csv`: `790 × 33`, SHA-256 `edcb6015eba66f37ad3d2274e8ad27f05b555e279a493c231c3c663a8b4715e7` *(unchanged)*
- Active dataset path in `app.py` (`DATA_PATH = APP_DIR / "student_data.csv"`) was **not** modified.

---

## 4. Existing Tests Inspection (Hardcoded 395-Row Assumptions)

In `tests/test_pipeline.py`, the following assertions hardcode `395`-row counts against `CSV_PATH = APP_ROOT / "student_data.csv"`:
- **Line 38 (`test_load_and_target_generation`):** `assert raw_df.shape == (395, 33)`
- **Lines 49–51 (`test_load_and_target_generation`):** `assert summary["total_students"] == 395`, `265`, `130`
- **Line 63 (`test_no_data_leakage_in_features`):** `assert prep.X.shape == (395, 30)`
- **Lines 73–74 (`test_train_test_split_train_evaluate_and_predict`):** `assert len(split.X_train) == 316`, `assert len(split.X_test) == 79`

*(If the app is switched to `student_data_original.csv`, those assertions will pass as-is; if `student_data.csv` remains the 790-row file, `test_pipeline.py` should point to `student_data_original.csv` for the 395-row assertions or compute expected counts dynamically.)*
