# Phase 5 — Model Optimization & False-Positive Reduction Report

**Date:** 2026-11-26  
**Approved Dataset:** `student_data_original.csv` (`395` rows × `33` columns; `265` Success, `130` Failure; `30` early features, `G1`/`G2`/`G3` excluded)  
**Split:** Stratified 80/20 (`random_state=42`): `316` Train (`212` Pass, `104` Fail) | `79` Test (`53` Pass, `26` Fail)  
**Production Changes Made:** **None** — per the Execution Rule, no tested alternative genuinely improved the held-out trade-off over the current Phase 4 model.

---

## 1. Initial Phase 4 Production Model Performance

**Current Configuration:** `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42, class_weight=None)` at `P(Failure) >= 0.30`.

- **Held-Out Test (`n = 79`, `26` Failure, `53` Success):**
  - `Accuracy = 0.595`, `Balanced Accuracy = 0.581`, `ROC-AUC = 0.637`, `PR-AUC (Failure) = 0.470`
  - `Failure (0)`: Precision `0.412`, Recall `0.538` (`14/26`), F1 `0.467`
  - `Success (1)`: Precision `0.733`, Recall `0.623` (`33/53`), F1 `0.673`
  - `Confusion Matrix (Fail=0 pos)`: `TP = 14`, `FN = 12`, `FP = 20` (`FPR = 37.7%`), `TN = 33` (`FNR = 46.2%`)
- **Why Unnecessary Failure Predictions (`FP = 20 / 53`) Occur:**
  1. The dataset base failure rate is `32.9%` (`130/395`). Because early background/habit features (without `G1`, `G2`) have moderate separation (`CV ROC-AUC = 0.699`), many average students receive estimated failure probabilities around `0.30–0.40`.
  2. Setting the decision threshold at `0.30` (below the `32.9%` base rate) flags nearly half of all students in CV (`49.7%`) and `43.0%` in the test set as At-Risk.

---

## 2. Experiments & Configurations Tested (Training-Only 5-Fold OOF CV, `n = 316`)

All preprocessing (`SimpleImputer`, `OneHotEncoder`, and `StandardScaler` for Logistic Regression) stayed inside Scikit-learn `Pipeline`s fitted only on training folds (`StratifiedKFold(n_splits=5, shuffle=True, random_state=42)`):

1. `Phase4_RF (max_depth=8, min_samples_leaf=1, class_weight=None)` — `CV ROC-AUC = 0.699`, `CV PR-AUC(Fail) = 0.529`
2. `RF (max_depth=6, min_samples_leaf=5, class_weight=None)` — `CV ROC-AUC = 0.696`, `CV PR-AUC(Fail) = 0.549`
3. `RF (max_depth=6, min_samples_leaf=8, class_weight=None)` — `CV ROC-AUC = 0.697`, `CV PR-AUC(Fail) = 0.528`
4. `RF (max_depth=8, min_samples_leaf=5, class_weight="balanced")` — `CV ROC-AUC = 0.674`, `CV PR-AUC(Fail) = 0.516`
5. `RF (max_depth=5, min_samples_leaf=5, class_weight="balanced_subsample")` — `CV ROC-AUC = 0.691`, `CV PR-AUC(Fail) = 0.526`
6. `RF_Calibrated_Sigmoid (d=6, leaf=5, cv=3)` — `CV ROC-AUC = 0.680`, `CV PR-AUC(Fail) = 0.525`
7. `LogReg (C=1.0, class_weight=None)` — `CV ROC-AUC = 0.679`, `CV PR-AUC(Fail) = 0.524`
8. `LogReg (C=0.3, class_weight="balanced")` — `CV ROC-AUC = 0.692`, `CV PR-AUC(Fail) = 0.539`
9. `LogReg (C=0.1, class_weight="balanced")` — `CV ROC-AUC = 0.691`, `CV PR-AUC(Fail) = 0.539`

---

## 3. Threshold Comparison Table (Training OOF CV, Key Candidates)

| Model | Threshold `P(Fail) >=` | Fail P | Fail R | Fail F1 | FPR | FNR | Balanced Acc | % Predicted At-Risk |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`Phase4_RF (d=8, cw=None)`** | **`0.30`** | `0.471` | **`0.712`** | `0.567` | `0.392` | `0.288` | `0.660` | `49.7%` |
| `Phase4_RF (d=8, cw=None)` | `0.35` | `0.475` | `0.548` | `0.509` | `0.297` | `0.452` | `0.625` | `38.0%` |
| `Phase4_RF (d=8, cw=None)` | `0.40` | `0.571` | `0.423` | `0.486` | `0.156` | `0.577` | `0.634` | `24.4%` |
| **`LogReg (C=0.3, balanced)`** | **`0.45`** | **`0.511`** | `0.644` | **`0.570`** | **`0.302`** | `0.356` | **`0.671`** | `41.5%` |
| `LogReg (C=0.3, balanced)` | `0.50` | `0.518` | `0.567` | `0.541` | `0.259` | `0.433` | `0.654` | `36.1%` |
| `RF_Calibrated_Sigmoid (d=6, leaf=5)` | `0.35` | `0.509` | `0.558` | `0.532` | `0.264` | `0.442` | `0.647` | `36.1%` |
| `RF (d=6, leaf=5, cw=None)` | `0.35` | `0.519` | `0.529` | `0.524` | `0.241` | `0.471` | `0.644` | `33.5%` |

**CV Selection Criterion:** Maximize **CV Balanced Accuracy** (and **CV Failure F1**) while maintaining **CV Failure Recall >= 0.50** and lowering **CV FPR** below Phase 4 (`0.392`).  
**CV Winner:** `LogReg (C=0.3, class_weight="balanced")` at `P(Failure) >= 0.45` (`CV BalAcc = 0.671`, `CV Fail F1 = 0.570`, `CV FPR = 0.302` vs `0.392`).

---

## 4. Final Single-Shot Held-Out Test Results (`n = 79`: `26` Failure, `53` Success)

| Model & Threshold | Acc | Balanced Acc | ROC-AUC | PR-AUC (Fail) | Fail P | Fail R | Fail F1 | FPR | FNR | % At-Risk | CM (`TP/FN/FP/TN`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`Phase4_RF (d=8)` @ `0.30`** | `0.595` | **`0.581`** | **`0.637`** | **`0.470`** | **`0.412`** | **`0.538`** | **`0.467`** | `0.377` | **`0.462`** | `43.0%` | **`14 / 12 / 20 / 33`** |
| `LogReg (C=0.3, bal)` @ `0.45` | `0.595` | `0.571` | `0.607` | `0.438` | `0.406` | `0.500` | `0.448` | **`0.358`** | `0.500` | `40.5%` | `13 / 13 / 19 / 34` |

---

## 5. False Positive & False Negative Analysis

- Switching to the CV winner (`LogReg C=0.3, balanced @ 0.45`) reduced False Positives by **only 1 student** (`20 → 19`), while **losing 1 genuinely failing student** (`14 → 13` True Positives) and scoring lower on `Balanced Accuracy` (`0.571` vs `0.581`), `Failure F1` (`0.448` vs `0.467`), `ROC-AUC` (`0.607` vs `0.637`), and `PR-AUC` (`0.438` vs `0.470`).
- **Statistical Meaningfulness:** With only `79` test samples (`26` Failures, `53` Successes), a 1-student difference (`±1.3%` overall) is well within random sampling noise and is **not** a statistically meaningful improvement.

---

## 6. Final Selected Configuration & Decision

- **Decision:** **Keep the current Phase 4 production configuration unchanged**:
  - `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42, class_weight=None)`
  - `P(Failure) >= 0.30`
- **Why:** Across all 9 tested pipelines (regularized Random Forests, sigmoid-calibrated RF, class-weighted RFs, and regularized Logistic Regressions), **no configuration achieved a genuinely better held-out trade-off** than the current Phase 4 model. In early prediction without `G1`/`G2`, `ROC-AUC` hovers near `0.64`–`0.70`, meaning reducing false alarms further requires sacrificing real at-risk student detection.

---

## 7. Limitations & Risks

1. **Inherent Early-Feature Ceiling:** Without mid-term grades (`G1`, `G2`), early student attributes alone cannot cleanly separate borderline passing/failing students.
2. **Small Dataset Variance (`395` rows):** CV-to-test shifts (`0.660 → 0.581` Balanced Accuracy) show sensitivity to the `79`-row test split.
3. **False Alarm Rate (`37.7%` FPR):** Users must continue treating `"At Risk of Failing"` as a gentle early-support signal, never a definitive grade forecast.
