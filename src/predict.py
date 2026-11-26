"""
Schema extraction, input validation, and safe single-student prediction utilities.

Beginner Note:
When predicting for a brand-new student, the input DataFrame MUST have the exact
same column names and types as `X_train`. The trained Pipeline automatically
applies the exact same One-Hot Encoding and Scaling learned during training.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from sklearn.pipeline import Pipeline

from src.data_loader import get_column_label, get_column_meaning, get_column_tunisian_hint


class InputValidationError(Exception):
    """Raised when user-supplied student inputs are missing or invalid."""


@dataclass(frozen=True)
class FeatureSchemaItem:
    """Describes one input feature for dynamic form rendering and validation."""

    name: str
    label: str
    meaning: str
    tunisian_hint: str
    kind: str  # "numeric", "binary", or "categorical"
    dtype_str: str
    min_val: float | None = None
    max_val: float | None = None
    default_val: Any = None
    is_integer: bool = True
    options: list[Any] | None = None


PRODUCTION_FAILURE_THRESHOLD = 0.30


@dataclass(frozen=True)
class PredictionOutput:
    """Clean prediction result with probabilities for both classes."""

    predicted_class: int  # 1 = Success, 0 = Failure
    predicted_label: str
    prob_failure: float
    prob_success: float
    threshold_used: float = 0.50


def build_feature_schema(X: pd.DataFrame) -> list[FeatureSchemaItem]:
    """
    Inspect `X` dynamically to build UI input metadata for every feature column.
    Supports numeric, binary ('yes'/'no', 'F'/'M', etc.), and multi-category columns.
    """
    schema: list[FeatureSchemaItem] = []

    for col in X.columns:
        series = X[col]
        label = get_column_label(col)
        meaning = get_column_meaning(col)
        hint = get_column_tunisian_hint(col)

        if pd.api.types.is_numeric_dtype(series):
            clean = pd.to_numeric(series, errors="coerce").dropna()
            is_int = pd.api.types.is_integer_dtype(series)
            if col == "G1":
                min_val, max_val = 0.0, 20.0
            else:
                min_val = float(clean.min()) if not clean.empty else 0.0
                max_val = float(clean.max()) if not clean.empty else 100.0
            median_val = float(clean.median()) if not clean.empty else 0.0
            default_val: Any = int(round(median_val)) if is_int else round(median_val, 2)

            schema.append(
                FeatureSchemaItem(
                    name=col,
                    label=label,
                    meaning=meaning,
                    tunisian_hint=hint,
                    kind="numeric",
                    dtype_str=str(series.dtype),
                    min_val=min_val,
                    max_val=max_val,
                    default_val=default_val,
                    is_integer=is_int,
                )
            )
        else:
            unique_vals = sorted(series.dropna().astype(str).unique().tolist())
            mode_series = series.dropna().astype(str).mode()
            default_cat = str(mode_series.iloc[0]) if not mode_series.empty else (
                unique_vals[0] if unique_vals else ""
            )
            kind = "binary" if len(unique_vals) == 2 else "categorical"

            schema.append(
                FeatureSchemaItem(
                    name=col,
                    label=label,
                    meaning=meaning,
                    tunisian_hint=hint,
                    kind=kind,
                    dtype_str=str(series.dtype),
                    default_val=default_cat,
                    options=unique_vals,
                )
            )

    return schema


def validate_and_align_input(
    user_input: dict[str, Any],
    schema: list[FeatureSchemaItem],
) -> pd.DataFrame:
    """
    Validate user inputs against the expected feature schema and return a 1-row DataFrame
    with exact column names and order expected by the trained pipeline.
    """
    if not isinstance(user_input, dict):
        raise InputValidationError("Input must be a dictionary of feature values.")

    aligned_row: dict[str, Any] = {}
    errors: list[str] = []

    for item in schema:
        if item.name == "G1" and (
            item.name not in user_input
            or user_input[item.name] is None
            or (isinstance(user_input[item.name], str) and user_input[item.name].strip() == "")
        ):
            errors.append("'First Period Grade' (G1) is required and must be between 0 and 20.")
            continue

        raw_val = user_input.get(item.name, item.default_val)

        if item.kind == "numeric":
            if raw_val is None or (isinstance(raw_val, str) and raw_val.strip() == ""):
                errors.append(f"'{item.label}' ({item.name}) cannot be empty.")
                continue
            try:
                num_val = float(raw_val)
            except (TypeError, ValueError):
                errors.append(f"'{item.label}' ({item.name}) must be a valid number.")
                continue

            if np.isnan(num_val) or np.isinf(num_val):
                errors.append(f"'{item.label}' ({item.name}) must be a finite number.")
                continue

            if item.min_val is not None and num_val < item.min_val:
                errors.append(
                    f"'{item.label}' ({item.name}) must be at least {item.min_val:g}."
                )
                continue
            if item.max_val is not None and num_val > item.max_val:
                # Allow slightly larger absences if realistic, otherwise bound safely
                max_allowed = item.max_val if item.name != "absences" else max(item.max_val, 365.0)
                if num_val > max_allowed:
                    errors.append(
                        f"'{item.label}' ({item.name}) must be at most {max_allowed:g}."
                    )
                    continue

            aligned_row[item.name] = int(round(num_val)) if item.is_integer else float(num_val)
        else:
            if raw_val is None or str(raw_val).strip() == "":
                # Fall back safely to default or pass string; OneHotEncoder(handle_unknown="ignore") handles unknowns
                aligned_row[item.name] = item.default_val if item.default_val else "unknown"
            else:
                aligned_row[item.name] = str(raw_val).strip()

    if errors:
        raise InputValidationError(" ".join(errors))

    return pd.DataFrame([aligned_row], columns=[item.name for item in schema])


def predict_student(
    pipeline: Pipeline,
    input_df: pd.DataFrame,
    failure_threshold: float = 0.50,
) -> PredictionOutput:
    """
    Run prediction on a validated 1-row DataFrame using a fitted Scikit-learn Pipeline.

    Extracts class 0 (Failure) and class 1 (Success) probabilities dynamically via
    `pipeline.classes_` and classifies as Failure (0) when `prob_failure >= failure_threshold`.
    """
    if not (0.0 < failure_threshold < 1.0):
        raise InputValidationError(
            f"failure_threshold must be strictly between 0.0 and 1.0, got {failure_threshold}."
        )

    try:
        if hasattr(pipeline, "predict_proba"):
            probs = pipeline.predict_proba(input_df)[0]
            classes = list(pipeline.classes_)
            if 0 not in classes or 1 not in classes:
                raise ValueError(f"Expected classes [0, 1] in pipeline.classes_, got {classes}.")
            fail_idx = classes.index(0)
            pass_idx = classes.index(1)
            prob_failure = float(probs[fail_idx])
            prob_success = float(probs[pass_idx])
            pred_class = 0 if prob_failure >= failure_threshold else 1
        else:
            pred_class = int(pipeline.predict(input_df)[0])
            prob_success = 1.0 if pred_class == 1 else 0.0
            prob_failure = 1.0 - prob_success
    except Exception as exc:
        raise InputValidationError(
            f"Prediction failed due to invalid or incompatible input: {exc}"
        ) from exc

    label = "Success (Likely to Pass)" if pred_class == 1 else "Failure (Needs Early Support)"
    return PredictionOutput(
        predicted_class=pred_class,
        predicted_label=label,
        prob_failure=prob_failure,
        prob_success=prob_success,
        threshold_used=float(failure_threshold),
    )


def explain_student_inputs(
    user_input: dict[str, Any],
    predicted_class: int,
    mode: str = "early",
) -> list[str]:
    """
    Generate 2-3 plain-English, non-judgmental explanations based on the student's
    entered values so beginners can understand what influenced the estimate.
    """
    reasons: list[str] = []

    failures = int(user_input.get("failures", 0) or 0)
    studytime = int(user_input.get("studytime", 2) or 2)
    absences = int(user_input.get("absences", 0) or 0)
    higher = str(user_input.get("higher", "yes")).lower()
    internet = str(user_input.get("internet", "yes")).lower()
    schoolsup = str(user_input.get("schoolsup", "no")).lower()
    g1_val = user_input.get("G1") if mode == "midterm" else None

    if predicted_class == 1:
        if g1_val is not None and float(g1_val) >= 12:
            reasons.append(f"Strong first-period grade (G1 = {int(round(float(g1_val)))} / 20).")
        elif g1_val is not None and float(g1_val) >= 10:
            reasons.append(f"Passing first-period grade (G1 = {int(round(float(g1_val)))} / 20).")
        if failures == 0:
            reasons.append("No previous failed classes.")
        if studytime >= 3:
            reasons.append("Strong weekly study habits (5+ hours per week).")
        elif studytime == 2 and len(reasons) < 3:
            reasons.append("Regular weekly study habits (2–5 hours per week).")
        if absences <= 4 and len(reasons) < 3:
            reasons.append("Relatively low school absences.")
        if higher == "yes" and len(reasons) < 3:
            reasons.append("Plans to continue to higher education.")
        if internet == "yes" and len(reasons) < 3:
            reasons.append("Has internet access at home for study resources.")
    else:
        if g1_val is not None and float(g1_val) < 10:
            reasons.append(f"First-period grade is below passing (G1 = {int(round(float(g1_val)))} / 20).")
        elif g1_val is not None and float(g1_val) <= 11:
            reasons.append(f"Borderline first-period grade (G1 = {int(round(float(g1_val)))} / 20) combined with other risk factors.")
        if failures > 0:
            reasons.append(f"Has {failures} previous failed class(es), which strongly increases risk.")
        if absences >= 10:
            reasons.append(f"Higher number of school absences ({absences} days).")
        elif absences >= 5:
            reasons.append(f"Moderate number of school absences ({absences} days).")
        if studytime == 1 and len(reasons) < 3:
            reasons.append("Low weekly study time (less than 2 hours per week).")
        if higher == "no" and len(reasons) < 3:
            reasons.append("Currently not planning to pursue higher education.")
        if schoolsup == "yes" and len(reasons) < 3:
            reasons.append("Currently receiving extra school support.")

    if len(reasons) < 2:
        reasons.append("Combined pattern across attendance, study habits, and student background.")

    return reasons[:3]
