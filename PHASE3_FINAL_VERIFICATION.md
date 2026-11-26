# Phase 3.1 — Final Technical Verification Report

**Date:** 2026-11-26  
**Scope:** Technical & methodological audit of Phase 3 (`phase3_exp.py` and `MODEL_IMPROVEMENT_REPORT.md`). No production files (`app.py`, `src/predict.py`, datasets) were modified.

---

## 1. Confusion Matrix Audit (Failure = Positive Class, Label `0`)

For `Random Forest (baseline)` at `P(Failure) >= 0.30` on the test set (`n = 79`, `26` actual Failure, `53` actual Success):

| | Predicted: Failure (`0`, Positive) | Predicted: Success (`1`, Negative) |
| :--- | :---: | :---: |
| **Actual: Failure (`0`, `n=26`)** | **`TP = 14`** | **`FN = 12`** |
| **Actual: Success (`1`, `n=53`)** | **`FP = 20`** | **`TN = 33`** |

**Arithmetic Verification:**
- **Failure Precision:** `TP / (TP + FP) = 14 / (14 + 20) = 14 / 34 = 0.41176...` → **`0.412`** (matches)
- **Failure Recall:** `TP / (TP + FN) = 14 / (14 + 12) = 14 / 26 = 0.53846...` → **`0.538`** (matches)
- **Failure F1-score:** `2 * TP / (2*TP + FP + FN) = 28 / (28 + 20 + 12) = 28 / 60 = 0.46666...` → **`0.467`** (matches)

**Correction Applied:** Updated Section 6 of `MODEL_IMPROVEMENT_REPORT.md` so the 2×2 matrix explicitly uses Failure (`0`) as the positive class (`TP=14, FN=12, FP=20, TN=33`) rather than Success (`1`) (`TN=14, FP=12, FN=20, TP=33`). Underlying counts and metrics were unchanged.

---

## 2. Out-of-Fold (OOF) Prediction Audit (`phase3_exp.py`)

| Check | Status | Evidence from `phase3_exp.py` |
| :--- | :---: | :--- |
| Each training row predicted by model not trained on it | **PASS** | `cross_val_predict(pipe, X_tr, y_tr, cv=cv, method="predict_proba")` |
| Preprocessing fitted inside each fold | **PASS** | `pipe` wraps `build_preprocessor(...)` (`ColumnTransformer`) + classifier |
| Test set never used for threshold selection | **PASS** | `X_te, y_te` untouched until Phase 5 single-shot evaluation |
| Threshold selection uses training-only OOF predictions | **PASS** | Threshold sweep runs exclusively on `oof_probs` from `X_tr` (`n=316`) |
| Class `0` probability looked up via `classes_` | **ISSUE** | `phase3_exp.py` hardcoded `probs[:, 0]` instead of `list(pipe.classes_).index(0)` |

**Issue Documented:** Hardcoding `[:, 0]` in `phase3_exp.py` worked only because `y_tr` has sorted binary labels `[0, 1]`. Any future pipeline/script should explicitly index `list(pipe.classes_).index(0)` (as `src/predict.py` already does).

---

## 3. Threshold Selection Methodology Audit

- **How CV metrics were computed:** `cross_val_predict` generated pooled OOF probabilities of length `316`. `fold_metrics()` then sliced those OOF predictions by the 5 validation fold indices (`cv_obj.split(...)`), computed `accuracy`, `Pass_F1`, `Fail_P`, `Fail_R`, `Fail_F1` **per fold**, and averaged across the 5 folds (reporting mean ± std).
- **Selection Optimism Limitation:** Both selecting the optimal `(model, threshold)` pair and reporting its CV score (`Fail_F1 = 0.565`, `Fail_R = 0.713 ± 0.140`) used the **same** 5-fold OOF predictions. Without an outer nested CV loop, the CV score of the winning threshold is slightly optimistically biased (which partly explains why test Failure Recall was `0.538` vs CV `0.713`).

---

## 4. Comparative Test Results (`n = 79`, Fixed 80/20 Split)

| Model & Threshold | Accuracy | Pass F1 (1) | Fail Precision (0) | Fail Recall (0) | Fail F1 (0) | CM (`TP/FN/FP/TN`, Fail=0 pos) | Evaluation Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| DummyClassifier (`most_frequent`) | `0.671` | `0.803` | `0.000` | `0.000` | `0.000` | `0 / 26 / 0 / 53` | Baseline |
| Logistic Regression (baseline, `0.50`) | `0.658` | `0.761` | `0.474` | `0.346` | `0.400` | `9 / 17 / 10 / 43` | Baseline |
| Logistic Regression (`balanced`, `0.50`) | `0.595` | `0.686` | `0.400` | `0.462` | `0.429` | `12 / 14 / 18 / 35` | **Exploratory** (post-selection) |
| **Random Forest (baseline, `0.30`)** | `0.595` | `0.673` | `0.412` | **`0.538`** | **`0.467`** | **`14 / 12 / 20 / 33`** | **Phase 3 Single-Shot Test** |

*(Note: `Logistic Regression (balanced, 0.50)` is explicitly marked **Exploratory** because it was run after Phase 3 test evaluation and is not an independent test.)*

---

## 5. Production Compatibility Findings (`app.py`, `src/predict.py`)

To support the selected model and custom Failure threshold in production (without modifying the UI):
1. **`src/predict.py` (`predict_student`):** Already looks up `classes.index(0)` and `classes.index(1)` safely, **but** currently uses `int(pipeline.predict(input_df)[0])` (hardcoded `0.50` cutoff). It must accept `failure_threshold: float = 0.50` and set `pred_class = 0 if prob_failure >= failure_threshold else 1`.
2. **`app.py` (`get_ready_predictor`):** Currently trains all 4 models in `MODEL_CATALOG` and picks the best by **Test Success F1 (`pos_label=1`)** on `X_test`. It should instead use the CV-selected model (`Random Forest`, `n_estimators=200, max_depth=8, random_state=42`) trained on `X_train` (or full verified data once finalized) without selecting on `X_test`.
3. **`app.py` (`page_predict_student`):** Should pass `failure_threshold=0.30` to `predict_student` and ensure the UI text clearly explains that a student is flagged `"At Risk of Failing"` when `P(Failure) >= 30%` as an early-support precaution, even when `P(Success)` may still be up to `70%` (e.g., `65%` Pass / `35%` Fail).

---

## 6. Remaining Limitations & Final Recommendation

- **Limitations:** Small sample (`395` rows, `79` test rows), OOF threshold selection optimism, and high false-alarm rate (`20/53` passing students flagged as At-Risk at `th=0.30`).
- **Recommendation:** **Integrate (Controlled)** — Integrate `Random Forest (baseline)` with `P(Failure) >= 0.30` into `src/predict.py` and `app.py` *only* with clear beginner-friendly probability wording ("At Risk of Failing" when estimated risk ≥ 30%), **or** if `20/53` false alarms is too noisy for your classroom use case, continue experimenting with `0.35–0.40` thresholds. Awaiting your approval before touching `app.py` or `src/predict.py`.
