"""
Backend FastAPI integration tests verifying every REST endpoint,
schema consistency, error handling, and exact prediction parity
with the existing Python ML pipeline.
"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient
import numpy as np

from backend.main import app as fastapi_app
import app as streamlit_app
from src.predict import PRODUCTION_FAILURE_THRESHOLD, predict_student, validate_and_align_input

APP_ROOT = Path(__file__).resolve().parent.parent
ORIG_CSV = APP_ROOT / "student_data_original.csv"
client = TestClient(fastapi_app)


def test_health_and_dashboard_endpoints() -> None:
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    h = r_health.json()
    assert h["status"] == "ok"
    assert h["dataset"] == "student_data_original.csv"
    assert h["rows"] == 395
    assert h["columns"] == 33
    assert h["midterm_artifact_loaded"] is True

    r_dash = client.get("/api/dashboard")
    assert r_dash.status_code == 200
    d = r_dash.json()
    assert d["kpis"]["total_students"] == 395
    assert d["kpis"]["successful_students"] == 265
    assert d["kpis"]["at_risk_students"] == 130
    assert len(d["model_comparison_overview"]) == 4


def test_dataset_overview_and_preview_endpoints() -> None:
    r_ov = client.get("/api/dataset/overview")
    assert r_ov.status_code == 200
    ov = r_ov.json()
    assert ov["rows"] == 395
    assert ov["columns"] == 33
    assert set(ov["excluded_leakage_columns"]) == {"G1", "G2", "G3"}

    r_prev = client.get("/api/dataset/preview?outcome=Failed&limit=10&offset=0")
    assert r_prev.status_code == 200
    prev = r_prev.json()
    assert prev["total_matching"] == 130
    assert len(prev["rows"]) == 10
    assert all(row["Outcome"] == "Failed" for row in prev["rows"])
    assert "G1" not in prev["columns"]
    assert "G3" not in prev["columns"]


def test_models_comparison_evaluation_and_feature_importance() -> None:
    r_comp = client.get("/api/models/comparison")
    assert r_comp.status_code == 200
    comp = r_comp.json()
    assert len(comp["models"]) == 4

    r_metrics = client.get("/api/models/metrics")
    assert r_metrics.status_code == 200

    for model_name in ["Logistic Regression", "Decision Tree", "Random Forest", "K-Nearest Neighbors (KNN)"]:
        r_eval = client.get(f"/api/models/{model_name}/evaluation")
        assert r_eval.status_code == 200
        ev = r_eval.json()
        assert "confusion_matrix" in ev
        assert len(ev["roc_curve"]) >= 2

        r_fi = client.get(f"/api/feature-importance/{model_name}")
        assert r_fi.status_code == 200
        fi = r_fi.json()
        assert len(fi["features"]) > 0
        if model_name == "K-Nearest Neighbors (KNN)":
            assert fi["supported_native"] is False
        else:
            assert fi["supported_native"] is True

    r_404 = client.get("/api/models/NonExistentModel/evaluation")
    assert r_404.status_code == 404


def test_predict_parity_early_and_midterm_and_validation() -> None:
    # 1. Early mode parity against Python pipeline
    r_feat_early = client.get("/api/features?mode=early")
    assert r_feat_early.status_code == 200
    early_schema = r_feat_early.json()
    assert early_schema["feature_count"] == 30

    defaults_early = {f["name"]: f["default_val"] for f in early_schema["features"]}
    defaults_early["failures"] = 2
    defaults_early["absences"] = 15

    r_pred = client.post("/api/predict", json={"mode": "early", "features": defaults_early})
    assert r_pred.status_code == 200
    api_out = r_pred.json()

    py_pipe, py_schema = streamlit_app.get_ready_predictor(str(ORIG_CSV))
    py_out = predict_student(
        py_pipe,
        validate_and_align_input(defaults_early, py_schema),
        failure_threshold=PRODUCTION_FAILURE_THRESHOLD,
    )
    assert api_out["predicted_class"] == py_out.predicted_class
    assert np.isclose(api_out["prob_failure"], py_out.prob_failure, atol=1e-4)
    assert np.isclose(api_out["prob_success"], py_out.prob_success, atol=1e-4)

    # 2. Mid-Term mode parity against saved joblib pipeline
    r_feat_mid = client.get("/api/features?mode=midterm")
    assert r_feat_mid.status_code == 200
    mid_schema = r_feat_mid.json()
    assert mid_schema["feature_count"] == 31

    defaults_mid = {f["name"]: f["default_val"] for f in mid_schema["features"]}
    defaults_mid["G1"] = 16
    defaults_mid["failures"] = 0
    defaults_mid["absences"] = 2

    r_mid_pred = client.post("/api/predict", json={"mode": "midterm", "features": defaults_mid})
    assert r_mid_pred.status_code == 200
    api_mid = r_mid_pred.json()

    mid_pipe, mid_py_schema, mid_th = streamlit_app.get_midterm_predictor(str(ORIG_CSV))
    py_mid = predict_student(
        mid_pipe,
        validate_and_align_input(defaults_mid, mid_py_schema),
        failure_threshold=mid_th,
    )
    assert api_mid["predicted_class"] == py_mid.predicted_class
    assert np.isclose(api_mid["prob_failure"], py_mid.prob_failure, atol=1e-4)

    # 3. Validation error handling for out-of-range / missing G1
    r_bad_g1 = client.post("/api/predict", json={"mode": "midterm", "features": {**defaults_mid, "G1": 25}})
    assert r_bad_g1.status_code == 422

    no_g1 = {k: v for k, v in defaults_mid.items() if k != "G1"}
    r_miss_g1 = client.post("/api/predict", json={"mode": "midterm", "features": no_g1})
    assert r_miss_g1.status_code == 422


def test_concepts_endpoint() -> None:
    r = client.get("/api/concepts")
    assert r.status_code == 200
    assert len(r.json()["concepts"]) == 20
