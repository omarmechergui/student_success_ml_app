"""
Model evaluation metrics, confusion matrix analysis, and comparison utilities.

Beginner Note:
Accuracy alone can mislead us if one class (Success) is more common than the
other (Failure). Here we compute Precision, Recall, F1-score, ROC-AUC, and
Failure Class Recall so we know how well the model catches at-risk students.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)

from src.train import TrainedModelResult


@dataclass
class EvaluationResult:
    """Stores all evaluation metrics and confusion matrix components for one model."""

    model_name: str
    accuracy: float
    precision: float
    recall: float
    f1_score: float
    failure_recall: float
    failure_precision: float
    roc_auc: float | None
    confusion_matrix: np.ndarray
    tn: int
    fp: int
    fn: int
    tp: int
    classification_report_df: pd.DataFrame
    training_seconds: float


METRIC_COLUMN_MAP = {
    "F1-score": "F1-score",
    "Failure Recall (Class 0)": "Failure Recall (Class 0)",
    "Accuracy": "Accuracy",
    "Precision": "Precision",
    "Recall": "Recall",
    "ROC-AUC": "ROC-AUC",
}


def evaluate_model(
    trained_model: TrainedModelResult,
    X_test: pd.DataFrame,
    y_test: pd.Series,
) -> EvaluationResult:
    """Evaluate a trained pipeline on the unseen test set."""
    pipeline = trained_model.pipeline
    y_pred = pipeline.predict(X_test)

    accuracy = float(accuracy_score(y_test, y_pred))
    precision = float(precision_score(y_test, y_pred, pos_label=1, zero_division=0))
    recall = float(recall_score(y_test, y_pred, pos_label=1, zero_division=0))
    f1 = float(f1_score(y_test, y_pred, pos_label=1, zero_division=0))

    # Recall for Failure class (0): how many actual struggling students were caught?
    failure_recall = float(recall_score(y_test, y_pred, pos_label=0, zero_division=0))
    failure_precision = float(precision_score(y_test, y_pred, pos_label=0, zero_division=0))

    roc_auc: float | None = None
    if hasattr(pipeline, "predict_proba") and len(np.unique(y_test)) == 2:
        y_proba = pipeline.predict_proba(X_test)[:, 1]
        roc_auc = float(roc_auc_score(y_test, y_proba))

    # Fixed label order [0, 1] -> rows: actual [Fail, Pass], cols: predicted [Fail, Pass]
    cm = confusion_matrix(y_test, y_pred, labels=[0, 1])
    tn, fp, fn, tp = int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1])

    report_dict = classification_report(
        y_test,
        y_pred,
        labels=[0, 1],
        target_names=["Failure (0)", "Success (1)"],
        output_dict=True,
        zero_division=0,
    )
    report_df = pd.DataFrame(report_dict).T
    if "support" in report_df.columns:
        report_df["support"] = report_df["support"].round(0).astype(int)

    return EvaluationResult(
        model_name=trained_model.name,
        accuracy=accuracy,
        precision=precision,
        recall=recall,
        f1_score=f1,
        failure_recall=failure_recall,
        failure_precision=failure_precision,
        roc_auc=roc_auc,
        confusion_matrix=cm,
        tn=tn,
        fp=fp,
        fn=fn,
        tp=tp,
        classification_report_df=report_df,
        training_seconds=trained_model.training_seconds,
    )


def evaluate_all_models(
    trained_models: dict[str, TrainedModelResult],
    X_test: pd.DataFrame,
    y_test: pd.Series,
) -> dict[str, EvaluationResult]:
    """Evaluate every trained model on the test set and return results keyed by model name."""
    return {
        name: evaluate_model(model_res, X_test, y_test)
        for name, model_res in trained_models.items()
    }


def build_comparison_table(eval_results: dict[str, EvaluationResult]) -> pd.DataFrame:
    """Create a clean comparison table across all evaluated models."""
    rows: list[dict[str, Any]] = []
    for res in eval_results.values():
        rows.append(
            {
                "Model": res.model_name,
                "Accuracy": res.accuracy,
                "Precision": res.precision,
                "Recall": res.recall,
                "F1-score": res.f1_score,
                "Failure Recall (Class 0)": res.failure_recall,
                "ROC-AUC": res.roc_auc if res.roc_auc is not None else np.nan,
                "Train Time (s)": res.training_seconds,
            }
        )
    df = pd.DataFrame(rows)
    return df.sort_values(by="F1-score", ascending=False).reset_index(drop=True)


def select_best_model(
    eval_results: dict[str, EvaluationResult],
    metric: str = "F1-score",
) -> tuple[str, float]:
    """
    Pick the highest-scoring model based on the chosen metric.
    Defaults to F1-score.
    """
    if not eval_results:
        raise ValueError("No evaluation results available to select the best model.")

    attr_map = {
        "F1-score": "f1_score",
        "Failure Recall (Class 0)": "failure_recall",
        "Accuracy": "accuracy",
        "Precision": "precision",
        "Recall": "recall",
        "ROC-AUC": "roc_auc",
    }
    attr = attr_map.get(metric, "f1_score")

    best_name = ""
    best_score = -1.0
    for name, res in eval_results.items():
        val = getattr(res, attr)
        score = float(val) if val is not None else -1.0
        if score > best_score:
            best_score = score
            best_name = name

    return best_name, best_score
