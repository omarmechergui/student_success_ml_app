# Phase 7 — Model Improvement Toward 80% Accuracy Report

**Date:** 2026-11-26  
**Dataset:** `student_data_original.csv` (`395` rows × `33` columns; `265` Success, `130` Failure; `30` early features; `G1`, `G2`, `G3` excluded)  
**Split:** Stratified 80/20 (`random_state=42`): `316` Train | `79` Test (`26` Failure, `53` Success)  
**Research Objective:** Accuracy `>= 80%` (Error Rate `<= 20%`) without `G1`/`G2`/`G3` leakage or sacrificing Failure detection.  
**Production Changes Made:** **None** — `80%` Accuracy is not achievable on early features alone, and the highest-Accuracy CV model sacrificed Failure Recall.

---

## 1. Phase 7A — Performance Gap Analysis (Why 80% Is Not Reached)

1. **Low Single-Feature Mutual Information (`X_train`, `n = 316`):**
   - Top 5 features by Mutual Information with `result`: `reason_course` (`0.0713`), `schoolsup_yes` (`0.0616`), `failures` (`0.0478`), `internet_yes` (`0.0447`), `romantic_no` (`0.0393`). No early feature strongly separates Pass from Fail.
2. **Irreducible Class Overlap Without `G1`/`G2`:**
   - Among the `251` training students with `failures == 0`, **`61` (`24.3%`) still fail (`G3 < 10`)** while `190` (`75.7%`) pass. Early background and study-habit features do not capture mid-term exam performance, creating a natural predictability ceiling well below `80%`.
3. **Small Sample Size (`395` total / `79` test):**
   - Small test splits cause high variance (`±10%` 95% bootstrap CI on `n=79`).

---

## 2. Phase 7B — Domain-Valid Early Feature Engineering

Inside `EarlyFeatureEngineer` (inside the `Pipeline`, zero `G1`/`G2`/`G3` or target usage), we added `9` academic features:
- `parent_edu_avg = (Medu + Fedu) / 2.0`, `parent_edu_max = max(Medu, Fedu)`
- `total_alcohol = Dalc + Walc`, `social_risk = goout + freetime`
- `academic_engagement = studytime - 0.5 * failures`, `has_past_failures = (failures > 0)`
- `high_absences_flag = (absences >= 10)`, `support_count = schoolsup + famsup + paid`
- `study_x_higher = studytime * (higher == "yes")`

Adding these features slightly boosted `SVC_RBF (C=1.0)` CV Accuracy (`0.734 → 0.737` at `0.50`, `0.731` at `0.45`) and `RandomForest (d=6, leaf=5)` (`0.725` at `0.50`), while `SelectFromModel(L1)` offered no gain over using all features (`0.712` CV Accuracy).

---

## 3. Phase 7C — Training-Only 5-Fold Stratified CV Results (`n = 316`)

Evaluated `17` pipelines (`LogisticRegression`, `RandomForest`, `ExtraTrees`, `GradientBoosting`, `HistGradientBoosting`, `SVC_RBF`, `SVC_Linear`, `SelectFromModel`, `VotingClassifier`) across thresholds `0.30..0.50`:

| Model & Threshold | CV Acc | CV Err | CV BalAcc | CV Fail P | CV Fail R | CV Fail F1 | CV ROC-AUC | CV PR-AUC |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`FE + SVC_RBF (C=1.0)` @ `0.50`** *(max raw Acc)* | **`0.737`** | **`0.263`** | `0.645` | `0.684` | `0.375` | `0.484` | `0.689` | `0.576` |
| **`FE + SVC_RBF (C=1.0)` @ `0.45`** *(CV-selected)* | **`0.731`** | **`0.269`** | **`0.648`** | `0.646` | `0.404` | `0.497` | `0.689` | **`0.576`** |
| `FE + RF (n=300, d=6, leaf=5)` @ `0.40` | `0.715` | `0.285` | `0.646` | `0.590` | `0.442` | **`0.505`** | `0.700` | `0.561` |
| `HistGB (iter=60, lr=0.05, d=3)` @ `0.40` | `0.712` | `0.288` | `0.643` | `0.582` | `0.442` | `0.503` | `0.706` | `0.565` |
| `GB (n=100, lr=0.05, d=2)` @ `0.40` | `0.709` | `0.291` | `0.643` | `0.573` | **`0.452`** | **`0.505`** | **`0.712`** | `0.557` |
| `FE + Voting(LR+GB+SVC)` @ `0.40` | `0.706` | `0.294` | `0.636` | `0.570` | `0.433` | `0.492` | `0.707` | `0.557` |
| `Phase4_RF (d=8)` @ `0.40` | `0.706` | `0.294` | `0.634` | `0.571` | `0.423` | `0.486` | `0.699` | `0.529` |

**CV Selection Criterion:** Maximize CV Accuracy subject to `CV BalAcc >= 0.62` and `CV Fail_R >= 0.40` → selected **`FE + SVC_RBF (C=1.0)` @ `0.45`**.

---

## 4. Phase 7D & 7E — Single-Shot Untouched Test Evaluation (`n = 79`: `26` Failure, `53` Success)

| Model & Threshold | Acc | Err Rate | BalAcc | Fail P | Fail R | Fail F1 | Pass P | Pass R | ROC-AUC | PR-AUC | CM (`TP/FN/FP/TN`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`Phase4_RF (d=8)` @ `0.30`** | `0.595` | `0.405` | **`0.581`** | `0.412` | **`0.538`** | **`0.467`** | **`0.733`** | `0.623` | **`0.637`** | **`0.470`** | `14 / 12 / 20 / 33` |
| `FE + SVC_RBF (C=1.0)` @ `0.45` | **`0.671`** | **`0.329`** | `0.578` | **`0.500`** | `0.308` | `0.381` | `0.714` | **`0.849`** | `0.605` | `0.468` | `8 / 18 / 8 / 45` |

- **95% Bootstrap CI on Test Accuracy (`FE + SVC_RBF @ 0.45`):** **`[55.7%, 77.2%]`** — even the upper 95% confidence bound is below `80%`, and `67.1%` ties `DummyClassifier`'s majority-class baseline (`67.1%`).
- **Failure Detection Drop:** `FE + SVC_RBF @ 0.45` missed `18 / 26` (`69.2%`) failing students (vs `12 / 26` missed by Phase 4 RF) and scored lower on Balanced Accuracy (`0.578` vs `0.581`), Failure F1 (`0.381` vs `0.467`), and ROC-AUC (`0.605` vs `0.637`).

---

## 5. Phase 7F — Final Production Decision & Limitations

- **Decision:** **Retain the current Phase 4 production model** (`RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42, class_weight=None)` at `P(Failure) >= 0.30`). Do **not** deploy `FE + SVC_RBF @ 0.45`.
- **Honest Achievable Performance:** On `student_data_original.csv` (`395` rows, `30` early features without `G1`/`G2`), the realistic Accuracy ceiling is **`~67%–74%`** (`26%–33%` error rate). **80% Accuracy cannot be achieved** without either mid-term grade features (`G1`, `G2`) or richer predictive data not present in this dataset.
- **Next Option (if 80%+ Accuracy is desired):** Build an optional **Mid-Term Early-Warning Mode** that includes `G1` (First Period Grade) as a separate prediction scenario while keeping the Start-of-Term (`30`-feature) mode intact.
