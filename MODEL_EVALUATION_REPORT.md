# Baseline Model Evaluation Report — Student Success Predictor

**Date:** 2026-11-26  
**Active Dataset:** `student_data_original.csv` (`395` rows × `33` columns)  
**Target Definition:** `Success (1) = G3 >= 10` (`265`, `67.09%`), `Failure (0) = G3 < 10` (`130`, `32.91%`)  
**Scope:** Baseline experimentation and honest evaluation only (no UI changes, no production model replacement, no hyperparameter tuning).

---

## 1. Existing Implementation Inspection (Phase 1)

- **ML Pipeline (`src/preprocessing.py`, `src/train.py`):**
  - `prepare_features_and_target()` creates `result = (G3 >= 10).astype(int)` and drops `G1`, `G2`, `G3`, and `result` from `X`, leaving `30` early features (`13` numerical, `17` categorical).
  - `build_preprocessor()` builds an unfitted `ColumnTransformer` (`SimpleImputer(median)` + optional `StandardScaler` for numerical; `SimpleImputer(most_frequent)` + `OneHotEncoder(handle_unknown="ignore")` for categorical) wrapped inside each model's `Pipeline`.
- **Splitting Strategy:** `split_train_test()` uses `train_test_split(test_size=0.20, random_state=42, stratify=y)`.
- **Current Production Selection (`app.py`, `get_ready_predictor`):**
  - Trains Logistic Regression, Decision Tree (`max_depth=5`), Random Forest (`n_estimators=200, max_depth=8`), and KNN (`n_neighbors=7`) on `X_train`.
  - **Important Observation:** `app.py` currently selects the active model using `F1-score` (`pos_label=1`, Success class) on `X_test`. Selecting a model on `X_test` instead of training-only Cross-Validation — and optimizing Success F1 instead of Failure Recall (`pos_label=0`) — is a methodological limitation to address in a future improvement phase.

---

## 2. Dataset, Features Used, and Excluded Columns

- **Dataset:** `student_data_original.csv` (`395` students, `0` missing values, `0` duplicates).
- **Features Used (`30` early features):** `school`, `sex`, `age`, `address`, `famsize`, `Pstatus`, `Medu`, `Fedu`, `Mjob`, `Fjob`, `reason`, `guardian`, `traveltime`, `studytime`, `failures`, `schoolsup`, `famsup`, `paid`, `activities`, `nursery`, `higher`, `internet`, `romantic`, `famrel`, `freetime`, `goout`, `Dalc`, `Walc`, `health`, `absences`.
- **Excluded Columns (Leakage Prevention):** `G1`, `G2`, and `G3` are strictly excluded from `X`. `G3` is used only to generate the target `result` before dropping `G1–G3`.

---

## 3. Splitting Strategy & Preprocessing

- **Train/Test Split:** `80%` training / `20%` testing, stratified on `result`, `random_state=42`:
  - **Training Set:** `316` students (`212` Success, `104` Failure)
  - **Testing Set (Unseen):** `79` students (`53` Success, `26` Failure)
- **Preprocessing (Fitted on Training Data Only):**
  - Numerical (`13` cols): `SimpleImputer(strategy="median")` + `StandardScaler()` (enabled for Logistic Regression only; unscaled for DummyClassifier, Decision Tree, and Random Forest).
  - Categorical (`17` cols): `SimpleImputer(strategy="most_frequent")` + `OneHotEncoder(handle_unknown="ignore", sparse_output=False)`.

---

## 4. Models Evaluated

1. **DummyClassifier** (`strategy="most_frequent"`, `random_state=42`) — Always predicts the majority class (`Success = 1`). Serves as the minimum baseline any real model must beat.
2. **Logistic Regression** (`max_iter=1000`, `random_state=42`, with `StandardScaler`).
3. **Decision Tree** (`max_depth=5`, `random_state=42`, unscaled).
4. **Random Forest** (`n_estimators=200`, `max_depth=8`, `random_state=42`, unscaled).

---

## 5. Test Set Evaluation Metrics (`n = 79`, `26` Failure, `53` Success)

| Model | Accuracy | Pass Precision (1) | Pass Recall (1) | Pass F1 (1) | **Fail Precision (0)** | **Fail Recall (0)** | **Fail F1 (0)** |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| DummyClassifier (`most_frequent`) | `0.671` | `0.671` | `1.000` | `0.803` | `0.000` | `0.000` | `0.000` |
| **Logistic Regression** | `0.658` | `0.717` | `0.811` | `0.761` | `0.474` | **`0.346`** | **`0.400`** |
| Decision Tree (`max_depth=5`) | `0.671` | `0.708` | `0.868` | `0.780` | `0.500` | `0.269` | `0.350` |
| Random Forest (`n=200, depth=8`) | `0.633` | `0.671` | `0.887` | `0.764` | `0.333` | `0.115` | `0.171` |

---

## 6. Confusion Matrices & Failure Detection Breakdown (`pos_label = 0`)

Test set contains **`26` actual Failure cases** and **`53` actual Success cases**:

| Model | TN (Fail → Fail) | FP (Fail → Pass, **Missed!**) | FN (Pass → Fail) | TP (Pass → Pass) | Failure Cases Detected | Failure Cases Missed |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| DummyClassifier | `0` | `26` | `0` | `53` | `0 / 26` (`0.0%`) | `26 / 26` (`100.0%`) |
| **Logistic Regression** | **`9`** | **`17`** | `10` | `43` | **`9 / 26` (`34.6%`)** | **`17 / 26` (`65.4%`)** |
| Decision Tree | `7` | `19` | `7` | `46` | `7 / 26` (`26.9%`) | `19 / 26` (`73.1%`) |
| Random Forest | `3` | `23` | `6` | `47` | `3 / 26` (`11.5%`) | `23 / 26` (`88.5%`) |

---

## 7. Stratified 5-Fold Cross-Validation (Training Set Only, `n = 316`)

| Model | CV Accuracy (mean ± std) | CV Pass F1 (mean ± std) | CV Fail Precision (mean ± std) | **CV Fail Recall (mean ± std)** | **CV Fail F1 (mean ± std)** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| DummyClassifier | `0.671 ± 0.006` | `0.803 ± 0.004` | `0.000 ± 0.000` | `0.000 ± 0.000` | `0.000 ± 0.000` |
| Logistic Regression | `0.684 ± 0.043` | `0.780 ± 0.023` | `0.507 ± 0.108` | **`0.375 ± 0.140`** | `0.427 ± 0.131` |
| Decision Tree | `0.681 ± 0.052` | `0.778 ± 0.037` | `0.526 ± 0.118` | `0.365 ± 0.076` | **`0.429 ± 0.090`** |
| Random Forest | **`0.696 ± 0.033`** | **`0.805 ± 0.021`** | `0.610 ± 0.148` | `0.211 ± 0.064` | `0.312 ± 0.086` |

---

## 8. Model Comparison & Discussion

1. **Which model performs better overall?**
   - On 5-fold CV, `Random Forest` has the highest CV Accuracy (`0.696`) and Pass F1 (`0.805`), while `Logistic Regression` and `Decision Tree` achieve higher Failure F1 (`0.427` and `0.429`). On the unseen test set, none of the models beat `DummyClassifier` on raw Accuracy (`0.671`).
2. **Which model detects Failure cases better?**
   - **Logistic Regression** achieves the highest Test Failure Recall (`0.346`, detecting `9/26` failing students) and Test Failure F1 (`0.400`), as well as the highest CV Failure Recall (`0.375`). `Random Forest` is the worst at detecting failures on the test set (`0.115`, missing `23/26` failing students).
3. **Are the models better than `DummyClassifier`?**
   - **Only for Failure detection, NOT for Accuracy.** `DummyClassifier` gets `0.671` Accuracy and `0.803` Pass F1 simply by predicting Pass for everyone, but gets `0.000` Failure Recall. `Logistic Regression` and `Decision Tree` beat `DummyClassifier` meaningfully on Failure Recall (`0.346` and `0.269` vs `0.000`).
4. **Is the Failure Recall acceptable?**
   - **No.** Even the best baseline (`Logistic Regression` at `34.6%` test / `37.5%` CV Failure Recall) misses roughly **two-thirds** of students who will fail. For an early-support educational tool, missing `65%–88%` of at-risk students is too high.
5. **Are results stable across CV folds?**
   - **Moderately unstable**, especially for Failure metrics on a small `316`-row training set: `Logistic Regression` Failure Recall varies by `± 0.140` across folds (`~23%` to `~52%`), while `Decision Tree` is somewhat steadier (`0.365 ± 0.076`).

---

## 9. Limitations & Recommendations

- **Why baseline performance is limited:**
  1. Predicting final pass/fail *without* `G1` and `G2` is genuinely hard on `395` rows — early background and lifestyle features alone do not fully determine final exam grades.
  2. **Class imbalance (`265` Pass vs `130` Fail):** Unweighted models default toward predicting Pass, sacrificing Failure Recall.
  3. **Production selection criteria (`app.py`):** Currently picks the model with highest Test Success F1 (`Decision Tree` = `0.780`), rather than optimizing Failure Recall/F1 via Cross-Validation.
- **Recommended Next Steps (for future Phase 3 improvement, awaiting approval):**
  1. Test `class_weight="balanced"` (for Logistic Regression, Decision Tree, Random Forest) and probability threshold adjustment using **training-only 5-fold CV** to improve Failure Recall (`pos_label=0`).
  2. Select the production model based on **CV Failure F1 / Failure Recall** rather than Test Success F1.
  3. Keep `G1`, `G2`, `G3` strictly excluded from features and `student_data_original.csv` unmodified.
