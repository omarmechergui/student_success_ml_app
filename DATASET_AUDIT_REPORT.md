# Dataset Quality Audit Report — Student Success Predictor

**Audit Date:** 2026-11-26  
**Dataset Inspected:** `student_data.csv` (`790` rows × `33` columns)  
**Target Definition:** `Success = 1` if `G3 >= 10`, `Failure = 0` if `G3 < 10` (Early Prediction: `G1`, `G2`, `G3` excluded from input features `X`)

---

## 1. Executive Summary

| Audit Area | Status | Key Evidence |
| :--- | :---: | :--- |
| Dataset Structure & Schema | **PASS** | `790` rows, `33` expected columns (`17` string, `16` integer), `0` domain violations |
| Missing Values | **PASS** | `0` missing cells (`0.00%`) across all `33` columns |
| Exact & Feature Duplicates | **WARNING** | `6` exact duplicate rows (`0.76%`); `16` feature-only duplicate rows excluding `G1–G3` (`2.03%`) |
| Near-Duplicates & Added Cohort (`395..789`) | **CRITICAL** | `293 / 395` rows (`74.18%`) in `395..789` match `0..394` on `>= 28/33` columns; `338` rows involved in `>= 28/30` feature near-duplicates |
| Original 395-Row File Availability | **UNKNOWN** | Standalone 395-row CSV is no longer on disk (only `student_data.csv` with 790 rows exists; no Git repo) |
| Target Distribution (`G3 >= 10`) | **PASS** | `515` Success (`65.19%`) vs `275` Failure (`34.81%`); mild imbalance (`1.87 : 1`) |
| Pipeline Anti-Leakage Rules | **PASS** | `src/preprocessing.py` excludes `G1`, `G2`, `G3` from `X` and fits `ColumnTransformer` inside `Pipeline` on `X_train` only |
| Train/Test Split Contamination Risk | **CRITICAL** | `57 / 158` test rows (`36.08%`) under 80/20 stratified split have a near-identical twin (`>= 28/30` features) in `X_train` |

**Final Suitability Decision:** **C. NOT READY FOR TRAINING** *(as-is on the 790-row file; see Section 13 for exact remediation options).*

---

## 2. Dataset Structure

- **Dimensions:** `790` rows × `33` columns.
- **Data Types:** `17` string columns (`str`), `16` integer columns (`int64`).
- **Expected 33 Columns:** All `33` expected columns (`school`, `sex`, `age`, `address`, `famsize`, `Pstatus`, `Medu`, `Fedu`, `Mjob`, `Fjob`, `reason`, `guardian`, `traveltime`, `studytime`, `failures`, `schoolsup`, `famsup`, `paid`, `activities`, `nursery`, `higher`, `internet`, `romantic`, `famrel`, `freetime`, `goout`, `Dalc`, `Walc`, `health`, `absences`, `G1`, `G2`, `G3`) are present.
- **Unexpected Columns / Invalid Values:** `0` unexpected columns; `0` out-of-range numeric values or invalid categorical labels (`domain_violations = []`).
- **Classification:** **PASS**

---

## 3. Missing Values

- **Total Missing Cells:** `0` out of `26,070` cells (`0.00%`) across all `33` columns.
- **Impact on Training:** None for the current file. Internally, `src/preprocessing.py` still includes `SimpleImputer` inside the `Pipeline` as a safety net for future data.
- **Visualization:** `audit_results/02_missing_values.png`
- **Classification:** **PASS**

---

## 4. Duplicate Analysis

Because the dataset has **no unique student ID column**, identical rows do not automatically prove two records belong to the same real person — however, matching across 30–33 attributes is a strong red flag for duplicated or perturbed records.

| Duplicate Check | Extra Rows | % of 790 | Total Rows Involved (`keep=False`) | % Involved |
| :--- | :---: | :---: | :---: | :---: |
| 1. Exact duplicate rows (all `33` columns) | `6` | `0.76%` | `12` | `1.52%` |
| 2. Feature-only duplicates (excluding `G1, G2, G3` — `30` features) | `16` | `2.03%` | `32` | `4.05%` |
| 3. Near-duplicate pairs (`>= 28` of `30` early features identical) | `169` pairs | — | `338` | `42.78%` |
| 4. Internal duplicates within `rows 0..394` alone | `0` | `0.00%` | `0` | `0.00%` |
| 5. Internal duplicates within `rows 395..789` alone | `0` | `0.00%` | `0` | `0.00%` |

- **Visualization:** `audit_results/03_duplicate_analysis.png`
- **Classification:** **WARNING** (exact/feature duplicates) & **CRITICAL** (near-duplicates).

---

## 5. Target Distribution

Using `Success = 1 if G3 >= 10 else 0`:

- **Total Students:** `790`
- **Success (`G3 >= 10`):** `515` (`65.19%`)
- **Failure (`G3 < 10`):** `275` (`34.81%`)
- **Imbalance Ratio:** `1.87 : 1` (mild imbalance — Accuracy alone would give `65.19%` by always predicting Pass).
- **Final Grade (`G3`) Stats:** Mean = `10.428`, Median = `11.0`, Std = `4.585`, Min = `0`, Q1 = `8.0`, Q3 = `14.0`, Max = `20`, Zero grades (`G3 == 0`) = `65` (`8.23%`).
- **Comparison with Original 395-Row Cohort (`rows 0..394`):**
  - `rows 0..394`: `265` Pass (`67.09%`) / `130` Fail (`32.91%`)
  - `rows 395..789`: `250` Pass (`63.29%`) / `145` Fail (`36.71%`)
  - Overall Pass rate shifted slightly from `67.09%` to `65.19%` (`-1.90` percentage points).
- **Visualization:** `audit_results/01_target_distribution.png`
- **Classification:** **PASS**

---

## 6. Numerical Feature Analysis

Full per-feature statistics are saved in `audit_results/audit_numerical_summary.csv` and plotted in `audit_results/04_numerical_distributions.png` and `audit_results/06_correlation_heatmap.png`.

Key highlights (`n = 790`):
- **`failures`:** Mean `0.366`, Median `0.0`, Std `0.751`, IQR `0.0`, `191` IQR outliers (`24.18%` — any student with `>= 1` failure, since 75% have `0`), skewness `2.235`.
- **`absences`:** Mean `5.737`, Median `4.0`, Std `7.996`, Min `0`, Max `75`, IQR `8.0`, `32` IQR outliers (`4.05%`), right-skewed (`3.613`).
- **`studytime`:** Mean `2.039`, Median `2.0`, Std `0.879`, `62` IQR outliers (`7.85%` — level `4`).
- **`age`:** Mean `16.691`, Median `17.0`, Min `15`, Max `22`, `2` IQR outliers (`0.25%`).
- **`Dalc`:** Mean `1.516`, Median `1.0`, `37` IQR outliers (`4.68%`), skewness `2.082`.
- **`G1`, `G2`, `G3`:** Means `10.932`, `10.722`, `10.428` (strictly excluded from early-prediction `X`).
- **Classification:** **PASS** (distributions are valid; `absences`, `failures`, and `Dalc` are naturally right-skewed).

---

## 7. Categorical Feature Analysis

Full frequency tables are saved in `audit_results/audit_categorical_summary.csv` and plotted in `audit_results/05_categorical_distributions.png`.

- **All `17` categorical columns** contain only valid, expected categories.
- **Rare Categories (`< 5%` of `790` rows):**
  - `higher == "no"`: `38` students (`4.81%`)
  - `Fjob == "health"`: `37` students (`4.68%`)
- **Dominant Categories (> 80%):** `higher == "yes"` (`95.19%`), `Pstatus == "T"` (`89.24%`), `school == "GP"` (`88.48%`), `schoolsup == "no"` (`86.84%`), `internet == "yes"` (`83.54%`), `nursery == "yes"` (`80.00%`).
- **Classification:** **PASS**

---

## 8. Original vs Updated Comparison (`rows 0..394` vs `rows 395..789`)

- **Provenance Limitation:** No standalone original 395-row CSV file exists on disk, and Git is not initialized in the workspace. Therefore, we cannot verify file history externally. However, `rows 0..394` have `0` internal duplicates and `265` Pass / `130` Fail — matching the original 395-row dataset observed prior to the update.
- **Statistical Comparison (`audit_results/audit_h1_vs_h2_comparison.csv`, `audit_results/07_original_vs_added_comparison.png`):**
  - Across **all `33` columns**, KS / Mann-Whitney U tests (numerical) and Chi-square tests (categorical) found **zero statistically significant distribution differences (`all p >= 0.05`)** between `rows 0..394` and `rows 395..789`.
  - Effect sizes are near zero (e.g., `G3` Cohen's `d` and categorical Cramér's `V` are tiny), and grade correlations are nearly identical: `corr(G1, G3)` is `0.8015` vs `0.8082`, and `corr(G2, G3)` is `0.9049` vs `0.9054`.
- **Classification:** **UNKNOWN** (external original file unavailable for provenance verification).

---

## 9. Synthetic Data Investigation

We distinguish carefully between **confirmed duplicates**, **suspicious patterns**, **statistical evidence**, and **unknown provenance**:

1. **Confirmed Duplicates:** `6` rows in `rows 395..789` are **100% identical across all 33 columns** to rows in `rows 0..394`. `16` additional rows share identical values across all `30` early features (`G1–G3` excluded).
2. **Suspicious Patterns (Nearest-Neighbor Analysis):**
   - Measuring how many columns each row in `rows 395..789` shares with its closest match in `rows 0..394`:
     - Minimum matching columns: `22 / 33`
     - **Median matching columns: `29 / 33`**
     - **`293` out of `395` added rows (`74.18%`) match a row in `rows 0..394` on at least `28 out of 33` columns.**
   - In independent real-world student sampling, 74% of new students matching an existing student on 28–33 separate attributes simultaneously is extraordinarily unlikely. This pattern is consistent with **row-level perturbation / jittered augmentation** of the first 395 rows.
3. **Unknown Provenance:** Without generation logs or source metadata, we **do not** claim with certainty how `rows 395..789` were created, nor do we treat them as confirmed real students.
- **Classification:** **CRITICAL** (suspected perturbed/augmented records with unknown provenance).

---

## 10. Leakage and Contamination Risks

- **Code-Level Anti-Leakage Check (`src/preprocessing.py`):** **PASS**
  - `prepare_features_and_target()` drops `G1`, `G2`, `G3`, and `result` from `X` (`(790, 30)`).
  - `split_train_test()` splits `X` and `y` **before** any `ColumnTransformer`, `OneHotEncoder`, or `StandardScaler` is fitted inside `Pipeline`.
- **Data-Level Train/Test Contamination Check (80/20 stratified split, `random_state=42`):** **CRITICAL**
  - `1 / 158` test rows (`0.63%`) has an **exact 33-column match** in `X_train`.
  - `3 / 158` test rows (`1.90%`) have an **exact 30-feature match** in `X_train`.
  - **`57 / 158` test rows (`36.08%`) have a near-identical twin (`>= 28/30` features matching) in `X_train`!**
  - **Consequence:** A model evaluated on a random 80/20 split of this 790-row file can "memorize" near-identical training students and score artificially high on the 36% overlapping test rows, giving **untrustworthy evaluation metrics**.

---

## 11. Data Quality Issues Summary

1. **CRITICAL — Near-Duplicate Augmentation / Unknown Provenance (`rows 395..789`):** 74.18% of added rows match `rows 0..394` on `>= 28/33` columns, causing `36.08%` near-duplicate train/test contamination.
2. **WARNING — Exact & Feature-Only Duplicates:** `6` exact 33-column duplicates and `16` feature-only duplicates inflate sample counts.
3. **UNKNOWN — Missing Standalone Original Dataset & Git History:** No separate 395-row backup or Git commit history exists in the workspace.

---

## 12. Recommendations

1. **Do NOT train or evaluate on the 790-row file as-is.**
2. **Create a separate cleaned copy** (never overwrite `student_data.csv`):
   - **Option A (Recommended for Honest Evaluation):** Extract only verified real records (or `rows 0..394`, which have `0` internal duplicates) into `student_data_clean.csv` (`395` rows) if `rows 395..789` were synthetically perturbed.
   - **Option B (If `rows 395..789` are kept for training only):** Remove the `6` exact duplicates and `16` feature-only duplicates, **AND** use **Group-aware splitting (`GroupShuffleSplit` / `GroupKFold`)** where near-duplicate clusters (`>= 28/30` features) are forced to stay together in either Train or Test — never split across both! (Or hold out `rows 0..394` as a clean test/benchmark set and never evaluate on augmented rows.)
3. **Initialize Git** (`git init`) and keep raw vs cleaned datasets separate (`data/raw/`, `data/processed/`).

---

## 13. Final Dataset Suitability Decision

**Decision: C. NOT READY FOR TRAINING**

**Why:** Although the dataset has zero missing values, zero schema errors, and the codebase prevents `G1`/`G2`/`G3` feature leakage, **36.08% of test rows under a standard 80/20 split have a near-identical twin (`>= 28/30` features) in the training set**, and **74.18% of the newly added 395 rows match the first 395 rows on `>= 28/33` columns** with unknown provenance. Training and evaluating on this 790-row file as-is would produce **misleading, overly optimistic evaluation scores** rather than trustworthy real-world performance.
