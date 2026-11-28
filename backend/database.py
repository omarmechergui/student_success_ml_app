"""
Centralized MongoDB configuration, connection management, schema validation,
NoSQL-injection guards, canonical serialization, and CRUD/statistics helpers.

Security & reliability guarantees:
- Credentials come strictly from environment variables (`MONGODB_URI`, `MONGODB_DATABASE`).
- Never logs or returns connection strings, credentials, or raw BSON documents.
- Predictions never fail or change results if MongoDB is unconfigured or offline.
- Only validated scalar feature dictionaries are persisted.
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import logging
import os
from pathlib import Path
import re
from typing import Any, Callable
import uuid

from bson import ObjectId
from dotenv import load_dotenv
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.errors import PyMongoError

logger = logging.getLogger("student_success_api.database")

APP_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATABASE_NAME = "student_success_predictor"
PREDICTION_HISTORY_COLLECTION = "prediction_history"
DATASET_METADATA_COLLECTION = "dataset_metadata"
STUDENT_DATASET_COLLECTION = "student_dataset_records"

PREDICTION_ID_PATTERN = re.compile(r"^pred_[0-9a-f]{32}$")
SAFE_DB_NAME_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

ALLOWED_SORT_FIELDS = {
    "created_at",
    "prob_failure",
    "prob_success",
    "predicted_class",
    "model_name",
    "mode",
}
ALLOWED_SORT_ORDERS = {"asc": ASCENDING, "desc": DESCENDING}


class DatabaseUnavailableError(Exception):
    """Raised when a DB-dependent operation (history CRUD) is requested while offline."""


class InvalidPredictionIdError(Exception):
    """Raised when a prediction_id / ObjectId fails format validation."""


class InvalidQueryParameterError(Exception):
    """Raised when pagination, sorting, or filter parameters fail validation."""


class PersistenceValidationError(Exception):
    """Raised when a record violates persistence security or schema rules."""


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _format_utc_iso(dt: datetime | str | None) -> str:
    if isinstance(dt, datetime):
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    if isinstance(dt, str):
        return dt
    return _format_utc_iso(_utc_now())


def _parse_iso_datetime(raw: str, end_of_day: bool = False) -> datetime:
    """Parse YYYY-MM-DD or full ISO-8601 date strings safely into UTC datetime."""
    val = raw.strip()
    if not val:
        raise InvalidQueryParameterError("Date filter cannot be empty.")
    try:
        if len(val) == 10 and re.match(r"^\d{4}-\d{2}-\d{2}$", val):
            dt = datetime.strptime(val, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            if end_of_day:
                dt = dt.replace(hour=23, minute=59, second=59, microsecond=999999)
            return dt
        normalized = val.replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError as exc:
        raise InvalidQueryParameterError(f"Invalid date format '{raw}'. Use YYYY-MM-DD or ISO-8601.") from exc


def sanitize_scalar_value(value: Any) -> Any:
    """Convert numpy/Python scalars to safe primitive types; reject nested dicts/operators."""
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    # Support numpy scalar types without importing numpy globally if unnecessary
    item_fn = getattr(value, "item", None)
    if callable(item_fn):
        primitive = item_fn()
        if primitive is None or isinstance(primitive, (bool, int, float, str)):
            return primitive
    raise PersistenceValidationError("Only flat scalar feature values may be persisted.")


def validate_and_sanitize_features(features: Any) -> dict[str, Any]:
    """Validate student feature dictionary and guard against NoSQL operator/path keys."""
    if not isinstance(features, dict) or not features:
        raise PersistenceValidationError("Features must be a non-empty dictionary.")

    cleaned: dict[str, Any] = {}
    for raw_key, raw_val in features.items():
        if not isinstance(raw_key, str) or not raw_key:
            raise PersistenceValidationError("Feature keys must be non-empty strings.")
        if raw_key.startswith("$") or "." in raw_key or "\x00" in raw_key:
            raise PersistenceValidationError(f"Invalid feature key '{raw_key}'.")
        cleaned[raw_key] = sanitize_scalar_value(raw_val)
    return cleaned


def parse_prediction_identifier(raw_id: str) -> dict[str, Any]:
    """
    Validate and build a safe query selector for either `prediction_id` (`pred_<32hex>`)
    or a valid 24-hex MongoDB `ObjectId`. Rejects malformed IDs or injection payloads.
    """
    if not isinstance(raw_id, str):
        raise InvalidPredictionIdError("Prediction ID must be a string.")
    candidate = raw_id.strip()
    if not candidate or len(candidate) > 64:
        raise InvalidPredictionIdError("Prediction ID is empty or invalid length.")
    if any(ch in candidate for ch in ("$", "{", "}", ".", " ", "/", "\\")):
        raise InvalidPredictionIdError("Prediction ID contains disallowed characters.")

    if PREDICTION_ID_PATTERN.match(candidate):
        return {"prediction_id": candidate}
    if ObjectId.is_valid(candidate):
        return {"_id": ObjectId(candidate)}

    raise InvalidPredictionIdError(
        "Invalid prediction identifier. Expected a valid prediction_id (pred_...) or 24-character ObjectId."
    )


def serialize_prediction_doc(doc: dict[str, Any], include_features: bool = True) -> dict[str, Any]:
    """Convert raw MongoDB document into canonical JSON-safe prediction history dictionary."""
    raw_oid = doc.get("_id")
    safe_oid = str(raw_oid) if raw_oid is not None else None
    mode = str(doc.get("mode", "early"))
    prediction_type = str(
        doc.get("prediction_type")
        or ("Mid-Term Prediction" if mode == "midterm" else "Early Prediction")
    )

    payload: dict[str, Any] = {
        "id": safe_oid,
        "prediction_id": str(doc.get("prediction_id", safe_oid or "")),
        "mode": mode,
        "prediction_type": prediction_type,
        "model_name": str(doc.get("model_name", "")),
        "model_version": str(doc.get("model_version", "unknown")),
        "artifact_id": doc.get("artifact_id"),
        "predicted_class": int(doc.get("predicted_class", 0)),
        "predicted_label": str(doc.get("predicted_label", "")),
        "prob_success": float(doc.get("prob_success", 0.0)),
        "prob_failure": float(doc.get("prob_failure", 0.0)),
        "threshold_used": float(doc.get("threshold_used", 0.5)),
        "reasons": [str(r) for r in doc.get("reasons", [])],
        "created_at": _format_utc_iso(doc.get("created_at")),
    }
    if include_features:
        raw_features = doc.get("features") or {}
        payload["features"] = dict(raw_features) if isinstance(raw_features, dict) else {}
    return payload


def serialize_dataset_metadata_doc(doc: dict[str, Any]) -> dict[str, Any]:
    """Serialize `dataset_metadata` document without exposing raw `_id`."""
    return {
        "id": str(doc["_id"]) if doc.get("_id") is not None else None,
        "dataset_name": str(doc.get("dataset_name", "")),
        "dataset_version": str(doc.get("dataset_version", "")),
        "row_count": int(doc.get("row_count", 0)),
        "feature_count": int(doc.get("feature_count", 0)),
        "midterm_feature_count": int(doc.get("midterm_feature_count", 0)),
        "target_definition": str(doc.get("target_definition", "")),
        "source": str(doc.get("source", "")),
        "dataset_hash": str(doc.get("dataset_hash", "")),
        "imported_at": _format_utc_iso(doc.get("imported_at")),
        "last_verified_at": _format_utc_iso(doc.get("last_verified_at")),
    }


def compute_file_sha256(path: Path) -> str:
    """Compute SHA-256 fingerprint of an existing CSV file without loading rows into MongoDB."""
    hasher = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


class MongoDatabaseManager:
    """
    Centralized PyMongo lifecycle, index management, health status,
    dataset metadata sync, and prediction persistence/history layer.
    """

    def __init__(
        self,
        uri: str | None = None,
        database_name: str | None = None,
        server_selection_timeout_ms: int | None = None,
        connect_timeout_ms: int | None = None,
        load_env: bool = True,
        client_factory: Callable[..., Any] | None = None,
    ) -> None:
        if load_env:
            env_path = APP_ROOT / ".env"
            if env_path.exists():
                load_dotenv(env_path, override=False)

        if uri is not None:
            self._uri = uri.strip()
        else:
            env_mongo = os.getenv("MONGODB_URI", "").strip()
            env_db_url = os.getenv("DATABASE_URL", "").strip()
            self._uri = env_mongo or env_db_url
        if (
            os.getenv("ENV", "").strip().lower() == "production"
            and os.getenv("ML_PURE_INFERENCE", "").strip().lower() != "true"
            and re.search(r"(?://|@|,)(?:localhost|127\.0\.0\.1|\[::1\])(?::|/|\?|,|$)", self._uri, re.IGNORECASE)
        ):
            raise PersistenceValidationError("Localhost MONGODB_URI is disallowed in production.")
        raw_db_name = (
            database_name
            if database_name is not None
            else os.getenv("MONGODB_DATABASE", DEFAULT_DATABASE_NAME)
        ).strip() or DEFAULT_DATABASE_NAME
        if not SAFE_DB_NAME_PATTERN.match(raw_db_name):
            raise PersistenceValidationError("Invalid MONGODB_DATABASE name.")
        self.database_name = raw_db_name

        self.server_selection_timeout_ms = int(
            server_selection_timeout_ms
            if server_selection_timeout_ms is not None
            else os.getenv("MONGODB_SERVER_SELECTION_TIMEOUT_MS", "3000")
        )
        self.connect_timeout_ms = int(
            connect_timeout_ms
            if connect_timeout_ms is not None
            else os.getenv("MONGODB_CONNECT_TIMEOUT_MS", "3000")
        )
        self._client_factory = client_factory or MongoClient

        self._client: Any = None
        self._db: Any = None
        self._connected: bool = False
        self._indexes_ready: bool = False
        self._status: str = "unconfigured"
        self._message: str = "MongoDB URI is not configured."

        if self._uri:
            self.connect()
        else:
            self._status = "unconfigured"
            self._message = (
                "MongoDB is not configured. Add MONGODB_URI to backend .env to enable prediction persistence."
            )

    @property
    def configured(self) -> bool:
        return bool(self._uri)

    @property
    def connected(self) -> bool:
        return self._connected and self._db is not None

    @property
    def provider_hint(self) -> str:
        if not self._uri:
            return "none"
        if self._uri.startswith("mongodb+srv://"):
            return "mongodb_atlas"
        if self._uri.startswith("mongodb://"):
            return "mongodb_standard"
        return "invalid_scheme"

    def connect(self) -> bool:
        """Attempt connection + ping; never raises on failure and never exposes credentials."""
        if not self._uri:
            self._connected = False
            self._indexes_ready = False
            self._status = "unconfigured"
            self._message = (
                "MongoDB is not configured. Add MONGODB_URI to backend .env to enable prediction persistence."
            )
            return False

        if not (self._uri.startswith("mongodb://") or self._uri.startswith("mongodb+srv://")):
            self._connected = False
            self._indexes_ready = False
            self._status = "error"
            self._message = "Invalid MONGODB_URI scheme. Expected mongodb:// or mongodb+srv://."
            logger.warning("MongoDB URI uses an invalid scheme.")
            return False

        try:
            self.close()
            self._client = self._client_factory(
                self._uri,
                serverSelectionTimeoutMS=self.server_selection_timeout_ms,
                connectTimeoutMS=self.connect_timeout_ms,
            )
            self._client.admin.command("ping")
            self._db = self._client[self.database_name]
            self._connected = True
            self._ensure_indexes()
            self._status = "connected"
            self._message = f"Connected to MongoDB database '{self.database_name}'."
            return True
        except Exception as exc:
            self._connected = False
            self._indexes_ready = False
            self._db = None
            self._status = "error"
            self._message = (
                "Unable to connect to MongoDB server. Check MONGODB_URI, Atlas IP allowlist, and network connectivity."
            )
            logger.warning("MongoDB connection attempt failed (%s).", type(exc).__name__)
            return False

    def close(self) -> None:
        if self._client is not None:
            close_fn = getattr(self._client, "close", None)
            if callable(close_fn):
                close_fn()
        self._client = None
        self._db = None
        self._connected = False
        self._indexes_ready = False

    def _ensure_indexes(self) -> None:
        if self._db is None:
            return
        history_col = self._db[PREDICTION_HISTORY_COLLECTION]
        history_col.create_index([("prediction_id", ASCENDING)], unique=True, name="ux_prediction_id")
        history_col.create_index([("created_at", DESCENDING)], name="ix_created_at_desc")
        history_col.create_index([("mode", ASCENDING)], name="ix_mode")
        history_col.create_index([("model_name", ASCENDING)], name="ix_model_name")
        history_col.create_index([("predicted_class", ASCENDING)], name="ix_predicted_class")
        history_col.create_index(
            [("created_at", DESCENDING), ("mode", ASCENDING)],
            name="ix_created_at_mode",
        )

        meta_col = self._db[DATASET_METADATA_COLLECTION]
        meta_col.create_index(
            [("dataset_name", ASCENDING), ("dataset_hash", ASCENDING)],
            unique=True,
            name="ux_dataset_name_hash",
        )
        meta_col.create_index([("imported_at", DESCENDING)], name="ix_imported_at_desc")

        dataset_col = self._db[STUDENT_DATASET_COLLECTION]
        dataset_col.create_index([("record_id", ASCENDING)], unique=True, name="ux_dataset_record_id")
        dataset_col.create_index(
            [("dataset_hash", ASCENDING), ("row_index", ASCENDING)],
            unique=True,
            name="ux_dataset_hash_row_index",
        )
        dataset_col.create_index(
            [("dataset_version", ASCENDING), ("result", ASCENDING)],
            name="ix_dataset_version_result",
        )
        self._indexes_ready = True

    def get_collection(self, name: str) -> Any:
        if not self.connected:
            raise DatabaseUnavailableError(self._message)
        return self._db[name]

    def get_status(self, verify_live: bool = True, attempt_reconnect: bool = False) -> dict[str, Any]:
        """Return safe database status metadata without leaking URI or credentials."""
        if attempt_reconnect and self.configured and not self._connected:
            self.connect()
        elif verify_live and self._client is not None and self._connected:
            try:
                self._client.admin.command("ping")
            except Exception as exc:
                self._connected = False
                self._status = "error"
                self._message = "MongoDB connection lost during health check."
                logger.warning("MongoDB ping failed (%s).", type(exc).__name__)

        return {
            "configured": self.configured,
            "connected": self.connected,
            "status": self._status,
            "provider": self.provider_hint,
            "database": self.database_name,
            "indexes_ready": self._indexes_ready,
            "collections": {
                "prediction_history": PREDICTION_HISTORY_COLLECTION,
                "dataset_metadata": DATASET_METADATA_COLLECTION,
            },
            "message": self._message,
        }

    def sync_dataset_metadata(
        self,
        dataset_path: Path,
        rows: int,
        early_feature_count: int,
        midterm_feature_count: int,
        target_definition: str,
        source: str = "Local verified CSV (authoritative ML training/evaluation source)",
        dataset_version: str = "1.0.0",
    ) -> dict[str, Any] | None:
        """Record/verify dataset metadata in `dataset_metadata` without copying dataset rows."""
        if not self.connected:
            return None
        try:
            dataset_hash = compute_file_sha256(dataset_path)
            now = _utc_now()
            col = self.get_collection(DATASET_METADATA_COLLECTION)
            col.update_one(
                {"dataset_name": dataset_path.name, "dataset_hash": dataset_hash},
                {
                    "$setOnInsert": {
                        "dataset_name": dataset_path.name,
                        "dataset_hash": dataset_hash,
                        "imported_at": now,
                    },
                    "$set": {
                        "dataset_version": dataset_version,
                        "row_count": int(rows),
                        "feature_count": int(early_feature_count),
                        "midterm_feature_count": int(midterm_feature_count),
                        "target_definition": target_definition,
                        "source": source,
                        "last_verified_at": now,
                    },
                },
                upsert=True,
            )
            doc = col.find_one({"dataset_name": dataset_path.name, "dataset_hash": dataset_hash})
            return serialize_dataset_metadata_doc(doc) if doc else None
        except Exception as exc:
            logger.warning("Failed to sync dataset_metadata (%s).", type(exc).__name__)
            return None

    def save_prediction(
        self,
        *,
        mode: str,
        model_name: str,
        model_version: str,
        artifact_id: str | None,
        features: dict[str, Any],
        predicted_class: int,
        predicted_label: str,
        prob_success: float,
        prob_failure: float,
        threshold_used: float,
        reasons: list[str],
    ) -> dict[str, Any]:
        """
        Validate and persist a completed prediction to MongoDB.
        Returns explicit persistence metadata; never throws DB connection errors to callers.
        """
        prediction_id = f"pred_{uuid.uuid4().hex}"
        created_at = _utc_now()

        if mode not in ("early", "midterm"):
            raise PersistenceValidationError("Invalid mode for prediction persistence.")
        if int(predicted_class) not in (0, 1):
            raise PersistenceValidationError("Invalid predicted_class for prediction persistence.")
        sanitized_features = validate_and_sanitize_features(features)

        if not self.configured:
            return {
                "prediction_id": None,
                "created_at": _format_utc_iso(created_at),
                "persisted": False,
                "persistence_status": "unconfigured",
                "persistence_message": (
                    "Prediction computed accurately, but not saved because MONGODB_URI is not configured."
                ),
            }

        if not self.connected:
            return {
                "prediction_id": None,
                "created_at": _format_utc_iso(created_at),
                "persisted": False,
                "persistence_status": "unavailable",
                "persistence_message": (
                    "Prediction computed accurately, but MongoDB is currently unreachable."
                ),
            }

        document = {
            "prediction_id": prediction_id,
            "mode": mode,
            "prediction_type": "Mid-Term Prediction" if mode == "midterm" else "Early Prediction",
            "model_name": str(model_name),
            "model_version": str(model_version),
            "artifact_id": str(artifact_id) if artifact_id is not None else None,
            "features": sanitized_features,
            "predicted_class": int(predicted_class),
            "predicted_label": str(predicted_label),
            "prob_success": round(float(prob_success), 6),
            "prob_failure": round(float(prob_failure), 6),
            "threshold_used": float(threshold_used),
            "reasons": [str(r) for r in reasons],
            "created_at": created_at,
        }

        try:
            col = self.get_collection(PREDICTION_HISTORY_COLLECTION)
            col.insert_one(document)
            return {
                "prediction_id": prediction_id,
                "created_at": _format_utc_iso(created_at),
                "persisted": True,
                "persistence_status": "saved",
                "persistence_message": "Prediction saved to MongoDB prediction_history.",
            }
        except (PyMongoError, Exception) as exc:
            logger.warning("Failed to persist prediction (%s).", type(exc).__name__)
            return {
                "prediction_id": None,
                "created_at": _format_utc_iso(created_at),
                "persisted": False,
                "persistence_status": "error",
                "persistence_message": (
                    "Prediction computed accurately, but saving to MongoDB failed."
                ),
            }

    def list_predictions(
        self,
        *,
        limit: int = 20,
        offset: int = 0,
        sort_by: str = "created_at",
        sort_order: str = "desc",
        search: str = "",
        model_name: str | None = None,
        mode: str | None = None,
        predicted_class: int | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
    ) -> dict[str, Any]:
        """Query prediction_history with strict validation, pagination, sorting, and filtering."""
        if not self.connected:
            raise DatabaseUnavailableError(self._message)

        if sort_by not in ALLOWED_SORT_FIELDS:
            raise InvalidQueryParameterError(
                f"Invalid sort_by '{sort_by}'. Allowed: {', '.join(sorted(ALLOWED_SORT_FIELDS))}"
            )
        if sort_order not in ALLOWED_SORT_ORDERS:
            raise InvalidQueryParameterError("sort_order must be 'asc' or 'desc'.")

        safe_limit = min(max(1, int(limit)), 100)
        safe_offset = max(0, int(offset))

        query: dict[str, Any] = {}

        if mode is not None and mode.strip() != "":
            norm_mode = mode.strip().lower()
            if norm_mode not in ("early", "midterm"):
                raise InvalidQueryParameterError("mode filter must be 'early' or 'midterm'.")
            query["mode"] = norm_mode

        if model_name is not None and model_name.strip() != "":
            clean_model = model_name.strip()
            if clean_model.startswith("$"):
                raise InvalidQueryParameterError("Invalid model_name filter.")
            query["model_name"] = clean_model

        if predicted_class is not None:
            if int(predicted_class) not in (0, 1):
                raise InvalidQueryParameterError("predicted_class filter must be 0 or 1.")
            query["predicted_class"] = int(predicted_class)

        if (date_from and date_from.strip()) or (date_to and date_to.strip()):
            date_filter: dict[str, datetime] = {}
            if date_from and date_from.strip():
                date_filter["$gte"] = _parse_iso_datetime(date_from, end_of_day=False)
            if date_to and date_to.strip():
                date_filter["$lte"] = _parse_iso_datetime(date_to, end_of_day=True)
            if "$gte" in date_filter and "$lte" in date_filter and date_filter["$gte"] > date_filter["$lte"]:
                raise InvalidQueryParameterError("date_from cannot be after date_to.")
            query["created_at"] = date_filter

        clean_search = search.strip()[:100]
        if clean_search:
            escaped = re.escape(clean_search)
            regex_cond = {"$regex": escaped, "$options": "i"}
            query["$or"] = [
                {"prediction_id": regex_cond},
                {"model_name": regex_cond},
                {"predicted_label": regex_cond},
                {"prediction_type": regex_cond},
                {"features.reason": regex_cond},
                {"features.school": regex_cond},
            ]

        try:
            col = self.get_collection(PREDICTION_HISTORY_COLLECTION)
            total = int(col.count_documents(query))
            cursor = (
                col.find(query)
                .sort(sort_by, ALLOWED_SORT_ORDERS[sort_order])
                .skip(safe_offset)
                .limit(safe_limit)
            )
            items = [serialize_prediction_doc(doc, include_features=True) for doc in cursor]
        except PyMongoError as exc:
            self._connected = False
            self._status = "error"
            self._message = "MongoDB read failed while querying prediction history."
            logger.warning("MongoDB list_predictions failed (%s).", type(exc).__name__)
            raise DatabaseUnavailableError(self._message) from exc

        return {
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "sort_by": sort_by,
            "sort_order": sort_order,
            "items": items,
        }

    def get_prediction(self, raw_id: str) -> dict[str, Any] | None:
        if not self.connected:
            raise DatabaseUnavailableError(self._message)
        selector = parse_prediction_identifier(raw_id)
        try:
            col = self.get_collection(PREDICTION_HISTORY_COLLECTION)
            doc = col.find_one(selector)
            return serialize_prediction_doc(doc, include_features=True) if doc else None
        except PyMongoError as exc:
            self._connected = False
            self._status = "error"
            self._message = "MongoDB read failed while fetching prediction detail."
            logger.warning("MongoDB get_prediction failed (%s).", type(exc).__name__)
            raise DatabaseUnavailableError(self._message) from exc

    def delete_prediction(self, raw_id: str) -> bool:
        if not self.connected:
            raise DatabaseUnavailableError(self._message)
        selector = parse_prediction_identifier(raw_id)
        try:
            col = self.get_collection(PREDICTION_HISTORY_COLLECTION)
            res = col.delete_one(selector)
            return int(getattr(res, "deleted_count", 0)) > 0
        except PyMongoError as exc:
            self._connected = False
            self._status = "error"
            self._message = "MongoDB delete operation failed."
            logger.warning("MongoDB delete_prediction failed (%s).", type(exc).__name__)
            raise DatabaseUnavailableError(self._message) from exc

    def get_prediction_stats(self) -> dict[str, Any]:
        """Compute historical prediction aggregates separately from static CSV metrics."""
        if not self.connected:
            return {
                "available": False,
                "status": self._status,
                "message": self._message,
                "summary": {
                    "total_predictions": 0,
                    "success_predictions": 0,
                    "failure_predictions": 0,
                    "early_predictions": 0,
                    "midterm_predictions": 0,
                },
                "by_model": [],
                "over_time": [],
                "recent": [],
            }

        try:
            col = self.get_collection(PREDICTION_HISTORY_COLLECTION)
            total = int(col.count_documents({}))
            success_count = int(col.count_documents({"predicted_class": 1}))
            failure_count = int(col.count_documents({"predicted_class": 0}))
            early_count = int(col.count_documents({"mode": "early"}))
            midterm_count = int(col.count_documents({"mode": "midterm"}))

            # Aggregate by model and day using projection cursor so both MongoDB and simple mocks behave cleanly
            docs = list(
                col.find(
                    {},
                    {
                        "prediction_id": 1,
                        "mode": 1,
                        "prediction_type": 1,
                        "model_name": 1,
                        "predicted_class": 1,
                        "predicted_label": 1,
                        "prob_success": 1,
                        "prob_failure": 1,
                        "threshold_used": 1,
                        "created_at": 1,
                    },
                ).sort("created_at", DESCENDING)
            )

            model_map: dict[str, dict[str, Any]] = {}
            day_map: dict[str, dict[str, Any]] = {}
            for doc in docs:
                m_name = str(doc.get("model_name", "Unknown"))
                if m_name not in model_map:
                    model_map[m_name] = {"model_name": m_name, "total": 0, "success": 0, "failure": 0}
                model_map[m_name]["total"] += 1
                if int(doc.get("predicted_class", 0)) == 1:
                    model_map[m_name]["success"] += 1
                else:
                    model_map[m_name]["failure"] += 1

                day_str = _format_utc_iso(doc.get("created_at"))[:10]
                if day_str not in day_map:
                    day_map[day_str] = {"date": day_str, "total": 0, "success": 0, "failure": 0}
                day_map[day_str]["total"] += 1
                if int(doc.get("predicted_class", 0)) == 1:
                    day_map[day_str]["success"] += 1
                else:
                    day_map[day_str]["failure"] += 1

            by_model = sorted(model_map.values(), key=lambda x: x["total"], reverse=True)
            over_time = sorted(day_map.values(), key=lambda x: x["date"])
            recent = [serialize_prediction_doc(d, include_features=False) for d in docs[:5]]

            return {
                "available": True,
                "status": "connected",
                "message": f"Showing statistics from {total} saved prediction(s) in MongoDB.",
                "summary": {
                    "total_predictions": total,
                    "success_predictions": success_count,
                    "failure_predictions": failure_count,
                    "early_predictions": early_count,
                    "midterm_predictions": midterm_count,
                },
                "by_model": by_model,
                "over_time": over_time,
                "recent": recent,
            }
        except (PyMongoError, Exception) as exc:
            logger.warning("Failed to compute prediction stats (%s).", type(exc).__name__)
            return {
                "available": False,
                "status": "error",
                "message": "Could not load prediction history statistics from MongoDB.",
                "summary": {
                    "total_predictions": 0,
                    "success_predictions": 0,
                    "failure_predictions": 0,
                    "early_predictions": 0,
                    "midterm_predictions": 0,
                },
                "by_model": [],
                "over_time": [],
                "recent": [],
            }
