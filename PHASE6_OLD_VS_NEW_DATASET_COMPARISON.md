# Phase 6F — Old Dataset vs New Dataset Comparison

**Date:** 2026-11-26  
**Old Dataset (Active):** `student_data_original.csv` (`395` rows × `33` columns)  
**New Dataset (Evaluated):** `student_performance.csv` (`1,000,000` rows × `6` columns; `100,000` stratified sample for CV/test)

---

## 1. Side-by-Side Comparison

| Dimension | Old Dataset (`student_data_original.csv`) | New Dataset (`student_performance.csv`) |
| :--- | :--- | :--- |
| **Rows × Columns** | `395 × 33` | `1,000,000 × 6` |
| **Data Provenance** | Real Portuguese secondary school math cohort (UCI) | Synthetic-looking clipped-Gaussian dataset (`mean=15.0, 85.0, 6.0`) |
| **Early Input Features** | `30` rich features (demographics, past failures, study time, absences, family/school support) | `3` numeric features only (`weekly_self_study_hours`, `attendance_percentage`, `class_participation`) |
| **Excluded Leakage Columns** | `G1`, `G2`, `G3` | `student_id`, `total_score`, `grade` |
| **Target Definition** | `Success = G3 >= 10` (`0–20` scale) | `Success = grade != "F"` (`total_score >= 40` on `0–100` scale) |
| **Target Distribution** | `265` Pass (`67.09%`) / `130` Fail (`32.91%`) | `993,796` Pass (`99.38%`) / `6,204` Fail (`0.62%`) |
| **Class Imbalance** | Mild (`1.87 : 1`) | Extreme (`160 : 1`) |
| **Predictive Signal** | Multi-factor (past failures, absences, study time, aspirations) | Essentially 1D (`weekly_self_study_hours` `r = 0.812`; attendance & participation `r ≈ 0.001`) |
| **Held-Out Model Performance** | RF (`th=0.30`, `n=79`): Acc `0.595`, BalAcc `0.581`, Fail R `0.538`, **Fail P `0.412`**, **Fail F1 `0.467`** | LogReg (`bal`, `n=20,000`): Acc `0.910`, BalAcc `0.935`, Fail R `0.960`, **Fail P `0.062`**, **Fail F1 `0.117`** |

---

## 2. Why Scores Are NOT Directly Comparable

1. **Different Target & Population:** A `0–20` Portuguese math pass threshold (`32.9%` failure) is fundamentally different from a synthetic `0–100` grade distribution where `54.86%` earn `A`s and only `0.62%` fail (`F`).
2. **Metric Distortion from `160:1` Imbalance:** `91%`–`99%` Accuracy and `0.97` ROC-AUC on `student_performance.csv` hide the fact that **Failure Precision is only `6.2%`** (`1,798` false alarms for `119` caught failures) because `99.38%` of students pass.
3. **Incompatible Schemas (No Merging):** The two datasets share no identical column names or feature scales (`studytime` 1–4 ordinal vs `weekly_self_study_hours` 0–40 continuous; `absences` count vs `attendance_percentage`). **They must NOT be merged.**
