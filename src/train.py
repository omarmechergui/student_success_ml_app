"""
Model training utilities using Scikit-learn Pipelines.

Beginner Note:
Each model is wrapped in a Pipeline that combines:
    1. A ColumnTransformer (imputation + encoding + optional scaling)
    2. The Machine Learning classifier itself

Because we call `pipeline.fit(X_train, y_train)`, all preprocessing parameters
(medians, means, standard deviations, one-hot categories) are learned ONLY from
the training split.
"""

from __future__ import annotations

from dataclasses import dataclass
import time
from typing import Any

import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.tree import DecisionTreeClassifier

from src.preprocessing import build_preprocessor


@dataclass(frozen=True)
class ModelSpec:
    """Metadata and configuration for each beginner-friendly ML model."""

    name: str
    scale_numeric: bool
    short_description: str
    tunisian_description: str
    why_scaling: str


MODEL_CATALOG: dict[str, ModelSpec] = {
    "Logistic Regression": ModelSpec(
        name="Logistic Regression",
        scale_numeric=True,
        short_description=(
            "Estimates the probability that a student belongs to Pass (1) or Fail (0) "
            "by combining weighted features."
        ),
        tunisian_description=(
            "يحسب احتمال نجاح ولا رسوب التلميذ انطلاقاً من وزن كل خاصية."
        ),
        why_scaling="Uses StandardScaler so features like age and absences are on the same scale.",
    ),
    "Decision Tree": ModelSpec(
        name="Decision Tree",
        scale_numeric=False,
        short_description=(
            "Makes predictions using a sequence of easy-to-follow if/else questions "
            "(for example: 'Were previous failures > 0?')."
        ),
        tunisian_description=(
            "يخدم كي الشجرة متاع أسئلة: يطرح سؤال ورا سؤال (مثلاً: هل عندو رسوب قبل؟) باش ياخذ قرار."
        ),
        why_scaling="Does NOT need scaling because trees split features by thresholds, not distances.",
    ),
    "Random Forest": ModelSpec(
        name="Random Forest",
        scale_numeric=False,
        short_description=(
            "Builds a team of many Decision Trees and combines their votes for a more stable prediction."
        ),
        tunisian_description=(
            "يجمع برشا أشجار قرار مع بعضهم وياخذ رأي الأغلبية باش النتيجة تكون أدق وأكثر استقرار."
        ),
        why_scaling="Does NOT need scaling because it is made of Decision Trees.",
    ),
    "K-Nearest Neighbors (KNN)": ModelSpec(
        name="K-Nearest Neighbors (KNN)",
        scale_numeric=True,
        short_description=(
            "Finds the K most similar students in the training data and predicts based on their outcomes."
        ),
        tunisian_description=(
            "يشوف شكون أقرب تلاميذ يشبهو للتلميذ الجديد في البيانات، ويتوقع النتيجة حسب نتائجهم."
        ),
        why_scaling="NEEDS StandardScaler because it measures distance between students.",
    ),
}


@dataclass
class TrainedModelResult:
    """Container holding a fitted pipeline and training details."""

    name: str
    pipeline: Pipeline
    scale_numeric: bool
    training_seconds: float
    n_features_after_encoding: int


def _create_estimator(model_name: str, random_state: int) -> Any:
    """Instantiate the Scikit-learn classifier with reproducible settings."""
    if model_name == "Logistic Regression":
        return LogisticRegression(max_iter=1000, random_state=int(random_state))
    if model_name == "Decision Tree":
        return DecisionTreeClassifier(max_depth=5, random_state=int(random_state))
    if model_name == "Random Forest":
        return RandomForestClassifier(
            n_estimators=200,
            max_depth=8,
            random_state=int(random_state),
        )
    if model_name == "K-Nearest Neighbors (KNN)":
        return KNeighborsClassifier(n_neighbors=7)

    raise ValueError(f"Unknown model requested: '{model_name}'")


def train_single_model(
    model_name: str,
    X_train: pd.DataFrame,
    y_train: pd.Series,
    numerical_columns: list[str],
    categorical_columns: list[str],
    random_state: int = 42,
) -> TrainedModelResult:
    """Build a fresh leak-free Pipeline for one model and fit it on X_train, y_train."""
    if model_name not in MODEL_CATALOG:
        raise ValueError(f"Model '{model_name}' is not supported.")

    spec = MODEL_CATALOG[model_name]
    preprocessor = build_preprocessor(
        numerical_columns=numerical_columns,
        categorical_columns=categorical_columns,
        scale_numeric=spec.scale_numeric,
    )
    estimator = _create_estimator(model_name, random_state=random_state)

    pipeline = Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            ("classifier", estimator),
        ]
    )

    start_time = time.perf_counter()
    pipeline.fit(X_train, y_train)
    elapsed = time.perf_counter() - start_time

    # Count transformed features produced by the fitted ColumnTransformer
    fitted_preprocessor = pipeline.named_steps["preprocessor"]
    try:
        n_transformed = len(fitted_preprocessor.get_feature_names_out())
    except Exception:
        n_transformed = X_train.shape[1]

    return TrainedModelResult(
        name=model_name,
        pipeline=pipeline,
        scale_numeric=spec.scale_numeric,
        training_seconds=elapsed,
        n_features_after_encoding=n_transformed,
    )


def train_selected_models(
    selected_models: list[str],
    X_train: pd.DataFrame,
    y_train: pd.Series,
    numerical_columns: list[str],
    categorical_columns: list[str],
    random_state: int = 42,
) -> dict[str, TrainedModelResult]:
    """Train all user-selected models on the training split and return them keyed by name."""
    if not selected_models:
        raise ValueError("Please select at least one model to train.")

    results: dict[str, TrainedModelResult] = {}
    for model_name in selected_models:
        results[model_name] = train_single_model(
            model_name=model_name,
            X_train=X_train,
            y_train=y_train,
            numerical_columns=numerical_columns,
            categorical_columns=categorical_columns,
            random_state=random_state,
        )
    return results
