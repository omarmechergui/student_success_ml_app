"""
Phase 8 Comprehensive Test Suite:
- Data Integrity (Early 30 features vs Mid-Term 31 features, G2/G3 never leaked)
- Artifact Integrity (models/midterm_pipeline.joblib + metadata JSON + parity)
- Prediction & Threshold Integrity for both modes
- UI Regression covering both Early & Mid-Term modes on Page 4
"""

from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest
from sklearn.ensemble import RandomForestClassifier
from streamlit.testing.v1 import AppTest

import app
from src.data_loader import create_target_column, load_student_dataset
from src.phase8_experiments import extract_failure_probs
from src.predict import (
    PRODUCTION_FAILURE_THRESHOLD,
    InputValidationError,
    build_feature_schema,
    explain_student_inputs,
    predict_student,
    validate_and_align_input,
)
from src.preprocessing import prepare_features_for_mode

APP_ROOT = Path(__file__).resolve().parent.parent
ORIG_CSV = APP_ROOT / "student_data_original.csv"
APP_FILE = str(APP_ROOT / "app.py")


def test_mode_feature_isolation_and_leakage_guards() -> None:
    df = create_target_column(load_student_dataset(ORIG_CSV))
    early = prepare_features_for_mode(df, mode="early")
    midterm = prepare_features_for_mode(df, mode="midterm")

    assert early.X.shape == (395, 30)
    assert midterm.X.shape == (395, 31)

    for col in ("G1", "G2", "G3", "result"):
        assert col not in early.X.columns

    for col in ("G2", "G3", "result"):
        assert col not in midterm.X.columns
    assert "G1" in midterm.X.columns


def test_early_production_model_remains_protected() -> None:
    early_pipe, early_schema = app.get_ready_predictor(str(ORIG_CSV))
    clf = early_pipe.named_steps["classifier"]
    assert isinstance(clf, RandomForestClassifier)
    assert clf.n_estimators == 200
    assert clf.max_depth == 8
    assert clf.random_state == 42
    assert PRODUCTION_FAILURE_THRESHOLD == 0.30
    assert len(early_schema) == 30


def test_midterm_artifact_load_schema_and_prediction_parity() -> None:
    model_path = APP_ROOT / "models" / "midterm_pipeline.joblib"
    meta_path = APP_ROOT / "models" / "midterm_metadata.json"
    assert model_path.exists()
    assert meta_path.exists()

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    assert meta["mode"] == "midterm"
    assert "G1" in meta["feature_columns"]
    assert "G2" not in meta["feature_columns"]
    assert "G3" not in meta["feature_columns"]
    assert meta["parity_verified"] is True

    mid_pipe, mid_schema, mid_th = app.get_midterm_predictor(str(ORIG_CSV))
    assert len(mid_schema) == 31
    assert [s.name for s in mid_schema] == meta["feature_columns"]
    assert np.isclose(mid_th, float(meta["failure_threshold"]))

    # Verify reloaded artifact matches disk joblib identically
    reloaded = joblib.load(model_path)
    df = create_target_column(load_student_dataset(ORIG_CSV))
    prep = prepare_features_for_mode(df, mode="midterm")
    assert np.allclose(extract_failure_probs(mid_pipe, prep.X), extract_failure_probs(reloaded, prep.X))

    # Test strong vs struggling G1 student predictions
    base = {item.name: item.default_val for item in mid_schema}
    strong = {**base, "G1": 16, "failures": 0, "absences": 2}
    weak = {**base, "G1": 5, "failures": 2, "absences": 14}

    res_strong = predict_student(mid_pipe, validate_and_align_input(strong, mid_schema), failure_threshold=mid_th)
    res_weak = predict_student(mid_pipe, validate_and_align_input(weak, mid_schema), failure_threshold=mid_th)
    assert res_strong.predicted_class == 1
    assert res_weak.predicted_class == 0
    assert res_weak.prob_failure > res_strong.prob_failure

    reasons = explain_student_inputs(weak, res_weak.predicted_class, mode="midterm")
    assert any("G1" in r for r in reasons)

    # Unknown category & invalid numeric handling
    unknown_cat = {**base, "Mjob": "astronaut"}
    res_unk = predict_student(mid_pipe, validate_and_align_input(unknown_cat, mid_schema), failure_threshold=mid_th)
    assert res_unk.predicted_class in (0, 1)

    with pytest.raises(InputValidationError):
        validate_and_align_input({**base, "G1": 25}, mid_schema)


def test_midterm_g1_full_range_boundaries_and_missing() -> None:
    mid_pipe, mid_schema, mid_th = app.get_midterm_predictor(str(ORIG_CSV))
    g1_item = [s for s in mid_schema if s.name == "G1"][0]
    assert g1_item.min_val == 0.0
    assert g1_item.max_val == 20.0

    base = {item.name: item.default_val for item in mid_schema}

    # Valid boundary & interior G1 values: 0, 3, 10, 19, 20
    for valid_g1 in (0, 3, 10, 19, 20):
        aligned = validate_and_align_input({**base, "G1": valid_g1}, mid_schema)
        out = predict_student(mid_pipe, aligned, failure_threshold=mid_th)
        assert out.predicted_class in (0, 1)
        assert np.isclose(out.prob_failure + out.prob_success, 1.0)

    # Out-of-range G1 values: -1 and 21 must be rejected
    for invalid_g1 in (-1, 21):
        with pytest.raises(InputValidationError, match="G1"):
            validate_and_align_input({**base, "G1": invalid_g1}, mid_schema)

    # Missing, None, and empty string G1 must be rejected explicitly (not silently defaulted)
    no_g1 = {k: v for k, v in base.items() if k != "G1"}
    for bad_input in (no_g1, {**base, "G1": None}, {**base, "G1": ""}):
        with pytest.raises(InputValidationError, match="G1"):
            validate_and_align_input(bad_input, mid_schema)


def test_streamlit_dual_mode_ui() -> None:
    at = AppTest.from_file(APP_FILE, default_timeout=30)
    at.run()
    assert not at.exception

    at.sidebar.radio[0].set_value("Predict a Student").run()
    assert not at.exception

    # Switch to Mid-Term Mode
    at.main.radio[0].set_value("Mid-Term Prediction (After 1st Period Grade G1)").run()
    assert not at.exception
    assert any("Mid-Term Mode:" in info.value for info in at.info)

    # Submit Mid-Term form with empty G1 -> explicit validation error
    g1_box = [t for t in at.main.text_input if "First Period Grade" in t.label][0]
    g1_box.set_value("")
    predict_btns = [b for b in at.main.button if "Predict Student Outcome" in b.label]
    predict_btns[0].click().run()
    assert not at.exception
    assert any("First Period Grade" in err.value for err in at.error)

    # Submit Mid-Term form with valid G1 = 15
    g1_box = [t for t in at.main.text_input if "First Period Grade" in t.label][0]
    g1_box.set_value("15")
    predict_btns = [b for b in at.main.button if "Predict Student Outcome" in b.label]
    assert len(predict_btns) == 1
    predict_btns[0].click().run()
    assert not at.exception
    assert any("Estimated probability of passing:" in md.value for md in at.markdown)
