# Phase 8.1 — Independent Metric Reproduction

**Date:** 2026-11-26  
**Verification Command:** `python -c "from src.phase8_experiments import run_nested_cv_for_mode, summarize_folds; ..."`

---

## 1. Mode A & Mode B Metric Reproduction Comparison

| Mode / Model | Metric | Reported (`PHASE8_NESTED_CV_EVALUATION.md`) | Independently Reproduced | Discrepancy |
| :--- | :--- | :---: | :---: | :---: |
| **Mode A: Frozen RF (`0.30`)** | Accuracy | `0.5924 ± 0.0533` | `0.5924 ± 0.0533` | `0.0000` |
| | Balanced Accuracy | `0.6179 ± 0.0625` | `0.6179 ± 0.0625` | `0.0000` |
| | Failure Precision | `0.4262 ± 0.0508` | `0.4262 ± 0.0508` | `0.0000` |
| | Failure Recall | `0.6923 ± 0.0942` | `0.6923 ± 0.0942` | `0.0000` |
| | Failure F1 | `0.5274 ± 0.0650` | `0.5274 ± 0.0650` | `0.0000` |
| | FPR | `0.4566 ± 0.0409` | `0.4566 ± 0.0409` | `0.0000` |
| | ROC-AUC / PR-AUC | `0.6919` / `0.5607` | `0.6919` / `0.5607` | `0.0000` |
| | Pooled CM (`TP/FN/FP/TN`) | `90 / 40 / 121 / 144` | `90 / 40 / 121 / 144` | `0` |
| **Mode A: Nested CV** | Accuracy | `0.6405 ± 0.0833` | `0.6405 ± 0.0833` | `0.0000` |
| | Balanced Accuracy | `0.6341 ± 0.0523` | `0.6341 ± 0.0523` | `0.0000` |
| | Failure Precision | `0.4806 ± 0.0740` | `0.4806 ± 0.0740` | `0.0000` |
| | Failure Recall | `0.6154 ± 0.1185` | `0.6154 ± 0.1185` | `0.0000` |
| | Failure F1 | `0.5306 ± 0.0531` | `0.5306 ± 0.0531` | `0.0000` |
| | FPR | `0.3472 ± 0.1632` | `0.3472 ± 0.1632` | `0.0000` |
| | ROC-AUC / PR-AUC | `0.6925` / `0.5626` | `0.6925` / `0.5626` | `0.0000` |
| | Pooled CM (`TP/FN/FP/TN`) | `80 / 50 / 92 / 173` | `80 / 50 / 92 / 173` | `0` |
| **Mode B: Nested CV (Mid-Term)** | Accuracy | `0.8304 ± 0.0291` | `0.8304 ± 0.0291` | `0.0000` |
| | Balanced Accuracy | `0.8324 ± 0.0278` | `0.8324 ± 0.0278` | `0.0000` |
| | Failure Precision | `0.7146 ± 0.0773` | `0.7146 ± 0.0773` | `0.0000` |
| | Failure Recall | `0.8385 ± 0.1032` | `0.8385 ± 0.1032` | `0.0000` |
| | Failure F1 | `0.7649 ± 0.0319` | `0.7649 ± 0.0319` | `0.0000` |
| | FPR | `0.1736 ± 0.0771` | `0.1736 ± 0.0771` | `0.0000` |
| | ROC-AUC / PR-AUC | `0.9240` / `0.8475` | `0.9240` / `0.8475` | `0.0000` |
| | Pooled CM (`TP/FN/FP/TN`) | `109 / 21 / 46 / 219` | `109 / 21 / 46 / 219` | `0` |

**Conclusion:** All metrics, fold counts, and pooled confusion matrices reproduced identically (`0.0000` discrepancy).

---

## 2. Mean of Per-Fold Metrics vs Pooled Confusion Matrix Metrics

Because fold class counts vary slightly (`26` Failures per fold), averaging per-fold metrics can differ slightly from computing a ratio on the pooled 5-fold confusion matrix (`n = 395`):

| Mode | Metric | Mean of Per-Fold Metrics | Pooled Confusion Matrix Metric |
| :--- | :--- | :---: | :---: |
| **Mode A: Frozen RF (`0.30`)** | Failure Precision | `0.4262` | `90 / (90 + 121) = 0.4265` |
| (`TP=90, FN=40, FP=121, TN=144`) | Failure F1 | `0.5274` | `180 / (180 + 40 + 121) = 0.5279` |
| **Mode A: Nested CV** | Failure Precision | `0.4806` | `80 / (80 + 92) = 0.4651` |
| (`TP=80, FN=50, FP=92, TN=173`) | Failure F1 | `0.5306` | `160 / (160 + 50 + 92) = 0.5298` |
| **Mode B: Nested CV (Mid-Term)** | Failure Precision | `0.7146` | `109 / (109 + 46) = 0.7032` |
| (`TP=109, FN=21, FP=46, TN=219`) | Failure F1 | `0.7649` | `218 / (218 + 21 + 46) = 0.7649` |

*(Accuracy `328/395 = 0.8304` and Failure Recall `109/130 = 0.8385` match exactly because all outer folds are equal size `n=79` with `26` failures each.)*
