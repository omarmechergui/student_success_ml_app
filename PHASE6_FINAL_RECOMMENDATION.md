# Phase 6G — Final Production Recommendation

**Date:** 2026-11-26  
**Decision:** **RETAIN the current Phase 4 production model and `student_data_original.csv`. Do NOT switch to `student_performance.csv`.**

---

## 1. Evidence-Based Justification

1. **Fewer Useful Early Features:** `student_performance.csv` has only `3` early features (`weekly_self_study_hours`, `attendance_percentage`, `class_participation`), and two of them (`attendance_percentage`, `class_participation`) have near-zero correlation (`|r| <= 0.001`) with the final score. By contrast, `student_data_original.csv` provides `30` real-world student features (past failures, absences, study time, school/family support, demographics).
2. **Unknown Provenance & Extreme Imbalance (`0.62%` Failure):** `student_performance.csv` has unknown provenance, exhibits independent rounded Gaussian-like feature distributions (`mean=15.0, 85.0, 6.0`), and has an extreme `160 : 1` imbalance (`54.86%` A's, `0.62%` F's). Even the best balanced model (`LogisticRegression`, `ROC-AUC = 0.9746`, `FPR = 9.05%`, `Specificity = 90.95%`) achieves only **`6.21%` Failure Precision** (`Fail F1 = 0.117`), meaning its **False Discovery Rate (FDR) is `93.79%`** (`1,798` false positives vs `119` true positives).
3. **Incompatible with Existing Educational App:** Switching to `student_performance.csv` would remove `Previous Failures`, `School Support`, `Family Support`, and `Student Information` from the 4-page Streamlit app and replace real student patterns with a single-variable study-hours rule.

---

## 2. Status of Production Code & Datasets

- **Active Dataset:** `student_data_original.csv` (`395 × 33`) — **unchanged**.
- **Active Model & Threshold:** `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42, class_weight=None)` at `P(Failure) >= 0.30` — **unchanged**.
- **UI & Architecture:** Preserved untouched (`app.py`, `src/*.py`).
- **`student_performance.csv`:** Preserved untouched on disk for reference only.
