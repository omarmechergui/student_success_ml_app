"""
Dataset Quality Audit & Synthetic/Leakage Investigation Engine.

Read-only analysis of `student_data.csv` that:
- Never modifies or overwrites the original CSV.
- Never retrains or tunes production models.
- Outputs structured metrics, CSV summaries, and Matplotlib/Seaborn charts
  into `audit_results/`.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy import stats
import seaborn as sns

from src.data_loader import LEAKAGE_COLUMNS, PASS_THRESHOLD, TARGET_COLUMN, create_target_column
from src.preprocessing import prepare_features_and_target, split_train_test

EXPECTED_COLUMNS: list[str] = [
    "school", "sex", "age", "address", "famsize", "Pstatus",
    "Medu", "Fedu", "Mjob", "Fjob", "reason", "guardian",
    "traveltime", "studytime", "failures", "schoolsup", "famsup",
    "paid", "activities", "nursery", "higher", "internet", "romantic",
    "famrel", "freetime", "goout", "Dalc", "Walc", "health",
    "absences", "G1", "G2", "G3",
]

NUMERIC_BOUNDS: dict[str, tuple[int, int]] = {
    "age": (15, 22),
    "Medu": (0, 4),
    "Fedu": (0, 4),
    "traveltime": (1, 4),
    "studytime": (1, 4),
    "failures": (0, 4),
    "famrel": (1, 5),
    "freetime": (1, 5),
    "goout": (1, 5),
    "Dalc": (1, 5),
    "Walc": (1, 5),
    "health": (1, 5),
    "absences": (0, 93),
    "G1": (0, 20),
    "G2": (0, 20),
    "G3": (0, 20),
}

CATEGORICAL_DOMAINS: dict[str, set[str]] = {
    "school": {"GP", "MS"},
    "sex": {"F", "M"},
    "address": {"U", "R"},
    "famsize": {"LE3", "GT3"},
    "Pstatus": {"T", "A"},
    "Mjob": {"teacher", "health", "services", "at_home", "other"},
    "Fjob": {"teacher", "health", "services", "at_home", "other"},
    "reason": {"home", "reputation", "course", "other"},
    "guardian": {"mother", "father", "other"},
    "schoolsup": {"yes", "no"},
    "famsup": {"yes", "no"},
    "paid": {"yes", "no"},
    "activities": {"yes", "no"},
    "nursery": {"yes", "no"},
    "higher": {"yes", "no"},
    "internet": {"yes", "no"},
    "romantic": {"yes", "no"},
}


@dataclass
class AuditResults:
    """Container for all computed audit tables and key metrics."""

    shape: tuple[int, int]
    missing_summary: pd.DataFrame
    duplicate_summary: dict[str, Any]
    target_summary: dict[str, Any]
    numerical_summary: pd.DataFrame
    categorical_summary: pd.DataFrame
    domain_violations: list[dict[str, Any]]
    h1_vs_h2_comparison: pd.DataFrame
    synthetic_signals: dict[str, Any]
    leakage_and_contamination: dict[str, Any]
    findings_table: pd.DataFrame


def check_structure_and_domains(df: pd.DataFrame) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Verify expected 33 columns, types, and valid value domains."""
    actual_cols = list(df.columns)
    missing_cols = [c for c in EXPECTED_COLUMNS if c not in actual_cols]
    unexpected_cols = [c for c in actual_cols if c not in EXPECTED_COLUMNS]

    violations: list[dict[str, Any]] = []
    for col, (low, high) in NUMERIC_BOUNDS.items():
        if col in df.columns:
            series = pd.to_numeric(df[col], errors="coerce")
            bad = df[series.isna() | (series < low) | (series > high)]
            if not bad.empty:
                violations.append(
                    {
                        "column": col,
                        "issue": f"Out of range [{low}, {high}] or non-numeric",
                        "count": int(len(bad)),
                    }
                )

    for col, allowed in CATEGORICAL_DOMAINS.items():
        if col in df.columns:
            vals = df[col].dropna().astype(str).str.strip()
            bad = vals[~vals.isin(allowed)]
            if not bad.empty:
                violations.append(
                    {
                        "column": col,
                        "issue": f"Unexpected category values: {sorted(bad.unique().tolist())}",
                        "count": int(len(bad)),
                    }
                )

    structure = {
        "rows": int(df.shape[0]),
        "columns": int(df.shape[1]),
        "expected_33_columns_present": len(missing_cols) == 0 and len(unexpected_cols) == 0,
        "missing_expected_columns": missing_cols,
        "unexpected_columns": unexpected_cols,
        "dtypes": {col: str(dtype) for col, dtype in df.dtypes.items()},
    }
    return structure, violations


def analyze_missing_values(df: pd.DataFrame) -> pd.DataFrame:
    """Compute missing value counts and percentages for every column."""
    total = len(df)
    rows = []
    for col in df.columns:
        miss = int(df[col].isna().sum())
        rows.append(
            {
                "column": col,
                "missing_count": miss,
                "missing_pct": round((miss / total * 100.0) if total else 0.0, 4),
            }
        )
    return pd.DataFrame(rows)


def analyze_duplicates(df: pd.DataFrame) -> dict[str, Any]:
    """Investigate exact, feature-only (excluding G1/G2/G3), and near-duplicate records."""
    early_cols = [c for c in df.columns if c not in LEAKAGE_COLUMNS]
    n = len(df)

    exact_extra = int(df.duplicated(keep="first").sum())
    exact_involved = int(df.duplicated(keep=False).sum())

    feat_extra = int(df.duplicated(subset=early_cols, keep="first").sum())
    feat_involved = int(df.duplicated(subset=early_cols, keep=False).sum())

    # Near-duplicate check across 30 early features (>= 28/30 identical)
    early_arr = df[early_cols].values
    near_pairs = 0
    near_rows: set[int] = set()
    for i in range(n):
        matches = (early_arr[i + 1 :] == early_arr[i]).sum(axis=1)
        close_idx = np.where((matches >= 28) & (matches < len(early_cols)))[0]
        if len(close_idx) > 0:
            near_pairs += int(len(close_idx))
            near_rows.add(i)
            for j in close_idx:
                near_rows.add(i + 1 + int(j))

    return {
        "total_rows": n,
        "exact_duplicate_extra_rows": exact_extra,
        "exact_duplicate_extra_pct": round(exact_extra / n * 100.0, 2) if n else 0.0,
        "exact_duplicate_involved_rows": exact_involved,
        "exact_duplicate_involved_pct": round(exact_involved / n * 100.0, 2) if n else 0.0,
        "feature_only_duplicate_extra_rows": feat_extra,
        "feature_only_duplicate_extra_pct": round(feat_extra / n * 100.0, 2) if n else 0.0,
        "feature_only_duplicate_involved_rows": feat_involved,
        "feature_only_duplicate_involved_pct": round(feat_involved / n * 100.0, 2) if n else 0.0,
        "near_duplicate_pairs_28plus_of_30": near_pairs,
        "near_duplicate_rows_involved": len(near_rows),
    }


def analyze_target(df: pd.DataFrame) -> dict[str, Any]:
    """Compute target (G3 >= 10) distribution and G3 statistics."""
    df_t = create_target_column(df, threshold=PASS_THRESHOLD)
    y = df_t[TARGET_COLUMN]
    total = int(len(y))
    succ = int((y == 1).sum())
    fail = int((y == 0).sum())
    g3 = df_t["G3"]

    return {
        "total": total,
        "success_count": succ,
        "success_pct": round(succ / total * 100.0, 2) if total else 0.0,
        "failure_count": fail,
        "failure_pct": round(fail / total * 100.0, 2) if total else 0.0,
        "imbalance_ratio": round(succ / fail, 2) if fail else None,
        "g3_mean": round(float(g3.mean()), 3),
        "g3_median": round(float(g3.median()), 3),
        "g3_std": round(float(g3.std()), 3),
        "g3_min": int(g3.min()),
        "g3_q1": float(g3.quantile(0.25)),
        "g3_q3": float(g3.quantile(0.75)),
        "g3_max": int(g3.max()),
        "g3_zero_count": int((g3 == 0).sum()),
    }


def analyze_numerical_features(df: pd.DataFrame) -> pd.DataFrame:
    """Compute summary stats and IQR outlier counts for every numerical feature."""
    num_cols = df.select_dtypes(include=["number"]).columns.tolist()
    rows = []
    for col in num_cols:
        s = df[col].dropna()
        q1 = float(s.quantile(0.25))
        q3 = float(s.quantile(0.75))
        iqr = q3 - q1
        lower = q1 - 1.5 * iqr
        upper = q3 + 1.5 * iqr
        outliers = int(((s < lower) | (s > upper)).sum())
        rows.append(
            {
                "feature": col,
                "mean": round(float(s.mean()), 3),
                "median": round(float(s.median()), 3),
                "std": round(float(s.std()), 3),
                "min": float(s.min()),
                "q1": q1,
                "q3": q3,
                "max": float(s.max()),
                "iqr": iqr,
                "iqr_outlier_count": outliers,
                "iqr_outlier_pct": round(outliers / len(s) * 100.0, 2) if len(s) else 0.0,
                "skewness": round(float(s.skew()), 3),
            }
        )
    return pd.DataFrame(rows)


def analyze_categorical_features(df: pd.DataFrame) -> pd.DataFrame:
    """Summarize unique values, top frequencies, and rare categories (<5%) for categoricals."""
    cat_cols = [c for c in df.columns if not pd.api.types.is_numeric_dtype(df[c])]
    total = len(df)
    rows = []
    for col in cat_cols:
        vc = df[col].astype(str).value_counts()
        rare = {k: int(v) for k, v in vc.items() if (v / total) < 0.05}
        rows.append(
            {
                "feature": col,
                "unique_count": int(vc.shape[0]),
                "top_value": str(vc.index[0]),
                "top_count": int(vc.iloc[0]),
                "top_pct": round(float(vc.iloc[0]) / total * 100.0, 2),
                "rare_categories_lt_5pct": str(rare) if rare else "None",
                "value_counts": str({str(k): int(v) for k, v in vc.items()}),
            }
        )
    return pd.DataFrame(rows)


def compare_halves_and_detect_synthetic(df: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, Any]]:
    """
    Compare rows 0..394 (First Half) vs rows 395..789 (Second Half) when len(df) == 790.
    Uses KS test, Mann-Whitney U, Cohen's d, Chi-square, Cramer's V, and nearest-neighbor checks.
    """
    if len(df) < 790:
        return pd.DataFrame(), {"comparable": False, "reason": "Fewer than 790 rows."}

    h1 = df.iloc[:395].reset_index(drop=True)
    h2 = df.iloc[395:].reset_index(drop=True)

    comp_rows: list[dict[str, Any]] = []
    for col in df.columns:
        if pd.api.types.is_numeric_dtype(df[col]):
            a, b = h1[col].values, h2[col].values
            ks_stat, ks_p = stats.ks_2samp(a, b)
            _, mw_p = stats.mannwhitneyu(a, b, alternative="two-sided")
            pooled_std = np.sqrt(((a.std(ddof=1) ** 2) + (b.std(ddof=1) ** 2)) / 2.0)
            cohens_d = (b.mean() - a.mean()) / pooled_std if pooled_std > 0 else 0.0
            comp_rows.append(
                {
                    "feature": col,
                    "type": "numeric",
                    "h1_summary": f"mean={a.mean():.2f}, std={a.std(ddof=1):.2f}",
                    "h2_summary": f"mean={b.mean():.2f}, std={b.std(ddof=1):.2f}",
                    "test": "KS + Mann-Whitney",
                    "p_value": round(float(min(ks_p, mw_p)), 4),
                    "effect_size": round(float(cohens_d), 4),
                    "effect_metric": "Cohen's d",
                }
            )
        else:
            ct = pd.DataFrame({"h1": h1[col].astype(str).value_counts(), "h2": h2[col].astype(str).value_counts()}).fillna(0)
            chi2, p_val, _, _ = stats.chi2_contingency(ct.T)
            n_tot = ct.values.sum()
            min_dim = min(ct.shape) - 1
            cramers_v = np.sqrt(chi2 / (n_tot * min_dim)) if (n_tot > 0 and min_dim > 0) else 0.0
            comp_rows.append(
                {
                    "feature": col,
                    "type": "categorical",
                    "h1_summary": f"top={h1[col].mode().iloc[0]} ({(h1[col]==h1[col].mode().iloc[0]).mean()*100:.1f}%)",
                    "h2_summary": f"top={h2[col].mode().iloc[0]} ({(h2[col]==h2[col].mode().iloc[0]).mean()*100:.1f}%)",
                    "test": "Chi-square",
                    "p_value": round(float(p_val), 4),
                    "effect_size": round(float(cramers_v), 4),
                    "effect_metric": "Cramer's V",
                }
            )

    # Nearest-neighbor column match count from h2 into h1
    h1_arr = h1.values
    h2_arr = h2.values
    nn_matches = [int(((h1_arr == row).sum(axis=1)).max()) for row in h2_arr]
    nn_series = pd.Series(nn_matches)

    h1_pass_rate = float((h1["G3"] >= PASS_THRESHOLD).mean() * 100.0)
    h2_pass_rate = float((h2["G3"] >= PASS_THRESHOLD).mean() * 100.0)

    signals = {
        "comparable": True,
        "h1_rows": len(h1),
        "h2_rows": len(h2),
        "h1_internal_exact_dups": int(h1.duplicated().sum()),
        "h2_internal_exact_dups": int(h2.duplicated().sum()),
        "exact_row_overlap_h1_h2": int(pd.merge(h1.drop_duplicates(), h2.drop_duplicates(), how="inner").shape[0]),
        "h1_pass_count": int((h1["G3"] >= PASS_THRESHOLD).sum()),
        "h1_fail_count": int((h1["G3"] < PASS_THRESHOLD).sum()),
        "h1_pass_pct": round(h1_pass_rate, 2),
        "h2_pass_count": int((h2["G3"] >= PASS_THRESHOLD).sum()),
        "h2_fail_count": int((h2["G3"] < PASS_THRESHOLD).sum()),
        "h2_pass_pct": round(h2_pass_rate, 2),
        "h1_corr_G1_G3": round(float(h1["G1"].corr(h1["G3"])), 4),
        "h2_corr_G1_G3": round(float(h2["G1"].corr(h2["G3"])), 4),
        "h1_corr_G2_G3": round(float(h1["G2"].corr(h1["G3"])), 4),
        "h2_corr_G2_G3": round(float(h2["G2"].corr(h2["G3"])), 4),
        "nn_match_min": int(nn_series.min()),
        "nn_match_median": float(nn_series.median()),
        "nn_match_max": int(nn_series.max()),
        "nn_match_ge_28_of_33_count": int((nn_series >= 28).sum()),
        "nn_match_exact_33_of_33_count": int((nn_series == 33).sum()),
    }
    return pd.DataFrame(comp_rows), signals


def check_leakage_and_contamination(df: pd.DataFrame) -> dict[str, Any]:
    """Verify pipeline anti-leakage rules and quantify train/test duplicate overlap."""
    df_t = create_target_column(df, threshold=PASS_THRESHOLD)
    prep = prepare_features_and_target(df_t)
    split = split_train_test(prep.X, prep.y, test_size=0.20, random_state=42, stratify=True)

    train_full = df.loc[split.X_train.index]
    test_full = df.loc[split.X_test.index]

    exact_overlap = int(pd.merge(test_full, train_full.drop_duplicates(), how="inner").shape[0])
    feat_overlap = int(pd.merge(split.X_test, split.X_train.drop_duplicates(), how="inner").shape[0])

    return {
        "leakage_cols_in_X": [c for c in LEAKAGE_COLUMNS if c in prep.X.columns],
        "X_shape": tuple(prep.X.shape),
        "train_rows": int(len(split.X_train)),
        "test_rows": int(len(split.X_test)),
        "test_rows_with_exact_match_in_train": exact_overlap,
        "test_rows_with_exact_match_pct": round(exact_overlap / len(split.X_test) * 100.0, 2),
        "test_rows_with_feature_identical_match_in_train": feat_overlap,
        "test_rows_with_feature_identical_match_pct": round(feat_overlap / len(split.X_test) * 100.0, 2),
    }


def generate_audit_charts(df: pd.DataFrame, results: AuditResults, out_dir: Path) -> list[Path]:
    """Save clean audit visualizations to `audit_results/`."""
    out_dir.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []
    df_t = create_target_column(df, threshold=PASS_THRESHOLD)

    # 1. Target distribution + G3 histogram
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.2))
    counts = df_t[TARGET_COLUMN].value_counts().reindex([0, 1], fill_value=0)
    axes[0].bar(["Failure (G3 < 10)", "Success (G3 >= 10)"], counts.values, color=["#EA580C", "#16A34A"], width=0.5)
    for i, v in enumerate(counts.values):
        axes[0].text(i, v + 8, f"{v} ({v/len(df_t)*100:.1f}%)", ha="center", fontweight="bold")
    axes[0].set_title("Target Distribution (n=790)")
    axes[0].set_ylabel("Number of Students")
    axes[0].set_ylim(0, max(counts.values) * 1.15)

    axes[1].hist(df_t["G3"], bins=range(0, 22), color="#1D4ED8", edgecolor="#FFFFFF", align="left")
    axes[1].axvline(9.5, color="#EA580C", linestyle="--", linewidth=2, label="Pass Threshold (G3 >= 10)")
    axes[1].set_title("Final Grade (G3) Distribution")
    axes[1].set_xlabel("Final Grade (G3)")
    axes[1].set_ylabel("Count")
    axes[1].legend()
    fig.tight_layout()
    p1 = out_dir / "01_target_distribution.png"
    fig.savefig(p1, dpi=150)
    plt.close(fig)
    saved.append(p1)

    # 2. Missing values chart
    fig, ax = plt.subplots(figsize=(10, 4))
    miss_df = results.missing_summary
    ax.bar(miss_df["column"], miss_df["missing_count"], color="#1D4ED8")
    ax.set_title("Missing Values per Column (Total = 0)")
    ax.set_ylabel("Missing Count")
    plt.xticks(rotation=75, ha="right", fontsize=8)
    fig.tight_layout()
    p2 = out_dir / "02_missing_values.png"
    fig.savefig(p2, dpi=150)
    plt.close(fig)
    saved.append(p2)

    # 3. Duplicate & Train/Test Contamination chart
    d = results.duplicate_summary
    c = results.leakage_and_contamination
    fig, ax = plt.subplots(figsize=(8.5, 4.2))
    labels = [
        "Exact Duplicates\n(Extra Rows)",
        "Feature-Only Dups\n(Excl. G1-G3)",
        "Near-Dups\n(>=28/30 Features)",
        "Test Rows Matching\nTrain Features",
    ]
    vals = [
        d["exact_duplicate_extra_rows"],
        d["feature_only_duplicate_extra_rows"],
        d["near_duplicate_rows_involved"],
        c["test_rows_with_feature_identical_match_in_train"],
    ]
    bars = ax.bar(labels, vals, color=["#2563EB", "#D97706", "#DC2626", "#7C3AED"], width=0.5)
    for bar, val in zip(bars, vals):
        ax.text(bar.get_x() + bar.get_width() / 2, val + 0.5, str(val), ha="center", fontweight="bold")
    ax.set_title("Duplicate & Train/Test Overlap Summary")
    ax.set_ylabel("Row Count")
    ax.set_ylim(0, max(vals + [5]) * 1.2)
    fig.tight_layout()
    p3 = out_dir / "03_duplicate_analysis.png"
    fig.savefig(p3, dpi=150)
    plt.close(fig)
    saved.append(p3)

    # 4. Numerical distributions grid
    num_cols = df.select_dtypes(include=["number"]).columns.tolist()
    fig, axes = plt.subplots(4, 4, figsize=(14, 11))
    axes = axes.flatten()
    for idx, col in enumerate(num_cols):
        axes[idx].hist(df[col], bins=15, color="#2563EB", edgecolor="#FFFFFF")
        axes[idx].set_title(col, fontsize=10, fontweight="bold")
    for idx in range(len(num_cols), len(axes)):
        axes[idx].axis("off")
    fig.suptitle("Numerical Feature Distributions (n=790)", fontsize=13, fontweight="bold")
    fig.tight_layout()
    p4 = out_dir / "04_numerical_distributions.png"
    fig.savefig(p4, dpi=150)
    plt.close(fig)
    saved.append(p4)

    # 5. Categorical distributions grid (top 9 key categoricals)
    key_cats = ["school", "sex", "address", "famsize", "Pstatus", "Mjob", "Fjob", "higher", "internet"]
    fig, axes = plt.subplots(3, 3, figsize=(13, 9.5))
    axes = axes.flatten()
    for idx, col in enumerate(key_cats):
        vc = df[col].astype(str).value_counts()
        axes[idx].bar(vc.index, vc.values, color="#1D4ED8", width=0.55)
        axes[idx].set_title(col, fontsize=10, fontweight="bold")
        axes[idx].tick_params(axis="x", rotation=20, labelsize=8)
    fig.suptitle("Key Categorical Feature Frequencies (n=790)", fontsize=13, fontweight="bold")
    fig.tight_layout()
    p5 = out_dir / "05_categorical_distributions.png"
    fig.savefig(p5, dpi=150)
    plt.close(fig)
    saved.append(p5)

    # 6. Correlation heatmap
    fig, ax = plt.subplots(figsize=(11, 8.5))
    corr = df.select_dtypes(include=["number"]).corr()
    mask = np.triu(np.ones_like(corr, dtype=bool), k=1)
    sns.heatmap(corr, mask=mask, annot=True, fmt=".2f", cmap="RdBu_r", center=0, vmin=-1, vmax=1, annot_kws={"size": 7.5}, ax=ax)
    ax.set_title("Numerical Correlation Heatmap (n=790)")
    fig.tight_layout()
    p6 = out_dir / "06_correlation_heatmap.png"
    fig.savefig(p6, dpi=150)
    plt.close(fig)
    saved.append(p6)

    # 7. Half 1 (rows 0..394) vs Half 2 (rows 395..789) comparison
    if len(df) >= 790:
        h1 = df.iloc[:395]
        h2 = df.iloc[395:]
        fig, axes = plt.subplots(1, 3, figsize=(13, 4.2))
        axes[0].bar(["Rows 0..394", "Rows 395..789"], [(h1["G3"] >= 10).mean() * 100, (h2["G3"] >= 10).mean() * 100], color=["#1D4ED8", "#0EA5E9"], width=0.45)
        axes[0].set_title("Pass Rate: First Half vs Second Half")
        axes[0].set_ylabel("Pass Rate (%)")
        axes[0].set_ylim(0, 100)

        axes[1].hist([h1["G3"], h2["G3"]], bins=range(0, 22, 2), label=["Rows 0..394", "Rows 395..789"], color=["#1D4ED8", "#F59E0B"], alpha=0.8)
        axes[1].set_title("G3 Grade Distribution by Half")
        axes[1].set_xlabel("G3")
        axes[1].legend()

        axes[2].hist([h1["absences"], h2["absences"]], bins=15, label=["Rows 0..394", "Rows 395..789"], color=["#1D4ED8", "#F59E0B"], alpha=0.8)
        axes[2].set_title("Absences Distribution by Half")
        axes[2].set_xlabel("Absences")
        axes[2].legend()
        fig.tight_layout()
        p7 = out_dir / "07_original_vs_added_comparison.png"
        fig.savefig(p7, dpi=150)
        plt.close(fig)
        saved.append(p7)

    return saved


def run_full_audit(csv_path: str | Path, out_dir: str | Path | None = None) -> AuditResults:
    """Execute the full read-only audit and optionally export CSVs + charts."""
    df = pd.read_csv(csv_path)
    structure, violations = check_structure_and_domains(df)
    missing_df = analyze_missing_values(df)
    dup_summary = analyze_duplicates(df)
    target_summary = analyze_target(df)
    num_summary = analyze_numerical_features(df)
    cat_summary = analyze_categorical_features(df)
    h1_h2_df, synth_signals = compare_halves_and_detect_synthetic(df)
    leak_contam = check_leakage_and_contamination(df)

    findings = pd.DataFrame(
        [
            {"Area": "Dataset Structure", "Status": "PASS" if structure["expected_33_columns_present"] and not violations else "WARNING", "Detail": f"{structure['rows']} rows, {structure['columns']} cols, {len(violations)} domain violations"},
            {"Area": "Missing Values", "Status": "PASS" if missing_df["missing_count"].sum() == 0 else "WARNING", "Detail": f"{int(missing_df['missing_count'].sum())} total missing cells"},
            {"Area": "Exact Duplicates", "Status": "WARNING" if dup_summary["exact_duplicate_extra_rows"] > 0 else "PASS", "Detail": f"{dup_summary['exact_duplicate_extra_rows']} exact duplicate rows ({dup_summary['exact_duplicate_extra_pct']}%)"},
            {"Area": "Feature-Only Duplicates", "Status": "WARNING" if dup_summary["feature_only_duplicate_extra_rows"] > 0 else "PASS", "Detail": f"{dup_summary['feature_only_duplicate_extra_rows']} rows share identical 30 early features ({dup_summary['feature_only_duplicate_extra_pct']}%)"},
            {"Area": "Target Distribution", "Status": "PASS", "Detail": f"Success: {target_summary['success_count']} ({target_summary['success_pct']}%), Failure: {target_summary['failure_count']} ({target_summary['failure_pct']}%)"},
            {"Area": "Original 395-Row File", "Status": "UNKNOWN", "Detail": "Standalone 395-row CSV not present on disk; compared rows 0..394 vs 395..789 internally"},
            {"Area": "Pipeline Data Leakage", "Status": "PASS" if len(leak_contam["leakage_cols_in_X"]) == 0 else "CRITICAL", "Detail": f"G1/G2/G3 excluded from X; leakage_cols_in_X={leak_contam['leakage_cols_in_X']}"},
            {"Area": "Train/Test Overlap", "Status": "WARNING" if leak_contam["test_rows_with_feature_identical_match_in_train"] > 0 else "PASS", "Detail": f"{leak_contam['test_rows_with_feature_identical_match_in_train']} test rows ({leak_contam['test_rows_with_feature_identical_match_pct']}%) match training features"},
        ]
    )

    results = AuditResults(
        shape=df.shape,
        missing_summary=missing_df,
        duplicate_summary=dup_summary,
        target_summary=target_summary,
        numerical_summary=num_summary,
        categorical_summary=cat_summary,
        domain_violations=violations,
        h1_vs_h2_comparison=h1_h2_df,
        synthetic_signals=synth_signals,
        leakage_and_contamination=leak_contam,
        findings_table=findings,
    )

    if out_dir is not None:
        out = Path(out_dir)
        out.mkdir(parents=True, exist_ok=True)
        num_summary.to_csv(out / "audit_numerical_summary.csv", index=False)
        cat_summary.to_csv(out / "audit_categorical_summary.csv", index=False)
        h1_h2_df.to_csv(out / "audit_h1_vs_h2_comparison.csv", index=False)
        findings.to_csv(out / "audit_summary_findings.csv", index=False)
        generate_audit_charts(df, results, out)

    return results
