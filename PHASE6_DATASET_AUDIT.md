# Phase 6A & 6B — New Dataset Audit (`student_performance.csv`)

**Date:** 2026-11-26  
**File Inspected:** `student_performance.csv` (`28,012,365` bytes; unmodified)  
**Scope:** Read-only audit of structure, distributions, quality, target definitions, and leakage risks.

---

## 1. Dataset Structure & Schema

- **Dimensions:** `1,000,000` rows × `6` columns.
- **Columns & Data Types:**
  1. `student_id` (`int64`) — Sequential ID (`1` to `1,000,000`; `1,000,000` unique values). **Exclude from features.**
  2. `weekly_self_study_hours` (`float64`) — `401` unique values (`0.0` to `40.0`).
  3. `attendance_percentage` (`float64`) — `501` unique values (`50.0` to `100.0`).
  4. `class_participation` (`float64`) — `101` unique values (`0.0` to `10.0`).
  5. `total_score` (`float64`) — `824` unique values (`9.4` to `100.0`). **Late outcome / target leakage — exclude.**
  6. `grade` (`str`) — `5` unique values (`A`, `B`, `C`, `D`, `F`). **Target source.**
- **Missing Values:** `0` missing cells (`0.00%`) across all `6` columns.
- **Exact Duplicate Rows:** `0` (because `student_id` is unique).
- **Feature-Only Duplicates (`weekly_self_study_hours`, `attendance_percentage`, `class_participation`):** `125,678` rows (`12.57%`) share identical 3-feature combinations due to 1-decimal rounding over `1,000,000` rows.

---

## 2. Numerical & Categorical Distributions

| Numerical Column | Mean | Median | Std | Min | Q1 (25%) | Q3 (75%) | Max | IQR Outliers |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `weekly_self_study_hours` | `15.029` | `15.0` | `6.899` | `0.0` | `10.3` | `19.7` | `40.0` | `3,541` (`0.35%`) |
| `attendance_percentage` | `84.711` | `85.0` | `9.424` | `50.0` | `78.3` | `91.8` | `100.0` | `3,518` (`0.35%`) |
| `class_participation` | `5.985` | `6.0` | `1.956` | `0.0` | `4.7` | `7.3` | `10.0` | `4,927` (`0.49%`) |
| `total_score` | `84.284` | `87.5` | `15.433` | `9.4` | `73.9` | `100.0` | `100.0` | `2,027` (`0.20%`) |

**`grade` Distribution (`n = 1,000,000`):**
- `A` (`85.0–100.0`): `548,644` (`54.86%`)
- `B` (`70.0–84.9`): `258,174` (`25.82%`)
- `C` (`55.0–69.9`): `141,980` (`14.20%`)
- `D` (`40.0–54.9`): `44,998` (`4.50%`)
- `F` (`9.4–39.9`): **`6,204` (`0.62%`)**

---

## 3. Correlations & Synthetic Structure Signals

| Feature | `weekly_self_study_hours` | `attendance_percentage` | `class_participation` | `total_score` |
| :--- | :---: | :---: | :---: | :---: |
| `weekly_self_study_hours` | `1.0000` | `-0.0010` | `0.0012` | **`0.8122`** |
| `attendance_percentage` | `-0.0010` | `1.0000` | `-0.000` | **`-0.0010`** |
| `class_participation` | `0.0012` | `-0.000` | `1.0000` | **`0.0007`** |
| `total_score` | **`0.8122`** | **`-0.0010`** | **`0.0007`** | `1.0000` |

**Key Audit Findings:**
1. **No demographics, family background, or prior grades exist** — only `3` early behavioral variables.
2. **Independent clipped-normal synthetic signature:** The `3` input features have near-zero mutual correlation (`|r| <= 0.0012`) and clean round means (`15.0`, `85.0`, `6.0`). Furthermore, `attendance_percentage` (`r = -0.0010`) and `class_participation` (`r = +0.0007`) have **zero linear relationship** with `total_score`; `total_score` is driven almost entirely by `weekly_self_study_hours` (`r = 0.8122`).

---

## 4. Target Definition & Data Leakage Analysis (Phase 6B)

- **Excluded Columns:**
  - `student_id`: Sequential identifier (`1..1,000,000`); no predictive meaning.
  - `total_score`: Final numeric score (`9.4–100.0`). `grade` is a 100% deterministic step function of `total_score` (`F < 40`, `D < 55`, `C < 70`, `B < 85`, `A >= 85`). Including `total_score` would cause **100% target leakage**.
- **Possible Binary Target Definitions:**
  - **Option 1 (Literal Failure — Selected for Experiments):** `Failure (0) = (grade == "F")` (`total_score < 40.0`) vs `Success (1) = grade in ["A", "B", "C", "D"]`. Yields `993,796` Pass (`99.38%`) vs `6,204` Fail (`0.62%`) — extreme **`160 : 1` imbalance**.
  - **Option 2 (Low-Performance Risk — Alternative):** `At-Risk (0) = grade in ["D", "F"]` (`total_score < 55.0`). Yields `948,798` Pass (`94.88%`) vs `51,202` At-Risk (`5.12%`) — `18.5 : 1` imbalance, but treats passing `D` grades as failures.
