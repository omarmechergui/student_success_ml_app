"""
Preprocessing and Train/Test splitting utilities with strict anti-leakage guarantees.

Beginner Note:
Data leakage happens when information from outside the training set
sneaks into the model during training. To prevent this:
1. We remove G1, G2, and G3 from the input features (early prediction rule).
2. We split into Train and Test BEFORE fitting any scaler or encoder.
3. We wrap encoding and scaling inside a Scikit-learn Pipeline + ColumnTransformer,
   which learns parameters ONLY from X_train.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from src.data_loader import (
    LEAKAGE_COLUMNS,
    TARGET_COLUMN,
    DatasetValidationError,
    create_target_column,
)


@dataclass
class PreparedFeatures:
    """Holds separated features X, target y, and detected feature types."""

    X: pd.DataFrame
    y: pd.Series
    numerical_columns: list[str]
    categorical_columns: list[str]
    excluded_columns: list[str]


@dataclass
class SplitData:
    """Holds train/test splits and summary statistics."""

    X_train: pd.DataFrame
    X_test: pd.DataFrame
    y_train: pd.Series
    y_test: pd.Series
    test_size: float
    random_state: int
    stratified: bool


def prepare_features_and_target(df: pd.DataFrame) -> PreparedFeatures:
    """
    Create target `result` if absent, remove leakage columns (G1, G2, G3),
    separate X and y, and automatically detect numerical vs categorical features.
    """
    data = df.copy()
    if TARGET_COLUMN not in data.columns:
        data = create_target_column(data)

    excluded = [col for col in LEAKAGE_COLUMNS if col in data.columns]
    cols_to_drop = excluded + [TARGET_COLUMN]

    X = data.drop(columns=cols_to_drop)
    y = data[TARGET_COLUMN].astype(int)

    if X.shape[1] == 0:
        raise DatasetValidationError(
            "No input feature columns remain after removing G1, G2, G3, and target 'result'."
        )

    # Extra safety check: guarantee zero leakage columns in X
    leaked = [col for col in LEAKAGE_COLUMNS if col in X.columns]
    if leaked:
        raise RuntimeError(f"Leakage guard triggered! Found {leaked} inside X.")

    # Detect numeric vs categorical reliably across Pandas 2.x (object) and Pandas 3.x (str)
    numerical_columns = X.select_dtypes(include=["number"]).columns.tolist()
    categorical_columns = [col for col in X.columns if col not in numerical_columns]

    return PreparedFeatures(
        X=X,
        y=y,
        numerical_columns=numerical_columns,
        categorical_columns=categorical_columns,
        excluded_columns=excluded,
    )


def prepare_features_for_mode(df: pd.DataFrame, mode: str = "early") -> PreparedFeatures:
    """
    Prepare features X and target y for a specific prediction mode:
    - mode == "early": excludes G1, G2, G3 (30 early features).
    - mode == "midterm": includes G1, excludes G2, G3 (31 features).
    """
    if mode == "early":
        return prepare_features_and_target(df)

    if mode != "midterm":
        raise ValueError(f"Unsupported prediction mode: '{mode}'. Use 'early' or 'midterm'.")

    data = df.copy()
    if TARGET_COLUMN not in data.columns:
        data = create_target_column(data)

    midterm_excluded = ["G2", "G3"]
    excluded = [col for col in midterm_excluded if col in data.columns]
    cols_to_drop = excluded + [TARGET_COLUMN]

    X = data.drop(columns=cols_to_drop)
    y = data[TARGET_COLUMN].astype(int)

    if "G1" not in X.columns:
        raise DatasetValidationError("Mid-Term mode requires 'G1' (First Period Grade) in the dataset.")

    leaked = [col for col in midterm_excluded if col in X.columns]
    if leaked:
        raise RuntimeError(f"Mid-Term leakage guard triggered! Found {leaked} inside X.")

    numerical_columns = X.select_dtypes(include=["number"]).columns.tolist()
    categorical_columns = [col for col in X.columns if col not in numerical_columns]

    return PreparedFeatures(
        X=X,
        y=y,
        numerical_columns=numerical_columns,
        categorical_columns=categorical_columns,
        excluded_columns=excluded,
    )


def split_train_test(
    X: pd.DataFrame,
    y: pd.Series,
    test_size: float = 0.20,
    random_state: int = 42,
    stratify: bool = True,
) -> SplitData:
    """
    Split features and target into training and testing sets.

    Training data teaches the model; testing data evaluates it on unseen examples.
    """
    if not (0.05 <= test_size <= 0.50):
        raise ValueError("test_size must be between 0.05 (5%) and 0.50 (50%).")

    if len(X) < 10:
        raise DatasetValidationError(
            "Dataset is too small (fewer than 10 rows) to create a reliable train/test split."
        )

    stratify_target = y if stratify else None
    if stratify:
        class_counts = y.value_counts()
        if (class_counts < 2).any():
            raise DatasetValidationError(
                "Stratified splitting requires at least 2 samples in both Success and Failure classes."
            )

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=test_size,
        random_state=int(random_state),
        stratify=stratify_target,
    )

    return SplitData(
        X_train=X_train,
        X_test=X_test,
        y_train=y_train,
        y_test=y_test,
        test_size=test_size,
        random_state=int(random_state),
        stratified=stratify,
    )


def build_preprocessor(
    numerical_columns: list[str],
    categorical_columns: list[str],
    scale_numeric: bool = True,
) -> ColumnTransformer:
    """
    Build an UNFITTED ColumnTransformer for safe, leak-free preprocessing.

    - Numerical columns:
        * SimpleImputer(strategy="median") handles any missing values safely.
        * StandardScaler() is included ONLY when `scale_numeric=True`
          (needed for Logistic Regression & KNN, not needed for Tree models).
    - Categorical columns:
        * SimpleImputer(strategy="most_frequent") handles missing categories.
        * OneHotEncoder(handle_unknown="ignore") converts categories into 0/1 columns
          and safely handles unseen categories at prediction time.
    """
    transformers = []

    if numerical_columns:
        num_steps: list[tuple[str, Any]] = [("imputer", SimpleImputer(strategy="median"))]
        if scale_numeric:
            num_steps.append(("scaler", StandardScaler()))
        transformers.append(("num", Pipeline(steps=num_steps), numerical_columns))

    if categorical_columns:
        cat_pipeline = Pipeline(
            steps=[
                ("imputer", SimpleImputer(strategy="most_frequent")),
                ("encoder", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
            ]
        )
        transformers.append(("cat", cat_pipeline, categorical_columns))

    return ColumnTransformer(transformers=transformers, remainder="drop")


def get_split_summary(split: SplitData) -> dict[str, Any]:
    """Return sample counts and class distributions for training and testing splits."""
    train_total = int(len(split.y_train))
    test_total = int(len(split.y_test))

    train_pass = int((split.y_train == 1).sum())
    train_fail = int((split.y_train == 0).sum())
    test_pass = int((split.y_test == 1).sum())
    test_fail = int((split.y_test == 0).sum())

    return {
        "train_total": train_total,
        "test_total": test_total,
        "train_pass": train_pass,
        "train_fail": train_fail,
        "train_pass_pct": (train_pass / train_total * 100.0) if train_total else 0.0,
        "train_fail_pct": (train_fail / train_total * 100.0) if train_total else 0.0,
        "test_pass": test_pass,
        "test_fail": test_fail,
        "test_pass_pct": (test_pass / test_total * 100.0) if test_total else 0.0,
        "test_fail_pct": (test_fail / test_total * 100.0) if test_total else 0.0,
    }
