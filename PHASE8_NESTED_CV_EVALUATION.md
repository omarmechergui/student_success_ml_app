# Phase 8 — Nested Cross-Validation Evaluation Report

**Date:** 2026-11-26  
**Protocol:** Strict Nested Stratified 5×5 CV (`outer=5`, `inner=5`, `random_state=42`) on `student_data_original.csv` (`395` students: `130` Failure, `265` Success).  
**Reproducible Command:** `python -m src.phase8_experiments`

---

## 1. Aggregate Generalization Comparison (Identical 5 Outer Folds)

| Metric | Dummy Baseline | Mode A: Frozen Prod RF (`0.30`) | Mode A: Nested CV (Early) | **Mode B: Nested CV (Mid-Term + G1)** |
| :--- | :---: | :---: | :---: | :---: |
| **Accuracy (mean ± std)** | `0.6709 ± 0.0000` | `0.5924 ± 0.0533` | `0.6405 ± 0.0833` | **`0.8304 ± 0.0291`** |
| **Accuracy 95% CI** | `[0.6709, 0.6709]` | `[0.5457, 0.6391]` | `[0.5675, 0.7135]` | **`[0.8048, 0.8559]`** |
| **Balanced Accuracy** | `0.5000 ± 0.0000` | `0.6179 ± 0.0625` | `0.6341 ± 0.0523` | **`0.8324 ± 0.0278`** |
| **Failure Precision (0)** | `0.0000 ± 0.0000` | `0.4262 ± 0.0508` | `0.4806 ± 0.0740` | **`0.7146 ± 0.0773`** |
| **Failure Recall (0)** | `0.0000 ± 0.0000` | `0.6923 ± 0.0942` | `0.6154 ± 0.1185` | **`0.8385 ± 0.1032`** |
| **Failure F1 (0)** | `0.0000 ± 0.0000` | `0.5274 ± 0.0650` | `0.5306 ± 0.0531` | **`0.7649 ± 0.0319`** |
| **Specificity (TNR)** | `1.0000 ± 0.0000` | `0.5434 ± 0.0409` | `0.6528 ± 0.1632` | **`0.8264 ± 0.0771`** |
| **False Positive Rate (FPR)** | `0.0000 ± 0.0000` | `0.4566 ± 0.0409` | `0.3472 ± 0.1632` | **`0.1736 ± 0.0771`** |
| **False Negative Rate (FNR)** | `1.0000 ± 0.0000` | `0.3077 ± 0.0942` | `0.3846 ± 0.1185` | **`0.1615 ± 0.1032`** |
| **ROC-AUC** | `0.5000 ± 0.0000` | `0.6919 ± 0.0435` | `0.6925 ± 0.0312` | **`0.9240 ± 0.0242`** |
| **PR-AUC (Failure)** | `0.3291 ± 0.0000` | `0.5607 ± 0.0683` | `0.5626 ± 0.0584` | **`0.8475 ± 0.0568`** |

---

## 2. Pooled Outer-Fold Confusion Matrices (`n = 395`, Failure = Positive Class `0`)

- **DummyClassifier:** `TP = 0`, `FN = 130` (100% missed), `FP = 0`, `TN = 265`.
- **Mode A — Frozen Early Production RF (`0.30`):** `TP = 90` (`69.2%` detected), `FN = 40` (`30.8%` missed), `FP = 121` (`45.7%` false alarms), `TN = 144`.
- **Mode A — Nested CV (Early):** `TP = 80`, `FN = 50`, `FP = 92`, `TN = 173`.
- **Mode B — Nested CV (Mid-Term + `G1`):** **`TP = 109` (`83.8%` detected)**, **`FN = 21` (`16.2%` missed)**, **`FP = 46` (`17.4%` false alarms)**, **`TN = 219`**.

---

## 3. Practical Interpretation & Target Assessment

- **80% Accuracy Target Status:**
  - **Mode A (Early, 30 features):** **Not achieved** (`64.05%` Nested CV, `59.24%` frozen RF). Early background/habit data alone lacks mid-term exam signal.
  - **Mode B (Mid-Term, 30 features + `G1`):** **Achieved and validated in Strict Nested 5×5 CV** (`83.04% ± 2.91%`, 95% CI `[80.48%, 85.59%]`), while simultaneously improving Failure Recall (`83.85%`) and cutting FPR from `45.66%` down to `17.36%`.
- **Note on External Validation:** No external school dataset exists; performance is established on `student_data_original.csv` (`395` rows) via strict Nested CV.
