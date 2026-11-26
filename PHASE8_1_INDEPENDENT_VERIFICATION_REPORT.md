# Phase 8.1 — Independent Verification Report

**Date:** 2026-11-26  
**Scope:** Independent verification of `src/phase8_experiments.py`, threshold constraints, confidence intervals, Early production regression, `models/midterm_pipeline.joblib`, `pytest`, and live Browser QA. No model parameters or metrics were modified.

---

## 1. Nested CV & Leakage Audit (`src/phase8_experiments.py`)

| Check | Status | Verified Implementation Detail |
| :--- | :---: | :--- |
| Outer folds never used for model/threshold selection | **PASS** | `select_inner_winner(X_tr, y_tr, mode)` receives only `X_tr, y_tr` (`outer_train`); `X_val, y_val` are touched only after `best_pipe.fit(X_tr, y_tr)` |
| Preprocessing fitted only inside training folds | **PASS** | `Pipeline([("fe", ...), ("preprocessor", ColumnTransformer(...)), ("classifier", ...)])` is cloned/fitted inside `cross_val_predict` and `best_pipe.fit(X_tr, y_tr)` |
| Hyperparameter & threshold tuning inside Inner CV only | **PASS** | `inner_cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` runs inside `select_inner_winner` |
| Identical outer splits for Early & Mid-Term | **PASS** | Both modes use `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` on the identical `y` (`395` rows) |
| Failure (`class 0`) treated as positive class | **PASS** | `extract_failure_probs()` uses `list(pipe.classes_).index(0)` and `compute_failure_metrics()` uses `pos_label=0` |

*Minor code note:* Inside `select_inner_winner`, `probs = cross_val_predict(...)` indexes `probs[:, 0]`, which is safe for binary integer `y` (`[0, 1]`), while `extract_failure_probs()` explicitly uses `classes.index(0)`.

---

## 2. Threshold Verification (`LogReg_L2_C0.3_Bal`, Mid-Term `0.50`)

Inner-CV threshold table on all `395` rows (`select_inner_winner(prep_m.X, prep_m.y, "midterm")`):

| Threshold | Constraints Met (`R >= 0.55, FPR <= 0.35`) | Fail Recall | Fail Precision | Fail F1 | FPR | Balanced Acc | Accuracy |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `0.30` | True | `0.9769` | `0.6195` | `0.7582` | `0.2943` | `0.8413` | `0.7949` |
| `0.35` | True | `0.9538` | `0.6526` | `0.7750` | `0.2491` | `0.8524` | `0.8177` |
| `0.40` | True | `0.9231` | `0.6630` | `0.7717` | `0.2302` | `0.8464` | `0.8203` |
| `0.45` | True | `0.9154` | `0.6959` | `0.7907` | `0.1962` | `0.8596` | `0.8405` |
| **`0.50`** | **True** | **`0.8846`** | **`0.7188`** | **`0.7931`** | **`0.1698`** | **`0.8574`** | **`0.8481`** |
| `0.55` | True | `0.8000` | `0.7172` | `0.7564` | `0.1547` | `0.8226` | `0.8304` |

- **Per-Outer-Fold Constraint Compliance:**
  - **Mode B (Mid-Term):** **5 / 5 outer folds** satisfied `Fail Recall >= 0.55` (`0.731–1.000`) AND `FPR <= 0.35` (`0.075–0.283`) individually.
  - **Mode A (Early):** **2 / 5 outer folds** (`Fold 3` and `Fold 5`) met both constraints on the outer fold (`Fold 1` and `Fold 4` had `Fail Recall = 0.500`, `Fold 2` had `FPR = 0.623`).

---

## 3. Confidence Interval Audit (`[0.8048, 0.8559]`)

- `summarize_folds()` computes `mean ± 1.96 * (std / sqrt(5))` (`[0.8048, 0.8559]` for Mode B Accuracy `0.8304 ± 0.0291`).
- **Corrected Methodology & Limitations:**
  - Using Student's $t$ critical value with $df = k - 1 = 4$ ($t_{4, 0.975} = 2.776$) widens the interval to **`[0.7942, 0.8665]`**.
  - Even with $t_{4}$, the `5` outer CV folds share `75%` of each other's training data and are **not** independent observations, so fold-variance intervals remain approximate.

---

## 4. Production Regression & Mid-Term Artifact Audit

- **Early Production Model (`app.get_ready_predictor`):** Verified unchanged — `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42)`, `30` features (`G1/G2/G3` excluded), `threshold = 0.30`. Reproducible test cases: default profile → `pred=0, P(Fail)=0.3263`; at-risk (`failures=2, absences=15`) → `pred=0, P(Fail)=0.6606`.
- **Mid-Term Artifact (`models/midterm_pipeline.joblib`):** Loaded in a fresh Python process; `Schema match = True` (`31` features, `G2/G3 excluded = []`), and `np.max(np.abs(p_disk - p_fresh)) == 0.0` (exact prediction parity).
