"""
Clean, light-theme Matplotlib and Seaborn chart builders for Student Success Predictor.
Every chart includes a clear title and descriptive axis labels.
"""

from __future__ import annotations

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns

from src.data_loader import TARGET_COLUMN, get_column_label

# Consistent professional light-mode palette
BLUE_PRIMARY = "#1D4ED8"
BLUE_LIGHT = "#60A5FA"
GREEN_PASS = "#16A34A"
ORANGE_FAIL = "#EA580C"
SLATE_TEXT = "#0F172A"
GRID_COLOR = "#E2E8F0"


def _apply_clean_style(ax: plt.Axes) -> None:
    """Apply minimal, readable light-theme styling to an axis."""
    ax.set_facecolor("#FFFFFF")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#CBD5E1")
    ax.spines["bottom"].set_color("#CBD5E1")
    ax.tick_params(colors=SLATE_TEXT)
    ax.grid(axis="y", linestyle="--", alpha=0.5, color=GRID_COLOR)
    ax.set_axisbelow(True)


def plot_success_failure_distribution(df: pd.DataFrame) -> plt.Figure:
    """Chart 1: Success vs Failure counts and percentages."""
    counts = df[TARGET_COLUMN].value_counts().reindex([0, 1], fill_value=0)
    labels = ["Failure (G3 < 10)", "Success (G3 >= 10)"]
    colors = [ORANGE_FAIL, GREEN_PASS]
    total = counts.sum()

    fig, ax = plt.subplots(figsize=(6.5, 4))
    fig.patch.set_facecolor("#FFFFFF")
    bars = ax.bar(labels, counts.values, color=colors, width=0.55, edgecolor="none")

    for bar, val in zip(bars, counts.values):
        pct = (val / total * 100.0) if total else 0.0
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            bar.get_height() + max(total * 0.02, 1),
            f"{val} ({pct:.1f}%)",
            ha="center",
            va="bottom",
            fontsize=10,
            fontweight="bold",
            color=SLATE_TEXT,
        )

    ax.set_title("Student Outcome Distribution: Success vs Failure", fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("Outcome Category")
    ax.set_ylabel("Number of Students")
    ax.set_ylim(0, max(counts.values) * 1.18 if max(counts.values) > 0 else 10)
    _apply_clean_style(ax)
    fig.tight_layout()
    return fig


def plot_studytime_vs_success(df: pd.DataFrame) -> plt.Figure:
    """Chart 2: Weekly Study Time vs Success Rate (%)."""
    study_labels = {
        1: "1 (<2h)",
        2: "2 (2-5h)",
        3: "3 (5-10h)",
        4: "4 (>10h)",
    }
    grouped = df.groupby("studytime")[TARGET_COLUMN].agg(["mean", "count"]).reset_index()
    grouped["success_rate"] = grouped["mean"] * 100.0
    grouped["label"] = grouped["studytime"].map(lambda x: study_labels.get(x, str(x)))

    fig, ax = plt.subplots(figsize=(6.5, 4))
    fig.patch.set_facecolor("#FFFFFF")
    bars = ax.bar(grouped["label"], grouped["success_rate"], color=BLUE_PRIMARY, width=0.55)

    for bar, row in zip(bars, grouped.itertuples()):
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            bar.get_height() + 2,
            f"{row.success_rate:.1f}%\n(n={row.count})",
            ha="center",
            va="bottom",
            fontsize=9,
            color=SLATE_TEXT,
        )

    ax.set_title("Weekly Study Time vs Success Rate (%)", fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("Weekly Study Time Level")
    ax.set_ylabel("Success Rate (%)")
    ax.set_ylim(0, 112)
    _apply_clean_style(ax)
    fig.tight_layout()
    return fig


def plot_failures_vs_success(df: pd.DataFrame) -> plt.Figure:
    """Chart 3: Previous Class Failures vs Success Rate (%)."""
    grouped = df.groupby("failures")[TARGET_COLUMN].agg(["mean", "count"]).reset_index()
    grouped["success_rate"] = grouped["mean"] * 100.0

    fig, ax = plt.subplots(figsize=(6.5, 4))
    fig.patch.set_facecolor("#FFFFFF")
    bars = ax.bar(grouped["failures"].astype(str), grouped["success_rate"], color=ORANGE_FAIL, width=0.55)

    for bar, row in zip(bars, grouped.itertuples()):
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            bar.get_height() + 2,
            f"{row.success_rate:.1f}%\n(n={row.count})",
            ha="center",
            va="bottom",
            fontsize=9,
            color=SLATE_TEXT,
        )

    ax.set_title("Previous Failures vs Success Rate (%)", fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("Number of Previous Class Failures")
    ax.set_ylabel("Success Rate (%)")
    ax.set_ylim(0, 112)
    _apply_clean_style(ax)
    fig.tight_layout()
    return fig


def plot_absences_vs_result(df: pd.DataFrame) -> plt.Figure:
    """Chart 4: School Absences distribution by Success vs Failure."""
    plot_df = df.copy()
    plot_df["Outcome"] = plot_df[TARGET_COLUMN].map({0: "Failure (G3 < 10)", 1: "Success (G3 >= 10)"})

    fig, ax = plt.subplots(figsize=(6.5, 4))
    fig.patch.set_facecolor("#FFFFFF")
    sns.boxplot(
        data=plot_df,
        x="Outcome",
        y="absences",
        hue="Outcome",
        palette={"Failure (G3 < 10)": ORANGE_FAIL, "Success (G3 >= 10)": GREEN_PASS},
        legend=False,
        width=0.45,
        ax=ax,
    )
    ax.set_title("School Absences vs Final Result", fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("Student Outcome")
    ax.set_ylabel("Number of Absences")
    _apply_clean_style(ax)
    fig.tight_layout()
    return fig


def plot_age_vs_result(df: pd.DataFrame) -> plt.Figure:
    """Chart 5: Student Age vs Success vs Failure counts."""
    plot_df = df.copy()
    plot_df["Outcome"] = plot_df[TARGET_COLUMN].map({0: "Failure", 1: "Success"})

    fig, ax = plt.subplots(figsize=(6.5, 4))
    fig.patch.set_facecolor("#FFFFFF")
    sns.countplot(
        data=plot_df,
        x="age",
        hue="Outcome",
        palette={"Failure": ORANGE_FAIL, "Success": GREEN_PASS},
        ax=ax,
    )
    ax.set_title("Student Age vs Success / Failure Count", fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("Student Age (Years)")
    ax.set_ylabel("Number of Students")
    ax.legend(title="Outcome", frameon=True, facecolor="#FFFFFF")
    _apply_clean_style(ax)
    fig.tight_layout()
    return fig


def plot_correlation_heatmap(df: pd.DataFrame, include_grades: bool = False) -> plt.Figure:
    """Chart 6: Correlation heatmap for numerical variables."""
    num_df = df.select_dtypes(include=["number"]).copy()
    if not include_grades:
        num_df = num_df.drop(columns=[c for c in ["G1", "G2", "G3"] if c in num_df.columns])

    corr = num_df.corr(numeric_only=True)
    fig, ax = plt.subplots(figsize=(10, 7.5))
    fig.patch.set_facecolor("#FFFFFF")
    mask = np.triu(np.ones_like(corr, dtype=bool), k=1)
    sns.heatmap(
        corr,
        mask=mask,
        annot=True,
        fmt=".2f",
        cmap="RdBu_r",
        center=0,
        vmin=-1,
        vmax=1,
        linewidths=0.5,
        annot_kws={"size": 8},
        ax=ax,
    )
    title_suffix = "(Early Features + Target)" if not include_grades else "(All Numeric Including G1, G2, G3)"
    ax.set_title(f"Numerical Feature Correlation Heatmap {title_suffix}", fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("Features")
    ax.set_ylabel("Features")
    fig.tight_layout()
    return fig


def plot_custom_feature_vs_result(df: pd.DataFrame, feature: str) -> plt.Figure:
    """Interactive chart allowing the user to explore any feature against Success/Failure."""
    plot_df = df.copy()
    plot_df["Outcome"] = plot_df[TARGET_COLUMN].map({0: "Failure", 1: "Success"})
    friendly = get_column_label(feature)

    fig, ax = plt.subplots(figsize=(7, 4.2))
    fig.patch.set_facecolor("#FFFFFF")

    if pd.api.types.is_numeric_dtype(plot_df[feature]) and plot_df[feature].nunique() > 8:
        sns.boxplot(
            data=plot_df,
            x="Outcome",
            y=feature,
            hue="Outcome",
            palette={"Failure": ORANGE_FAIL, "Success": GREEN_PASS},
            legend=False,
            width=0.45,
            ax=ax,
        )
        ax.set_title(f"{friendly} ({feature}) by Outcome", fontsize=12, fontweight="bold", pad=12)
        ax.set_xlabel("Student Outcome")
        ax.set_ylabel(friendly)
    else:
        grouped = (
            plot_df.groupby(feature, dropna=False)[TARGET_COLUMN]
            .agg(["mean", "count"])
            .reset_index()
        )
        grouped["success_rate"] = grouped["mean"] * 100.0
        x_vals = grouped[feature].astype(str)
        bars = ax.bar(x_vals, grouped["success_rate"], color=BLUE_PRIMARY, width=0.55)
        for bar, row in zip(bars, grouped.itertuples()):
            ax.text(
                bar.get_x() + bar.get_width() / 2,
                bar.get_height() + 2,
                f"{row.success_rate:.1f}%\n(n={row.count})",
                ha="center",
                va="bottom",
                fontsize=9,
                color=SLATE_TEXT,
            )
        ax.set_title(f"{friendly} ({feature}) vs Success Rate (%)", fontsize=12, fontweight="bold", pad=12)
        ax.set_xlabel(friendly)
        ax.set_ylabel("Success Rate (%)")
        ax.set_ylim(0, 114)

    _apply_clean_style(ax)
    fig.tight_layout()
    return fig


def plot_confusion_matrix_figure(cm: np.ndarray, model_name: str) -> plt.Figure:
    """Plot a clearly labeled 2x2 Confusion Matrix with TN, FP, FN, TP annotations."""
    fig, ax = plt.subplots(figsize=(5.2, 4.2))
    fig.patch.set_facecolor("#FFFFFF")

    cell_tags = np.array(
        [
            ["True Negative (TN)\nActual Fail -> Pred Fail", "False Positive (FP)\nActual Fail -> Pred Pass"],
            ["False Negative (FN)\nActual Pass -> Pred Fail", "True Positive (TP)\nActual Pass -> Pred Pass"],
        ]
    )

    annot_labels = np.empty_like(cm, dtype=object)
    for i in range(2):
        for j in range(2):
            annot_labels[i, j] = f"{cm[i, j]}\n\n{cell_tags[i, j]}"

    sns.heatmap(
        cm,
        annot=annot_labels,
        fmt="",
        cmap="Blues",
        cbar=False,
        linewidths=1.5,
        linecolor="#CBD5E1",
        annot_kws={"size": 9, "weight": "bold"},
        xticklabels=["Predicted: Failure (0)", "Predicted: Success (1)"],
        yticklabels=["Actual: Failure (0)", "Actual: Success (1)"],
        ax=ax,
    )
    ax.set_title(f"Confusion Matrix — {model_name}", fontsize=11.5, fontweight="bold", pad=10)
    ax.set_xlabel("Model Prediction")
    ax.set_ylabel("Actual Outcome")
    fig.tight_layout()
    return fig


def plot_model_comparison_chart(comparison_df: pd.DataFrame) -> plt.Figure:
    """Grouped bar chart comparing Accuracy, F1-score, and Failure Recall across models."""
    metrics = ["Accuracy", "F1-score", "Failure Recall (Class 0)"]
    melted = comparison_df.melt(id_vars="Model", value_vars=metrics, var_name="Metric", value_name="Score")

    fig, ax = plt.subplots(figsize=(8.2, 4.3))
    fig.patch.set_facecolor("#FFFFFF")
    sns.barplot(
        data=melted,
        x="Model",
        y="Score",
        hue="Metric",
        palette=[BLUE_PRIMARY, GREEN_PASS, ORANGE_FAIL],
        ax=ax,
    )
    ax.set_title("Model Performance Comparison on Unseen Test Data", fontsize=12, fontweight="bold", pad=12)
    ax.set_xlabel("Model")
    ax.set_ylabel("Score (0.0 to 1.0)")
    ax.set_ylim(0, 1.08)
    ax.legend(title="Metric", loc="upper right", frameon=True, facecolor="#FFFFFF")
    plt.setp(ax.get_xticklabels(), rotation=10, ha="right")
    _apply_clean_style(ax)
    fig.tight_layout()
    return fig


def plot_prediction_probabilities(prob_failure: float, prob_success: float) -> plt.Figure:
    """Horizontal bar chart displaying Failure vs Success probability."""
    fig, ax = plt.subplots(figsize=(6.2, 2.5))
    fig.patch.set_facecolor("#FFFFFF")

    labels = ["Failure (G3 < 10)", "Success (G3 >= 10)"]
    values = [prob_failure * 100.0, prob_success * 100.0]
    colors = [ORANGE_FAIL, GREEN_PASS]

    bars = ax.barh(labels, values, color=colors, height=0.5)
    for bar, val in zip(bars, values):
        ax.text(
            min(val + 2, 92),
            bar.get_y() + bar.get_height() / 2,
            f"{val:.1f}%",
            va="center",
            ha="left",
            fontsize=10,
            fontweight="bold",
            color=SLATE_TEXT,
        )

    ax.set_xlim(0, 108)
    ax.set_title("Predicted Outcome Probabilities", fontsize=11.5, fontweight="bold", pad=10)
    ax.set_xlabel("Probability (%)")
    ax.set_ylabel("")
    _apply_clean_style(ax)
    ax.grid(axis="x", linestyle="--", alpha=0.5, color=GRID_COLOR)
    ax.grid(axis="y", visible=False)
    fig.tight_layout()
    return fig
