# Phase 3 — Model Improvement & Failure Detection Optimization Report

**Date:** 2026-11-26  
**Approved Dataset:** `student_data_original.csv` (`395` students: `265` Success, `130` Failure; `30` early features; `G1`, `G2`, `G3` excluded)  
**Split:** Stratified 80/20 (`random_state=42`): `316` Train (`212` Success, `104` Failure) | `79` Test (`53` Success, `26` Failure)  
**Leakage Guard:** All model and threshold selection was performed **strictly on training-set Stratified 5-Fold Cross-Validation** (`n = 316`). The test set (`n = 79`) was evaluated **exactly once** at the end.

---

## 1. Experiments Performed

1. **Class Weighting (`class_weight="balanced"` vs baseline):** Evaluated Logistic Regression, Decision Tree (`max_depth=5`), and Random Forest (`n_estimators=200, max_depth=8`) inside leak-free `Pipeline` + `ColumnTransformer` objects.
2. **Probability Threshold Optimization:** Using out-of-fold `predict_proba()` from training-only 5-fold CV, swept `P(Failure)` (`class 0`) thresholds across `[0.30, 0.35, 0.40, 0.45, 0.50, 0.55, 0.60]`.
3. **Selection Criterion (Training CV Only):** Maximize **CV Mean Failure F1 (`pos_label=0`)** subject to **CV Mean Failure Precision >= 0.40** and **CV Mean Success F1 >= 0.65** (prevents degenerate models that flag nearly everyone as Failure).

---

## 2. Class Weighting Comparison (`P(Failure) >= 0.50`, 5-Fold Training CV, `n = 316`)

| Model | CV Accuracy | CV Pass F1 (1) | CV Fail Precision (0) | **CV Fail Recall (0)** | **CV Fail F1 (0)** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Logistic Regression (baseline) | `0.684` | `0.780` | `0.507` | `0.375 ± 0.140` | `0.427 ± 0.131` |
| **Logistic Regression (`balanced`)** | `0.684` | `0.756` | `0.512` | **`0.597 ± 0.125`** | **`0.549 ± 0.084`** |
| Decision Tree (baseline) | `0.681` | `0.778` | `0.526` | `0.365 ± 0.076` | `0.429 ± 0.090` |
| Decision Tree (`balanced`) | `0.586` | `0.692` | `0.393` | `0.328 ± 0.042` | `0.348 ± 0.055` |
| Random Forest (baseline) | `0.696` | `0.805` | `0.610` | `0.211 ± 0.064` | `0.312 ± 0.086` |
| Random Forest (`balanced`) | `0.703` | `0.789` | `0.564` | `0.442 ± 0.076` | `0.492 ± 0.060` |

- `class_weight="balanced"` substantially improved Failure Recall for **Logistic Regression** (`0.375 → 0.597`) and **Random Forest** (`0.211 → 0.442`), while hurting **Decision Tree** (`0.365 → 0.328`, Accuracy dropped to `0.586`).

---

## 3. Threshold Comparison (Training OOF Probabilities, 5-Fold CV)

Selected key rows across `[0.30 .. 0.60]`:

| Model | Threshold `P(Fail) >=` | CV Accuracy | CV Pass F1 | CV Fail Precision | CV Fail Recall | CV Fail F1 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Random Forest (baseline)** | **`0.30`** | `0.643` | `0.696` | `0.469` | **`0.713 ± 0.140`** | **`0.565`** |
| Random Forest (baseline) | `0.35` | `0.652` | `0.731` | `0.473` | `0.549 ± 0.113` | `0.507` |
| Random Forest (baseline) | `0.40` | `0.706` | `0.793` | `0.575` | `0.423 ± 0.057` | `0.486` |
| Logistic Regression (`balanced`) | `0.45` | `0.671` | `0.739` | `0.495` | `0.625 ± 0.139` | `0.550` |
| Logistic Regression (`balanced`) | `0.50` | `0.684` | `0.756` | `0.512` | `0.597 ± 0.125` | `0.549` |
| Random Forest (`balanced`) | `0.35` | `0.548` | `0.555` | `0.405` | `0.809 ± 0.120` | `0.539` |
| Decision Tree (baseline) | `0.30` | `0.677` | `0.760` | `0.520` | `0.491 ± 0.124` | `0.495` |

---

## 4. Selected Model & Threshold (From Training CV Only)

- **Selected Model:** `Random Forest (baseline)` (`n_estimators=200, max_depth=8, random_state=42`)
- **Selected Threshold:** `P(Failure) >= 0.30`
- **Training CV Performance:** Failure F1 = `0.565`, Failure Recall = `0.713 ± 0.140`, Failure Precision = `0.469`, Accuracy = `0.643`, Pass F1 = `0.696`.
- *(Note: `Logistic Regression (balanced)` at `0.50` was a very close runner-up with `CV Failure F1 = 0.549` and higher `CV Accuracy = 0.684` / `CV Failure Precision = 0.512`.)*

---

## 5. Final Single-Shot Test Evaluation (`n = 79`: `26` Failure, `53` Success)

Evaluated **once** on the untouched test set without modifying the selection afterward:

| Model | Accuracy | Pass P (1) | Pass R (1) | Pass F1 (1) | **Fail P (0)** | **Fail R (0)** | **Fail F1 (0)** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| DummyClassifier (`most_frequent`) | `0.671` | `0.671` | `1.000` | `0.803` | `0.000` | `0.000` | `0.000` |
| Logistic Regression (baseline, `0.50`) | `0.658` | `0.717` | `0.811` | `0.761` | `0.474` | `0.346` | `0.400` |
| **Random Forest (`th = 0.30`)** | `0.595` | `0.733` | `0.623` | `0.673` | `0.412` | **`0.538`** | **`0.467`** |

---

## 6. Confusion Matrix, False Positives & False Negatives

**`Random Forest (baseline)` at `P(Failure) >= 0.30` on Test Set (`n = 79`, Failure = Positive Class `0`):**

| | Predicted: Failure (`0`, Positive) | Predicted: Success (`1`, Negative) |
| :--- | :---: | :---: |
| **Actual: Failure (`0`, `n=26`)** | **`TP = 14`** (Correctly detected Failure) | **`FN = 12`** (Missed failing students) |
| **Actual: Success (`1`, `n=53`)** | **`FP = 20`** (False alarms: Pass → Fail) | **`TN = 33`** (Correctly predicted Pass) |

- **Failure Precision:** `14 / (14 + 20) = 14 / 34 = 0.412` | **Failure Recall:** `14 / (14 + 12) = 14 / 26 = 0.538` | **Failure F1:** `0.467`
- **Failure Detection Gain:** Caught **`14 / 26` (`53.8%`)** failing students vs `9 / 26` (`34.6%`) for Logistic Regression baseline and `0 / 26` (`0.0%`) for DummyClassifier.
- **False Alarm Cost:** `20 / 53` (`37.7%`) passing students were flagged as At-Risk (vs `10 / 53` in Logistic Regression baseline), reducing overall Accuracy from `0.658` to `0.595`.

---

## 7. Limitations

1. **Moderate CV-to-Test Drop:** CV Failure Recall was `0.713 ± 0.140`, whereas Test Failure Recall was `0.538` — reflecting high variance on a small `395`-row dataset (`79` test samples).
2. **Precision–Recall Trade-Off:** Lowering the Failure threshold to `0.30` improves Failure Recall (`0.538`) at the cost of `20` false alarms (`Failure Precision = 0.412`, `Accuracy = 0.595`).
3. **Inherent Early-Prediction Ceiling:** Without `G1` and `G2`, early features have limited predictive separation for borderline grades (`G3` near `10`).

---

## 8. Recommendation for Production (Awaiting Approval)

- **Do NOT deploy automatically yet.** Before updating `app.py`, decide which operational trade-off you prefer for your beginner app:
  - **Option 1 (Higher Failure Detection — CV-selected):** `Random Forest (baseline)` with `P(Failure) >= 0.30` (Test Failure Recall `0.538`, Failure F1 `0.467`, Accuracy `0.595`).
  - **Option 2 (Cleaner Balance — Runner-up):** `Logistic Regression (class_weight="balanced")` at default `0.50` threshold (CV Failure F1 `0.549`, CV Failure Recall `0.597`, CV Accuracy `0.684`, and requires no custom threshold logic in `predict.py`).
- Keep `G1`, `G2`, and `G3` strictly excluded and `student_data_original.csv` unmodified.
