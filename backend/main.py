"""
FastAPI REST API for the Student Success Predictor React Frontend.

Run from `student_success_ml_app`:
    python -m uvicorn backend.main:app --reload --port 8000
"""

from __future__ import annotations

from contextlib import asynccontextmanager
import hmac
import os
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from backend.database import (
    DatabaseUnavailableError,
    InvalidPredictionIdError,
    InvalidQueryParameterError,
    PersistenceValidationError,
)
from backend.service import MLBackendState, ModelNotFoundError
from src.data_loader import DatasetValidationError
from src.predict import InputValidationError

_state: MLBackendState | None = None


def get_state() -> MLBackendState:
    """Lazy/lifespan accessor for the initialized MLBackendState."""
    global _state
    if _state is None:
        _state = MLBackendState()
    return _state


def set_state(state: MLBackendState | None) -> None:
    """Allow isolated tests to swap or reset backend state cleanly."""
    global _state
    _state = state


def _is_production_env() -> bool:
    return os.getenv("ENV", "").strip().lower() == "production"


def _is_placeholder_secret(val: str) -> bool:
    low = val.lower()
    return any(tok in low for tok in ("change-me", "dev-insecure", "dev-only", "placeholder"))


def validate_production_environment() -> None:
    """Fail closed at startup if production security configuration is missing or insecure."""
    if not _is_production_env():
        return
    secret = os.getenv("INTERNAL_SERVICE_SECRET", "").strip()
    if len(secret) < 16 or _is_placeholder_secret(secret):
        raise RuntimeError(
            "Security configuration error: INTERNAL_SERVICE_SECRET must be >= 16 chars and non-placeholder in production."
        )
    pure_inf = os.getenv("ML_PURE_INFERENCE", "").strip().lower() == "true"
    mongo_uri = (os.getenv("MONGODB_URI") or os.getenv("DATABASE_URL") or "").strip()
    if not pure_inf and not mongo_uri:
        raise RuntimeError(
            "Security configuration error: In production, set ML_PURE_INFERENCE=true or configure MONGODB_URI."
        )
    if not pure_inf and any(
        h in mongo_uri.lower() for h in ("//localhost", "@localhost", "//127.0.0.1", "@127.0.0.1", "//[::1]", "@[::1]")
    ):
        raise RuntimeError(
            "Security configuration error: Localhost MONGODB_URI is disallowed in production."
        )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_production_environment()
    get_state()
    yield
    if _state is not None:
        _state.db.close()


_IS_PROD = _is_production_env()
app = FastAPI(
    title="Student Success Predictor API",
    version="1.0.0",
    description="REST API wrapping the verified Python Scikit-learn ML pipeline.",
    lifespan=lifespan,
    docs_url=None if _IS_PROD else "/docs",
    redoc_url=None if _IS_PROD else "/redoc",
    openapi_url=None if _IS_PROD else "/openapi.json",
)

_RAW_CORS = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173,http://localhost:8080,http://127.0.0.1:8080",
)
_CORS_ORIGINS = [o.strip() for o in _RAW_CORS.split(",") if o.strip() and o.strip() != "*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def safe_unhandled_exception_handler(_request: Request, _exc: Exception):
    return JSONResponse(status_code=500, content={"detail": "Internal ML service error."})


@app.middleware("http")
async def verify_internal_service_token(request: Request, call_next):
    expected_secret = os.getenv("INTERNAL_SERVICE_SECRET", "").strip()
    is_prod = _is_production_env()
    require_secret = (
        bool(expected_secret)
        or os.getenv("ML_PURE_INFERENCE", "").strip().lower() == "true"
        or is_prod
    )
    if require_secret and request.url.path not in ("/health", "/api/health", "/ready"):
        if not expected_secret or (is_prod and (len(expected_secret) < 16 or _is_placeholder_secret(expected_secret))):
            return JSONResponse(
                status_code=503,
                content={"detail": "Internal service authentication is not configured."},
            )
        provided = (request.headers.get("x-internal-service-token") or "").strip()
        if not hmac.compare_digest(provided, expected_secret):
            return JSONResponse(
                status_code=403,
                content={"detail": "Forbidden: invalid internal service token."},
            )
    return await call_next(request)


class PredictRequest(BaseModel):
    mode: str = Field(default="early", description="'early' or 'midterm'")
    model_name: str | None = Field(default=None, description="Optional comparison model name for early mode")
    features: dict[str, Any] = Field(..., description="Student feature dictionary matching schema")


@app.get("/health")
@app.get("/api/health")
def api_health() -> dict[str, Any]:
    try:
        return get_state().get_health()
    except DatasetValidationError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/ready")
def api_ready() -> JSONResponse:
    try:
        info = get_state().get_health()
        if info.get("status") != "ok" or not info.get("midterm_artifact_loaded", False):
            return JSONResponse(status_code=503, content={"status": "not_ready"})
        return JSONResponse(status_code=200, content={"status": "ready", "dataset": info.get("dataset")})
    except Exception:
        return JSONResponse(status_code=503, content={"status": "not_ready"})


@app.get("/api/database/status")
def api_database_status(reconnect: bool = Query(default=False)) -> dict[str, Any]:
    return get_state().get_database_status(reconnect=reconnect)


@app.get("/api/dashboard")
def api_dashboard() -> dict[str, Any]:
    return get_state().get_dashboard_data()


@app.get("/api/dataset/overview")
def api_dataset_overview() -> dict[str, Any]:
    return get_state().get_dataset_overview()


@app.get("/api/dataset/preview")
def api_dataset_preview(
    outcome: str = Query(default="All", pattern="^(All|Passed|Failed)$"),
    search: str = Query(default=""),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    return get_state().get_dataset_preview(outcome=outcome, search=search, limit=limit, offset=offset)


@app.get("/api/models/metrics")
def api_models_metrics() -> dict[str, Any]:
    return get_state().get_model_comparison()


@app.get("/api/models/comparison")
def api_models_comparison() -> dict[str, Any]:
    return get_state().get_model_comparison()


@app.get("/api/models/{model_name}/evaluation")
def api_model_evaluation(
    model_name: str,
    threshold: float | None = Query(default=None, gt=0.0, lt=1.0),
) -> dict[str, Any]:
    try:
        return get_state().get_model_evaluation(model_name, threshold=threshold)
    except ModelNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/features")
def api_features(mode: str = Query(default="early")) -> dict[str, Any]:
    try:
        return get_state().get_feature_schema_payload(mode=mode)
    except InputValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/predict")
def api_predict(payload: PredictRequest) -> dict[str, Any]:
    try:
        return get_state().predict(
            features=payload.features,
            mode=payload.mode,
            model_name=payload.model_name,
        )
    except (InputValidationError, PersistenceValidationError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ModelNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/predictions/stats")
def api_prediction_stats() -> dict[str, Any]:
    return get_state().get_prediction_stats()


@app.get("/api/predictions/history")
def api_prediction_history(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    sort_by: str = Query(default="created_at"),
    sort_order: str = Query(default="desc"),
    search: str = Query(default="", max_length=100),
    model_name: str | None = Query(default=None),
    mode: str | None = Query(default=None),
    predicted_class: int | None = Query(default=None, ge=0, le=1),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
) -> dict[str, Any]:
    try:
        return get_state().get_prediction_history(
            limit=limit,
            offset=offset,
            sort_by=sort_by,
            sort_order=sort_order,
            search=search,
            model_name=model_name,
            mode=mode,
            predicted_class=predicted_class,
            date_from=date_from,
            date_to=date_to,
        )
    except InvalidQueryParameterError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except DatabaseUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/predictions/history/{prediction_id}")
def api_prediction_detail(prediction_id: str) -> dict[str, Any]:
    try:
        record = get_state().get_prediction_detail(prediction_id)
    except InvalidPredictionIdError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except DatabaseUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    if record is None:
        raise HTTPException(status_code=404, detail=f"Prediction '{prediction_id}' was not found.")
    return record


@app.delete("/api/predictions/history/{prediction_id}")
def api_prediction_delete(prediction_id: str) -> dict[str, Any]:
    try:
        deleted = get_state().delete_prediction_record(prediction_id)
    except InvalidPredictionIdError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except DatabaseUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    if not deleted:
        raise HTTPException(status_code=404, detail=f"Prediction '{prediction_id}' was not found.")
    return {"deleted": True, "prediction_id": prediction_id}


@app.get("/api/feature-importance/{model_name}")
def api_feature_importance(model_name: str) -> dict[str, Any]:
    try:
        return get_state().get_feature_importance(model_name)
    except ModelNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/concepts")
def api_concepts() -> dict[str, Any]:
    return {"concepts": get_state().get_concepts()}
