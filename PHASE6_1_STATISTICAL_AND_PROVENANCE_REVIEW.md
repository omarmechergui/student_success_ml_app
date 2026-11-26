# Phase 6.1 — Statistical Corrections & Dataset Provenance Review

**Date:** 2026-11-26  
**Dataset Reviewed:** `student_performance.csv` (`1,000,000` rows × `6` columns; unmodified)  
**Scope:** Statistical terminology correction, provenance classification, target/leakage verification, and experimental reproducibility audit. No production code or CSV files were modified.

---

## 1. False Alarm Terminology Corrections (`LogisticRegression balanced`, `n = 20,000`)

For the held-out test evaluation of `LogisticRegression (raw, class_weight="balanced")` (`124` actual Failure, `19,876` actual Success; `TP = 119`, `FN = 5`, `FP = 1,798`, `TN = 18,078`):

| Metric | Formula | Exact Value | Percentage | Meaning |
| :--- | :--- | :---: | :---: | :--- |
| **Failure Precision** | `TP / (TP + FP) = 119 / 1,917` | `0.0621` | `6.21%` | Share of predicted "At Risk" alerts that are truly Failing |
| **Failure Recall (Sensitivity)** | `TP / (TP + FN) = 119 / 124` | `0.9597` | `95.97%` | Share of truly Failing students caught by the model |
| **False Positive Rate (FPR)** | `FP / (FP + TN) = 1,798 / 19,876` | `0.0905` | `9.05%` | Share of truly Passing students incorrectly flagged as At Risk |
| **Specificity (TNR)** | `TN / (FP + TN) = 18,078 / 19,876` | `0.9095` | `90.95%` | Share of truly Passing students correctly cleared |
| **False Discovery Rate (FDR)** | `FP / (TP + FP) = 1,798 / 1,917` | `0.9379` | **`93.79%`** | Share of "At Risk" alerts that are false alarms (`1 - Precision`) |

**Correction Applied:** The previously cited `93.8%` is the **False Discovery Rate (FDR = `93.79%`)**, **not** the False Positive Rate (`FPR = 9.05%`). Both `PHASE6_MODEL_EVALUATION_REPORT.md` and `PHASE6_FINAL_RECOMMENDATION.md` have been updated to separate `FDR` (`93.79%`), `FPR` (`9.05%`), and `Specificity` (`90.95%`) explicitly.

---

## 2. Dataset Provenance Investigation (`student_performance.csv`)

- **Available Documentation & Metadata:** No README, data dictionary, generation script, or source metadata exists in the workspace or `Downloads` for `student_performance.csv`.
- **Observed Statistical Patterns:**
  - Exact `1,000,000` rows with sequential `student_id` (`1..1,000,000`), `0` missing values, and 1-decimal rounded floats.
  - Input features have clean round centers (`weekly_self_study_hours` mean `15.029`, `attendance_percentage` mean `84.711`, `class_participation` mean `5.985`) and near-zero mutual correlations (`|r| <= 0.0012`).
  - `attendance_percentage` (`r = -0.0010`) and `class_participation` (`r = +0.0007`) show near-zero linear correlation with `total_score`, whereas `weekly_self_study_hours` correlates strongly (`r = 0.8122`).
- **Provenance Classification:** **UNKNOWN.** Without source documentation or generation logs, we cannot establish whether `student_performance.csv` is synthetic, transformed, or collected from an external system. We do **not** claim synthetic origin as a proven fact.

---

## 3. Target & Leakage Verification

- **Deterministic `total_score` → `grade` Mapping:** Verified across `1,000,000` rows that `grade` follows left-inclusive cutoffs (`[left, right)`):
  - `A`: `total_score >= 85.0` (`548,644` rows)
  - `B`: `70.0 <= total_score < 85.0` (`258,174` rows)
  - `C`: `55.0 <= total_score < 70.0` (`141,980` rows)
  - `D`: `40.0 <= total_score < 55.0` (`44,998` rows)
  - `F`: `total_score < 40.0` (`6,204` rows)
  *(Exact boundary values `40.0`, `55.0`, `70.0`, `85.0` fall into `D`, `C`, `B`, `A` respectively — `0` exceptions.)*
- **Target Used in Experiments:** `Failure (0) = (grade == "F")`, `Success (1) = (grade != "F")`.
- **Leakage Exclusion:** Both `total_score` (deterministic target source) and `student_id` (sequential row index) were strictly excluded from `X`. Only the `3` early features (`weekly_self_study_hours`, `attendance_percentage`, `class_participation`) were used; none contain target leakage.

---

## 4. Experimental Reproducibility Verification (`phase6_exp.py`)

- **100,000-Row Stratified Sample:** `train_test_split(X_full, y_full, train_size=100_000, stratify=y_full, random_state=42)` → `620` Failure (`0.62%`), `99,380` Pass (`99.38%`).
- **80/20 Stratified Train/Test Split:** `train_test_split(X_sub, y_sub, test_size=0.20, stratify=y_sub, random_state=42)`:
  - **Training Set:** `80,000` rows (`496` Failure, `79,504` Pass)
  - **Held-Out Test Set:** `20,000` rows (`124` Failure, `19,876` Pass)
- **Training-Only Preprocessing:** `SimpleImputer(strategy="median")` and `StandardScaler()` (for Logistic Regression) were wrapped inside Scikit-learn `Pipeline`s and fitted only on training folds during 5-fold `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` CV and final `pipe.fit(X_tr, y_tr)`.
- **Verified Test Confusion Matrices (`n = 20,000`, Fail=0 pos: `TP / FN / FP / TN`):**
  - `DummyClassifier`: `0 / 124 / 0 / 19,876`
  - `LogisticRegression (raw, balanced)`: `119 / 5 / 1,798 / 18,078`
  - `LogisticRegression (FE, balanced)`: `119 / 5 / 1,828 / 18,048`
  - `LogisticRegression (raw, unweighted)`: `0 / 124 / 0 / 19,876`
  - `DecisionTree (d=5, balanced)`: `117 / 7 / 2,236 / 17,640`
  - `RandomForest (n=100, d=8, balanced)`: `116 / 8 / 1,546 / 18,330`
  - `HistGradientBoosting (d=5)`: `0 / 124 / 0 / 19,876`
  - `LogReg_Calibrated (sigmoid, cv=3)`: `0 / 124 / 0 / 19,876`

---

## 5. Limitations & Recommendation

- **Limitations:** `student_performance.csv` has unknown provenance, `160 : 1` extreme class imbalance (`0.62%` `F`), only `3` early features (two with `|r| <= 0.001` against `total_score`), and incompatible schema with `student_data_original.csv`.
- **Recommendation:** **Keep the current Phase 4 production configuration** (`RandomForestClassifier` on `student_data_original.csv` at `P(Failure) >= 0.30`) unchanged.
