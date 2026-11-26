# Phase 8 — Model Experiments Report

**Date:** 2026-11-26  
**Dataset:** `student_data_original.csv` (`395` students, `265` Success, `130` Failure)  
**Experiment Engine:** `src/phase8_experiments.py`  
**Methodology:** Identical Outer 5-Fold Stratified CV × Inner 5-Fold Stratified CV (`random_state=42`). All hyperparameter, feature engineering, and threshold selections occurred strictly inside the inner loop.

---

## 1. Candidate Models Tested (Per Mode)

- **Baseline:** `DummyClassifier(strategy="most_frequent")`
- **Linear:** `LogisticRegression(C=0.3)`, `LogisticRegression(C=0.3, class_weight="balanced")`, `LogisticRegression(C=1.0, class_weight="balanced")` (with `StandardScaler`)
- **Trees & Ensembles:** `DecisionTree(max_depth=4, balanced)`, `RandomForest(n=200, max_depth=8)`, `RandomForest(n=200, max_depth=6, min_samples_leaf=4, balanced)`, `ExtraTrees(n=200, max_depth=6, min_samples_leaf=3, balanced)`, `GradientBoosting(n=100, lr=0.05, d=2, subsample=0.8)`, `HistGradientBoosting(max_iter=60, lr=0.05, d=3, min_samples_leaf=15)`, `AdaBoost(n=50, lr=0.5)`
- **Margin & Distance:** `SVC(rbf, C=1.0, probability=True)`, `SVC(rbf, C=1.0, balanced, probability=True)`, `KNeighbors(k=7)` (with `StandardScaler`)
- **Mode B Feature Engineering (`MidTermFeatureEngineer`):** Added `g1_pass_margin = G1 - 10`, `g1_x_studytime = G1 * studytime`, `g1_below_10_flag = (G1 < 10)`, `has_past_failures = (failures > 0)` inside `FE_LogReg_C0.3_Bal`, `FE_RandomForest_d6_Bal`, and `FE_GradientBoosting_d2`.

---

## 2. Mode A (Early Prediction, 30 Features) — Inner-Selected Outer Fold Winners

| Outer Fold | Inner-Selected Model | Threshold | Constraints Met (`R>=0.55, FPR<=0.35`) | Accuracy | BalAcc | Fail P | Fail R | Fail F1 | FPR | ROC-AUC |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | `RandomForest_d6_leaf4_Bal` | `0.50` | Yes | `0.696` | `0.646` | `0.542` | `0.500` | `0.520` | `0.208` | `0.683` |
| 2 | `RandomForest_d6_leaf4_Bal` | `0.40` | **No** | `0.506` | `0.573` | `0.377` | `0.769` | `0.506` | `0.623` | `0.667` |
| 3 | `HistGradientBoosting_d3` | `0.30` | Yes | `0.633` | `0.628` | `0.457` | `0.615` | `0.525` | `0.358` | `0.706` |
| 4 | `RandomForest_d8` | `0.35` | Yes | `0.646` | `0.608` | `0.464` | `0.500` | `0.481` | `0.283` | `0.666` |
| 5 | `LogReg_L2_C0.3_Bal` | `0.45` | Yes | `0.722` | `0.714` | `0.563` | `0.692` | `0.621` | `0.264` | `0.740` |

---

## 3. Mode B (Mid-Term Prediction, 30 Features + `G1`) — Inner-Selected Outer Fold Winners

| Outer Fold | Inner-Selected Model | Threshold | Constraints Met (`R>=0.55, FPR<=0.35`) | Accuracy | BalAcc | Fail P | Fail R | Fail F1 | FPR | ROC-AUC |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | `FE_LogReg_C0.3_Bal` | `0.55` | Yes | `0.797` | `0.790` | `0.667` | `0.769` | `0.714` | `0.189` | `0.893` |
| 2 | `AdaBoost_n50` | `0.45` | Yes | `0.810` | `0.858` | `0.634` | `1.000` | `0.776` | `0.283` | `0.924` |
| 3 | `HistGradientBoosting_d3` | `0.50` | Yes | `0.861` | `0.828` | `0.826` | `0.731` | `0.776` | `0.075` | `0.914` |
| 4 | `AdaBoost_n50` | `0.45` | Yes | `0.823` | `0.829` | `0.688` | `0.846` | `0.759` | `0.189` | `0.931` |
| 5 | `LogReg_L2_C0.3_Bal` | `0.55` | Yes | `0.861` | `0.857` | `0.759` | `0.846` | `0.800` | `0.132` | `0.959` |

---

## 4. Feature Importance & Explainability (`models/midterm_metadata.json`)

Permutation importance (`ROC-AUC`, `n_repeats=10`, `random_state=42`) on the final Mid-Term model (`LogReg_L2_C0.3_Bal`):
1. `G1` (First Period Grade): `0.3893 ± 0.0342` (dominant predictor)
2. `Walc`: `0.0158 ± 0.0029`
3. `age`: `0.0150 ± 0.0036`
4. `romantic`: `0.0091 ± 0.0025`
5. `Fjob`: `0.0075 ± 0.0023`

*(Feature importance reflects predictive contribution in this dataset, not causal proof.)*
