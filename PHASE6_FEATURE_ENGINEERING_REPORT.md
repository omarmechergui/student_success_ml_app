# Phase 6C — Feature Engineering Report (`student_performance.csv`)

**Date:** 2026-11-26  
**Raw Early Features Available (`3`):** `weekly_self_study_hours`, `attendance_percentage`, `class_participation`  
**Excluded Columns (`3`):** `student_id` (ID), `total_score` (target leakage), `grade` (target)

---

## 1. Engineered Features Evaluated

Inside `AcademicFeatureEngineer` (placed inside the Scikit-learn `Pipeline` so no target/test leakage occurs), we created `3` domain-interpreted features:

1. `study_per_attendance = weekly_self_study_hours / max(attendance_percentage / 100.0, 0.01)` — Measures self-study hours relative to attendance rate.
2. `engagement_index = (attendance_percentage / 100.0) * class_participation` — Combines physical attendance and in-class participation into one engagement score.
3. `low_study_flag = 1.0 if weekly_self_study_hours < 5.0 else 0.0` — Flags students with very low weekly self-study hours.

---

## 2. Empirical Impact (5-Fold Training CV, `n = 80,000`)

| Model | Features | CV Accuracy | CV Balanced Acc | CV Fail Precision | CV Fail Recall | CV Fail F1 | CV ROC-AUC | CV PR-AUC (Fail) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `LogisticRegression (balanced)` | Raw (`3`) | `0.9117` | **`0.929`** | **`0.063`** | `0.946` | **`0.117`** | **`0.9731`** | `0.1396` |
| `LogisticRegression (balanced)` | Raw + Engineered (`6`) | `0.9095` | `0.928` | `0.061` | `0.948` | `0.115` | `0.9730` | `0.1412` |

**Held-Out Test (`n = 20,000`):**
- Raw (`3`): `Acc = 0.9099`, `BalAcc = 0.935`, `Fail_F1 = 0.117`, `PR-AUC = 0.1728`, `FP = 1,798`
- Raw + Engineered (`6`): `Acc = 0.9083`, `BalAcc = 0.934`, `Fail_F1 = 0.115`, `PR-AUC = 0.1616`, `FP = 1,828`

---

## 3. Feature Engineering Decision

**Reject the engineered features and keep only the `3` raw features.**  
Because `attendance_percentage` (`r = -0.0010`) and `class_participation` (`r = +0.0007`) carry zero signal for `total_score` in this dataset, combining them with `weekly_self_study_hours` adds noise (increasing False Positives from `1,798` to `1,828` on test). Keeping the `3` raw features is simpler and performs slightly better.
