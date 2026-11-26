# Phase 6D & 6E — Model Evaluation Report (`student_performance.csv`)

**Date:** 2026-11-26  
**Dataset Protocol:** Stratified `100,000`-row sample from `student_performance.csv` (`random_state=42`), split 80/20 stratified (`80,000` Train: `496` Fail, `79,504` Pass | `20,000` Test: `124` Fail, `19,876` Pass).  
**Target:** `Fail (0) = (grade == "F")`, `Pass (1) = (grade != "F")`.  
**Leakage Prevention:** Only `3` early features used (`student_id`, `total_score`, `grade` excluded); `SimpleImputer` + `StandardScaler` inside Scikit-learn `Pipeline`s fitted on training folds only.

---

## 1. Training 5-Fold Stratified OOF CV Results (`n = 80,000`)

| Model | Acc | BalAcc | Fail P | Fail R | Fail F1 | ROC-AUC | PR-AUC (Fail) | Brier Score (Fail) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `DummyClassifier (most_frequent)` | `0.9938` | `0.500` | `0.000` | `0.000` | `0.000` | `0.5000` | `0.0062` | `0.00620` |
| `LogisticRegression (raw, balanced)` | `0.9117` | **`0.929`** | `0.063` | **`0.946`** | `0.117` | **`0.9731`** | **`0.1396`** | `0.06715` |
| `DecisionTree (d=5, balanced)` | `0.9103` | `0.915` | `0.060` | `0.919` | `0.113` | `0.9493` | `0.1292` | `0.06621` |
| `RandomForest (n=100, d=8, balanced)` | `0.9234` | `0.915` | `0.069` | `0.907` | **`0.128`** | `0.9637` | `0.1131` | `0.05368` |
| `HistGradientBoosting (d=5, unweighted)` | `0.9934` | `0.504` | `0.095` | `0.008` | `0.015` | `0.9673` | `0.1140` | `0.00593` |
| `LogisticRegression (raw, unweighted)` | `0.9938` | `0.500` | `0.000` | `0.000` | `0.000` | `0.9731` | `0.1390` | **`0.00554`** |
| `LogReg_Calibrated (sigmoid, cv=3)` | `0.9938` | `0.500` | `0.000` | `0.000` | `0.000` | `0.9731` | `0.1379` | **`0.00554`** |

---

## 2. Held-Out Test Set Evaluation (`n = 20,000`: `124` Fail, `19,876` Pass)

| Model | Acc | BalAcc | Fail P | Fail R | Fail F1 | ROC-AUC | PR-AUC | CM (`TP / FN / FP / TN`, Fail=0 pos) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `DummyClassifier` | `0.9938` | `0.500` | `0.000` | `0.000` | `0.000` | `0.5000` | `0.0062` | `0 / 124 / 0 / 19,876` |
| `LogisticRegression (balanced)` | `0.9099` | **`0.935`** | `0.062` | **`0.960`** | `0.117` | **`0.9746`** | **`0.1728`** | `119 / 5 / 1,798 / 18,078` |
| `DecisionTree (d=5, balanced)` | `0.8879` | `0.916` | `0.050` | `0.944` | `0.094` | `0.9480` | `0.1219` | `117 / 7 / 2,236 / 17,640` |
| `RandomForest (n=100, d=8, bal)` | `0.9223` | `0.929` | **`0.070`** | `0.935` | **`0.130`** | `0.9659` | `0.1186` | `116 / 8 / 1,546 / 18,330` |
| `HistGradientBoosting (d=5)` | `0.9938` | `0.500` | `0.000` | `0.000` | `0.000` | `0.9709` | `0.1234` | `0 / 124 / 0 / 19,876` |
| `LogReg_Calibrated (sigmoid)` | `0.9938` | `0.500` | `0.000` | `0.000` | `0.000` | `0.9746` | `0.1582` | `0 / 124 / 0 / 19,876` |

---

## 3. Critical Interpretation (Why High Accuracy & ROC-AUC Are Misleading Here)

1. **Accuracy Trap (`99.38%`):** Because only `0.62%` of rows are `F`, `DummyClassifier`, `HistGradientBoosting`, and `LogReg (unweighted)` achieve `99.38%` Accuracy while catching **`0 / 124` (`0%`)** failing students.
2. **Severe False Discovery Rate (`93.79%` FDR vs `9.05%` FPR):** With `class_weight="balanced"`, `LogisticRegression` catches `119 / 124` (`95.97%`) failing students (`ROC-AUC = 0.9746`, `Specificity = 90.95%`, `FPR = 9.05%`), **but** generates **`1,798` False Positives** vs `119` True Positives — a **False Discovery Rate (FDR = `FP / (TP + FP)`) of `93.79%`** (Failure Precision = `6.21%`). This is reflected in the low `PR-AUC = 0.1728`.
3. **Probability Calibration:** `LogReg (unweighted)` and `LogReg_Calibrated` achieve `Brier Score = 0.00554` (well-calibrated probabilities), whereas `class_weight="balanced"` distorts predicted probabilities (`Brier = 0.06715`) and would mislead users if shown as percentages.
