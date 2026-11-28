"""Tests verifying ML Service decoupled mode (`ML_PURE_INFERENCE=true` & `INTERNAL_SERVICE_SECRET`)."""

from __future__ import annotations

import os
from fastapi.testclient import TestClient

from backend.database import MongoDatabaseManager
from backend.main import app, get_state, set_state, validate_production_environment
from backend.service import MLBackendState
from tests.test_mongodb_integration import _FakeMongoClient, _sample_early_features
import pytest


def test_ml_service_internal_token_and_pure_inference_mode(monkeypatch) -> None:
    fake_client = _FakeMongoClient()
    mgr = MongoDatabaseManager(
        uri="mongodb://127.0.0.1:27017",
        database_name="test_ml_service",
        load_env=False,
        client_factory=lambda *a, **kw: fake_client,
    )
    orig_state = get_state()
    decoupled_state = MLBackendState(db_manager=mgr, pure_inference_only=True)
    set_state(decoupled_state)
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", "ml-internal-secret")

    try:
        client = TestClient(app)

        # /health, /api/health, and /ready remain accessible for liveness/readiness checks
        assert client.get("/health").status_code == 200
        assert client.get("/api/health").status_code == 200
        assert client.get("/ready").status_code == 200

        # Dataset CSV and model artifacts must NOT be exposed publicly or internally
        assert client.get("/student_data_original.csv").status_code == 403
        assert client.get("/models/midterm_pipeline.joblib").status_code == 403
        headers = {"x-internal-service-token": "ml-internal-secret"}
        assert client.get("/student_data_original.csv", headers=headers).status_code == 404
        assert client.get("/models/midterm_pipeline.joblib", headers=headers).status_code == 404

        # Direct calls without internal secret rejected with 403
        assert client.get("/api/features?mode=early").status_code == 403
        assert (
            client.post("/api/predict", json={"mode": "early", "features": _sample_early_features()}).status_code
            == 403
        )

        # Authorized internal calls work & do NOT write to prediction_history
        r_pred = client.post(
            "/api/predict",
            headers=headers,
            json={"mode": "early", "features": _sample_early_features()},
        )
        assert r_pred.status_code == 200
        body = r_pred.json()
        assert body["persisted"] is False
        assert body["persistence_status"] == "delegated_to_gateway"
        assert body["predicted_class"] in (0, 1)
        assert fake_client["test_ml_service"]["prediction_history"].count_documents({}) == 0

        # Dashboard works cleanly with prediction_history=None in pure inference mode
        r_dash = client.get("/api/dashboard", headers=headers)
        assert r_dash.status_code == 200
        assert r_dash.json()["kpis"]["total_students"] == 395
        assert r_dash.json()["prediction_history"] is None

        # Fail-closed check: ML_PURE_INFERENCE=true without INTERNAL_SERVICE_SECRET must reject inference
        monkeypatch.setenv("ML_PURE_INFERENCE", "true")
        monkeypatch.delenv("INTERNAL_SERVICE_SECRET", raising=False)
        assert (
            client.post("/api/predict", json={"mode": "early", "features": _sample_early_features()}).status_code
            == 503
        )
    finally:
        set_state(orig_state)


def test_ml_service_production_startup_validation(monkeypatch) -> None:
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("ML_PURE_INFERENCE", "true")
    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", "change-me-dev-only-internal-secret")
    with pytest.raises(RuntimeError, match="INTERNAL_SERVICE_SECRET"):
        validate_production_environment()

    monkeypatch.setenv("INTERNAL_SERVICE_SECRET", "StrongProductionSecretValue123!")
    monkeypatch.setenv("ML_PURE_INFERENCE", "false")
    monkeypatch.delenv("MONGODB_URI", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(RuntimeError, match="MONGODB_URI"):
        validate_production_environment()

    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost:27017")
    with pytest.raises(RuntimeError, match="Localhost MONGODB_URI"):
        validate_production_environment()

    monkeypatch.setenv("ML_PURE_INFERENCE", "true")
    validate_production_environment()
