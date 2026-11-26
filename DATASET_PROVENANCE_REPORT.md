# Dataset Provenance Investigation & Audit Validation Report

**Project:** Student Success Predictor  
**Dataset Inspected:** `student_data.csv` (`790` rows × `33` columns)  
**Investigation Mode:** Read-only forensic & methodological audit (no records modified, no models retrained)

---

## 1. Data Origin Investigation

A full recursive search of the workspace (`C:\Users\USER\Desktop\ml_miadmin`) found:

- **No** data generation, SMOTE, oversampling, noise-injection, or CSV-merging scripts.
- **No** Jupyter notebooks (`.ipynb`), backup CSVs (`.bak`, `.tmp`), or log files explaining the expansion from `395` to `790` rows.
- **No** Git repository (`git status` returned `fatal: not a git repository`).
- **Single CSV on disk:** `student_success_ml_app/student_data.csv` (`790` rows, `84,523` bytes). The standalone 395-row file is no longer present on disk.

**Conclusion on Origin:** There is **no code or version-control trail** in the workspace documenting how `rows 395..789` were created.

---

## 2. Evidence of Augmentation or Perturbation

Although no generation script was found, inspecting the row order of `student_data.csv` uncovered a **1-to-1 positional pairing** between `row i` (`0..394`) and `row i + 395` (`395..789`):

- **Every single one** of the `16` identical 30-feature duplicate pairs sits at exact offset `(i, i + 395)` (e.g., `[13, 408]`, `[30, 425]`, `[68, 463]`, `[96, 491]`, `[373, 768]`, `[383, 778]`).
- Across **all `395` pairs `(i, i + 395)`**:
  - **Matching columns (out of 33):** Min `22`, Median `29.0`, Mean `28.80`, Max `33`.
  - **Matching early features (out of 30):** Min `20`, Median `27.0`, Mean `27.11`, Max `30`.
  - **Bounded numerical differences (`h2[col] - h1[col]`):**
    - `age`, `Medu`, `Fedu`, `traveltime`, `studytime`, `failures`, `famrel`, `freetime`, `goout`, `Dalc`, `Walc`, `health`: **100% of all changes are strictly `±1`** (`diff_range = [-1, 1]`, mean absolute change = `1.00`).
    - `absences`, `G1`, `G2`, `G3`: **100% of all changes are strictly `±1` or `±2`** (`diff_range = [-2, 2]`, mean absolute change = `1.07–1.25`).
  - **Categorical mismatches (out of 17 early categoricals):** `206 / 395` pairs (`52.15%`) have **0** categorical changes, `131` (`33.16%`) have `1`, `47` (`11.90%`) have `2`, `9` (`2.28%`) have `3`, and `2` have `4–5`.
  - **Z-scored numerical L2 distance (13 early numerical columns):** Min `0.000`, Median `1.283`, Max `2.993`.

**Interpretation (Beginner-Friendly):** In independent real-world student data, row `395` would not line up position-by-position with row `0` (and row `789` with row `394`) with `±1`/`±2` integer shifts. This is strong statistical evidence of **row-level perturbation/augmentation** — though without source logs, its exact provenance remains **unknown**.

---

## 3. Similarity Methodology Validation (`src/audit.py`)

We reviewed `src/audit.py` and tested whether its `28/30` (early features) and `28/33` (all columns) thresholds are justified:

- **G1, G2, G3 Exclusion:** Verified **correct**. `src/audit.py` and `src/preprocessing.py` exclude `G1`, `G2`, `G3` from the `30` early features.
- **Null Baseline (Random Student Comparison):** When columns are randomly permuted to simulate independent students, the maximum match between any two random students out of `30` early features has:
  - Median = `21.0`, 95th percentile = `23.0`, Absolute Max = `25 / 30` (**0% reach `28/30`**).
- **Threshold Sweep (30 Early Features):**

| Threshold | Clusters | Rows in Clusters (% of 790) | Cross-Half Clusters | Label Conflicts | Test Rows Matching Train (`n=158`) |
| :---: | :---: | :---: | :---: | :---: | :---: |
| `>= 25 / 30` | `361` | `748` (`94.7%`) | `361` | `33` | `115` (`72.8%`) |
| `>= 26 / 30` | `327` | `655` (`82.9%`) | `327` | `24` | `102` (`64.6%`) |
| `>= 27 / 30` | `266` | `533` (`67.5%`) | `266` | `21` | `85` (`53.8%`) |
| **`>= 28 / 30`** | **`185`** | **`370` (`46.8%`)** | **`184`** | **`12`** | **`57` (`36.1%`)** |
| `>= 29 / 30` | `80` | `160` (`20.3%`) | `79` | `4` | `27` (`17.1%`) |
| `30 / 30` (Exact) | `16` | `32` (`4.1%`) | `16` | `0` | `3` (`1.9%`) |

- **Limitation of `28/30` Simple Counting:** Counting exact column matches treats binary columns (`schoolsup`) and 75-value columns (`absences`) equally, and missed `~26%` of the `(i, i + 395)` pairs where `3–10` columns shifted by `±1` simultaneously. Combining **categorical mismatch count (`<= 5/17`)** and **Z-scored numerical L2 distance (`<= 2.99`)** captures **all `395` pairs** cleanly.

---

## 4. Duplicate Cluster Analysis

- **Exact 33/33 Duplicate Groups:** `6` pairs (`12` rows), all crossing `rows 0..394` and `rows 395..789` at `(i, i + 395)`.
- **Identical 30/30 Early-Feature Groups:** `16` pairs (`32` rows), **100% (`16/16`) crossing halves at `(i, i + 395)`**.
  - Within these `16` identical early-feature pairs, `5` pairs have different `G3` values (by `1` point, e.g., `13` vs `12`, `18` vs `17`, `8` vs `7`), and `0` pairs cross the `G3 >= 10` Pass/Fail boundary.
- **Near-Duplicate Connected Components (`>= 28/30`):** `185` clusters (`370` rows, `46.8%` of dataset), with `184 / 185` crossing between the first and second halves.

---

## 5. Conflicting Target-Label Investigation

- Across the `395` positional pairs `(i, i + 395)`:
  - `G3` is identical in `233 / 395` pairs (`58.99%`) and differs by `±1` or `±2` in `162 / 395` pairs (`41.01%`).
  - **`29 / 395` pairs (`7.34%`) have conflicting Pass/Fail target labels** (one row has `G3 >= 10` while its paired row has `G3 < 10`).
- At `>= 28/30` early-feature similarity, `12 / 185` clusters (`6.49%`) have conflicting Pass/Fail labels.
- **Implication:** Two nearly identical student profiles having opposite Pass/Fail labels introduces irreducible label noise for any classifier.

---

## 6. Train/Test Contamination Assessment

On the existing 80/20 stratified split (`random_state=42`, `632` train / `158` test):

- **Exact 33/33 matches across Train/Test:** `1 / 158` (`0.63%`)
- **Identical 30/30 early-feature matches across Train/Test:** `3 / 158` (`1.90%`)
- **Near-duplicate (`>= 28/30`) matches across Train/Test:** **`57 / 158` (`36.08%`)**
- **Positional `(i, i + 395)` pairs split across Train/Test:** Because random splitting treats all 790 rows independently, most pairs are split with one member in Train and the other in Test — producing **optimistically biased evaluation scores**.

**Group-Aware Split Test (`GroupShuffleSplit` with `group = row_index % 395`):**
- When paired rows `(i, i + 395)` are forced into the same group (`632` train / `158` test), **`0 / 158` (`0.00%`)** of test rows have a `>= 28/30` match in `X_train`!
- Thus, `GroupShuffleSplit` or `GroupKFold` **eliminates cross-split pair leakage** — though it does not fix unverified provenance or the `7.34%` label conflicts inside `rows 395..789`.

---

## 7. Limitations

- **What can be verified:** `student_data.csv` has `790` rows, `0` missing values, `6` exact duplicates, `16` identical 30-feature pairs, `100%` positional `(i, i + 395)` alignment with `±1`/`±2` numerical differences, `29` pair label conflicts, and `36.08%` near-duplicate train/test overlap.
- **What can only be suspected:** `rows 395..789` appear to be generated by perturbing `rows 0..394`.
- **What cannot be established:** Without the standalone 395-row source file, Git history, or generation scripts, we **cannot** independently prove that `rows 0..394` are unmodified original records, nor confirm the exact tool/script that created `rows 395..789`.

---

## 8. Recommended Dataset Strategy

**Recommendation: `E. Insufficient evidence to decide`** *(with clear next-step paths once you confirm provenance)*

**Why `E`:**
1. Under strict audit rules, we cannot assume `rows 0..394` are verified original records without the original file or Git history (ruling out blind selection of **B**).
2. Keeping all `790` rows as-is (**A**) causes `36.08%` train/test contamination.
3. Even with `GroupShuffleSplit` (**C**), `rows 395..789` have unverified provenance and `7.34%` conflicting target labels (`29/395` pairs), which can distort model learning.

**Actionable Paths Once You Confirm Origin:**
- **If you confirm `rows 0..394` are your untouched original UCI dataset (or restore your original 395-row CSV):** Choose **B** — save a separate clean `395`-row file and train/evaluate on real student records only.
- **If `rows 395..789` were intentionally added for experimentation and you want to keep them:** Choose **C** — deduplicate exact/feature-identical rows and use `GroupShuffleSplit` / `GroupKFold` (grouped by pair/cluster ID) so paired rows never cross between Train and Test.
