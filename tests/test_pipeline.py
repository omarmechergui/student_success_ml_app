"""
Automated pytest suite verifying dataset loading, target generation,
anti-leakage guarantees, train/test splitting, model training, evaluation,
single-student prediction, and error handling edge cases.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from src.data_loader import (
    LEAKAGE_COLUMNS,
    DatasetValidationError,
    create_target_column,
    get_dataset_summary,
    load_student_dataset,
)
from src.evaluate import build_comparison_table, evaluate_all_models, select_best_model
from src.predict import (
    InputValidationError,
    build_feature_schema,
    predict_student,
    validate_and_align_input,
)
from src.preprocessing import prepare_features_and_target, split_train_test
from src.train import MODEL_CATALOG, train_selected_models

APP_ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = APP_ROOT / "student_data_original.csv"


def test_load_and_target_generation() -> None:
    raw_df = load_student_dataset(CSV_PATH)
    assert raw_df.shape[0] > 0
    assert raw_df.shape[1] == 33

    df_target = create_target_column(raw_df)
    assert "result" in df_target.columns
    assert set(df_target["result"].unique()).issubset({0, 1})

    # Verify G3 >= 10 rule explicitly
    assert (df_target.loc[df_target["G3"] >= 10, "result"] == 1).all()
    assert (df_target.loc[df_target["G3"] < 10, "result"] == 0).all()

    expected_total = len(raw_df)
    expected_success = int((raw_df["G3"] >= 10).sum())
    expected_failure = expected_total - expected_success

    summary = get_dataset_summary(df_target)
    assert summary["total_students"] == expected_total
    assert summary["success_count"] == expected_success
    assert summary["failure_count"] == expected_failure


def test_no_data_leakage_in_features() -> None:
    raw_df = load_student_dataset(CSV_PATH)
    df_target = create_target_column(raw_df)
    prep = prepare_features_and_target(df_target)

    for col in LEAKAGE_COLUMNS + ["result"]:
        assert col not in prep.X.columns

    # Original columns minus G1, G2, G3 = 30 early features
    expected_feature_cols = raw_df.shape[1] - len(LEAKAGE_COLUMNS)
    assert prep.X.shape == (len(raw_df), expected_feature_cols)
    assert len(prep.numerical_columns) + len(prep.categorical_columns) == expected_feature_cols
    assert len(prep.categorical_columns) > 0  # ensures Pandas 3 str dtypes are detected!


def test_train_test_split_train_evaluate_and_predict() -> None:
    raw_df = load_student_dataset(CSV_PATH)
    prep = prepare_features_and_target(create_target_column(raw_df))

    test_size = 0.20
    split = split_train_test(prep.X, prep.y, test_size=test_size, random_state=42, stratify=True)
    expected_test = int(round(len(prep.X) * test_size))
    expected_train = len(prep.X) - expected_test
    assert len(split.X_train) == expected_train
    assert len(split.X_test) == expected_test
    assert len(split.X_train) + len(split.X_test) == len(prep.X)

    all_models = list(MODEL_CATALOG.keys())
    trained = train_selected_models(
        selected_models=all_models,
        X_train=split.X_train,
        y_train=split.y_train,
        numerical_columns=prep.numerical_columns,
        categorical_columns=prep.categorical_columns,
        random_state=42,
    )
    assert set(trained.keys()) == set(all_models)

    # Confirm scaling is used only for Logistic Regression & KNN
    assert trained["Logistic Regression"].scale_numeric is True
    assert trained["K-Nearest Neighbors (KNN)"].scale_numeric is True
    assert trained["Decision Tree"].scale_numeric is False
    assert trained["Random Forest"].scale_numeric is False

    evals = evaluate_all_models(trained, split.X_test, split.y_test)
    comp_df = build_comparison_table(evals)
    assert len(comp_df) == 4
    for col in ["Accuracy", "Precision", "Recall", "F1-score", "Failure Recall (Class 0)", "ROC-AUC"]:
        assert col in comp_df.columns
        assert comp_df[col].between(0.0, 1.0).all()

    best_name, best_score = select_best_model(evals, metric="F1-score")
    assert best_name in all_models
    assert 0.0 <= best_score <= 1.0

    # Test single student prediction with schema defaults and unknown category
    schema = build_feature_schema(prep.X)
    sample_input = {item.name: item.default_val for item in schema}
    sample_input["Mjob"] = "unseen_job_category"  # verify handle_unknown="ignore"

    aligned = validate_and_align_input(sample_input, schema)
    assert list(aligned.columns) == list(prep.X.columns)

    for model_name, res in trained.items():
        pred = predict_student(res.pipeline, aligned)
        assert pred.predicted_class in (0, 1)
        assert np.isclose(pred.prob_failure + pred.prob_success, 1.0, atol=1e-6)


def test_error_handling_edge_cases(tmp_path: Path) -> None:
    # 1. Missing CSV
    with pytest.raises(DatasetValidationError, match="not found"):
        load_student_dataset(tmp_path / "does_not_exist.csv")

    # 2. Empty CSV
    empty_csv = tmp_path / "empty.csv"
    empty_csv.write_text("", encoding="utf-8")
    with pytest.raises(DatasetValidationError, match="empty"):
        load_student_dataset(empty_csv)

    # 3. Missing G3 column
    no_g3_csv = tmp_path / "no_g3.csv"
    pd.DataFrame({"age": [16, 17], "studytime": [2, 3]}).to_csv(no_g3_csv, index=False)
    with pytest.raises(DatasetValidationError, match="G3"):
        load_student_dataset(no_g3_csv)

    # 4. Invalid prediction input
    raw_df = load_student_dataset(CSV_PATH)
    prep = prepare_features_and_target(create_target_column(raw_df))
    schema = build_feature_schema(prep.X)
    bad_input = {item.name: item.default_val for item in schema}
    bad_input["age"] = "not_a_number"
    with pytest.raises(InputValidationError, match="valid number"):
        validate_and_align_input(bad_input, schema)


class _MockProbPipeline:
    """Controlled mock pipeline for testing classes_ lookup and 0.30 threshold boundaries."""

    def __init__(self, classes: list[int], probs: list[float], raw_pred: int = 1) -> None:
        self.classes_ = np.array(classes)
        self._probs = np.array([probs], dtype=float)
        self._raw_pred = raw_pred

    def predict_proba(self, _df: pd.DataFrame) -> np.ndarray:
        return self._probs

    def predict(self, _df: pd.DataFrame) -> np.ndarray:
        return np.array([self._raw_pred])


def test_threshold_boundaries_and_reordered_classes() -> None:
    from src.predict import PRODUCTION_FAILURE_THRESHOLD

    dummy_df = pd.DataFrame([{"age": 16}])

    # Standard classes_ = [0, 1]
    res_below = predict_student(
        _MockProbPipeline([0, 1], [0.299, 0.701]),
        dummy_df,
        failure_threshold=PRODUCTION_FAILURE_THRESHOLD,
    )
    assert res_below.predicted_class == 1
    assert np.isclose(res_below.prob_failure, 0.299)
    assert np.isclose(res_below.prob_success, 0.701)

    res_exact = predict_student(
        _MockProbPipeline([0, 1], [0.300, 0.700]),
        dummy_df,
        failure_threshold=PRODUCTION_FAILURE_THRESHOLD,
    )
    assert res_exact.predicted_class == 0
    assert np.isclose(res_exact.prob_failure, 0.300)

    res_above = predict_student(
        _MockProbPipeline([0, 1], [0.301, 0.699]),
        dummy_df,
        failure_threshold=PRODUCTION_FAILURE_THRESHOLD,
    )
    assert res_above.predicted_class == 0

    # Reordered classes_ = [1, 0] (index 0 is Success=0.65, index 1 is Failure=0.35)
    # Even if raw predict() would say 1, threshold 0.30 must classify as Failure (0).
    res_reordered = predict_student(
        _MockProbPipeline([1, 0], [0.650, 0.350], raw_pred=1),
        dummy_df,
        failure_threshold=PRODUCTION_FAILURE_THRESHOLD,
    )
    assert res_reordered.predicted_class == 0
    assert np.isclose(res_reordered.prob_failure, 0.350)
    assert np.isclose(res_reordered.prob_success, 0.650)

    # Invalid threshold rejected
    with pytest.raises(InputValidationError, match="failure_threshold"):
        predict_student(_MockProbPipeline([0, 1], [0.5, 0.5]), dummy_df, failure_threshold=0.0)


def test_production_predictor_is_random_forest_on_395_rows() -> None:
    from sklearn.ensemble import RandomForestClassifier
    import app

    pipeline, schema = app.get_ready_predictor(str(CSV_PATH))
    clf = pipeline.named_steps["classifier"]
    assert isinstance(clf, RandomForestClassifier)
    assert clf.n_estimators == 200
    assert clf.max_depth == 8
    assert clf.random_state == 42
    assert clf.class_weight is None
    assert len(schema) == 30
    assert all(item.name not in LEAKAGE_COLUMNS for item in schema)
