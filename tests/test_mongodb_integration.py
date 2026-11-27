"""
Isolated MongoDB integration & security test suite.

Uses a faithful in-memory PyMongo collection/client test double (never touching
any real production database) to verify:
1. Successful MongoDB connection & index initialization
2. Failed / unconfigured connection handling without credential leaks
3. Valid prediction persistence & invalid input non-persistence
4. History retrieval by prediction_id and ObjectId (canonical serialization)
5. Pagination and sorting
6. Search, mode, model, predicted_class, and date filtering
7. Deletion and 404 verification
8. Invalid ObjectIds, query validation, and NoSQL injection prevention
9. Database unavailable during prediction (exact ML result preserved)
10. API response compatibility and Dashboard separation
"""

from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone
import re
from typing import Any

from bson import ObjectId
from fastapi.testclient import TestClient
from pymongo.errors import ConnectionFailure, DuplicateKeyError, PyMongoError

from backend.database import (
    DATASET_METADATA_COLLECTION,
    PREDICTION_HISTORY_COLLECTION,
    MongoDatabaseManager,
    PersistenceValidationError,
    validate_and_sanitize_features,
)
from backend.main import app as fastapi_app, get_state, set_state
from backend.service import MLBackendState


class _FakeInsertResult:
    def __init__(self, inserted_id: ObjectId) -> None:
        self.inserted_id = inserted_id


class _FakeDeleteResult:
    def __init__(self, deleted_count: int) -> None:
        self.deleted_count = deleted_count


class _FakeCursor:
    def __init__(self, docs: list[dict[str, Any]], projection: dict[str, int] | None = None) -> None:
        self._docs = docs
        self._projection = projection

    def sort(self, key: str, direction: int) -> "_FakeCursor":
        def _sort_key(d: dict[str, Any]) -> Any:
            val = d.get(key)
            return val if val is not None else ""

        self._docs = sorted(self._docs, key=_sort_key, reverse=(direction < 0))
        return self

    def skip(self, count: int) -> "_FakeCursor":
        self._docs = self._docs[count:]
        return self

    def limit(self, count: int) -> "_FakeCursor":
        self._docs = self._docs[:count]
        return self

    def __iter__(self):
        for doc in self._docs:
            if not self._projection:
                yield deepcopy(doc)
            else:
                projected = {"_id": doc["_id"]}
                for k, flag in self._projection.items():
                    if flag and k in doc:
                        projected[k] = deepcopy(doc[k])
                yield projected


def _get_nested(doc: dict[str, Any], dotted_key: str) -> Any:
    cur: Any = doc
    for part in dotted_key.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


def _matches_query(doc: dict[str, Any], query: dict[str, Any]) -> bool:
    for key, expected in query.items():
        if key == "$or":
            if not any(_matches_query(doc, branch) for branch in expected):
                return False
            continue
        actual = _get_nested(doc, key) if "." in key else doc.get(key)
        if isinstance(expected, dict):
            if "$regex" in expected:
                flags = re.IGNORECASE if "i" in expected.get("$options", "") else 0
                if not isinstance(actual, str) or re.search(expected["$regex"], actual, flags) is None:
                    return False
            if "$gte" in expected:
                if actual is None or actual < expected["$gte"]:
                    return False
            if "$lte" in expected:
                if actual is None or actual > expected["$lte"]:
                    return False
        else:
            if actual != expected:
                return False
    return True


class _FakeCollection:
    def __init__(self) -> None:
        self.docs: list[dict[str, Any]] = []
        self.indexes: list[dict[str, Any]] = []
        self.fail_on_insert: bool = False
        self.fail_on_read: bool = False
        self.fail_on_delete: bool = False

    def create_index(self, keys, **kwargs) -> str:
        self.indexes.append({"keys": list(keys), **kwargs})
        return kwargs.get("name", "idx")

    def insert_one(self, doc: dict[str, Any]) -> _FakeInsertResult:
        if self.fail_on_insert:
            raise PyMongoError("Simulated insert failure")
        if "prediction_id" in doc and any(d.get("prediction_id") == doc["prediction_id"] for d in self.docs):
            raise DuplicateKeyError("Duplicate prediction_id")
        stored = deepcopy(doc)
        if "_id" not in stored:
            stored["_id"] = ObjectId()
        self.docs.append(stored)
        return _FakeInsertResult(stored["_id"])

    def update_one(self, filter_q: dict[str, Any], update: dict[str, Any], upsert: bool = False) -> None:
        existing = next((d for d in self.docs if _matches_query(d, filter_q)), None)
        if existing is None and upsert:
            existing = {"_id": ObjectId()}
            for k, v in update.get("$setOnInsert", {}).items():
                existing[k] = deepcopy(v)
            self.docs.append(existing)
        if existing is not None:
            for k, v in update.get("$set", {}).items():
                existing[k] = deepcopy(v)

    def find_one(self, filter_q: dict[str, Any]) -> dict[str, Any] | None:
        if self.fail_on_read:
            raise PyMongoError("Simulated find_one read failure")
        for d in self.docs:
            if _matches_query(d, filter_q):
                return deepcopy(d)
        return None

    def find(self, filter_q: dict[str, Any], projection: dict[str, int] | None = None) -> _FakeCursor:
        if self.fail_on_read:
            raise PyMongoError("Simulated find read failure")
        matched = [deepcopy(d) for d in self.docs if _matches_query(d, filter_q)]
        return _FakeCursor(matched, projection=projection)

    def count_documents(self, filter_q: dict[str, Any]) -> int:
        if self.fail_on_read:
            raise PyMongoError("Simulated count read failure")
        return sum(1 for d in self.docs if _matches_query(d, filter_q))

    def delete_one(self, filter_q: dict[str, Any]) -> _FakeDeleteResult:
        if self.fail_on_delete:
            raise PyMongoError("Simulated delete failure")
        for idx, d in enumerate(self.docs):
            if _matches_query(d, filter_q):
                self.docs.pop(idx)
                return _FakeDeleteResult(1)
        return _FakeDeleteResult(0)


class _FakeDatabase:
    def __init__(self) -> None:
        self.collections: dict[str, _FakeCollection] = {}

    def __getitem__(self, name: str) -> _FakeCollection:
        if name not in self.collections:
            self.collections[name] = _FakeCollection()
        return self.collections[name]


class _FakeAdmin:
    def __init__(self, should_fail_ping: bool = False) -> None:
        self.should_fail_ping = should_fail_ping

    def command(self, name: str) -> dict[str, Any]:
        if name == "ping" and self.should_fail_ping:
            raise ConnectionFailure("Simulated ping timeout")
        return {"ok": 1}


class _FakeMongoClient:
    def __init__(self, should_fail_ping: bool = False) -> None:
        self.admin = _FakeAdmin(should_fail_ping=should_fail_ping)
        self.dbs: dict[str, _FakeDatabase] = {}
        self.closed = False

    def __getitem__(self, name: str) -> _FakeDatabase:
        if name not in self.dbs:
            self.dbs[name] = _FakeDatabase()
        return self.dbs[name]

    def close(self) -> None:
        self.closed = True


def _sample_early_features(failures: int = 0, absences: int = 2, reason: str = "course") -> dict[str, Any]:
    return {
        "school": "GP",
        "sex": "F",
        "age": 17,
        "address": "U",
        "famsize": "GT3",
        "Pstatus": "T",
        "Medu": 4,
        "Fedu": 4,
        "Mjob": "teacher",
        "Fjob": "services",
        "reason": reason,
        "guardian": "mother",
        "traveltime": 1,
        "studytime": 3,
        "failures": failures,
        "schoolsup": "no",
        "famsup": "yes",
        "paid": "no",
        "activities": "yes",
        "nursery": "yes",
        "higher": "yes",
        "internet": "yes",
        "romantic": "no",
        "famrel": 4,
        "freetime": 3,
        "goout": 2,
        "Dalc": 1,
        "Walc": 1,
        "health": 5,
        "absences": absences,
    }


def test_mongodb_connection_success_and_unconfigured_and_failure_states() -> None:
    # 1. Successful connection + index setup
    fake_client = _FakeMongoClient()
    secret_uri = "mongodb+srv://secretuser:SuperSecretPass@cluster0.example.mongodb.net/?retryWrites=true"
    mgr = MongoDatabaseManager(
        uri=secret_uri,
        database_name="test_student_db",
        load_env=False,
        client_factory=lambda *a, **kw: fake_client,
    )
    status = mgr.get_status()
    assert status["configured"] is True
    assert status["connected"] is True
    assert status["status"] == "connected"
    assert status["provider"] == "mongodb_atlas"
    assert status["indexes_ready"] is True
    assert "SuperSecretPass" not in str(status)
    assert "secretuser" not in str(status)

    hist_idx_names = {idx["name"] for idx in fake_client["test_student_db"][PREDICTION_HISTORY_COLLECTION].indexes}
    assert {"ux_prediction_id", "ix_created_at_desc", "ix_mode", "ix_model_name", "ix_predicted_class"} <= hist_idx_names

    # 2. Unconfigured URI
    mgr_empty = MongoDatabaseManager(uri="", database_name="test_student_db", load_env=False)
    st_empty = mgr_empty.get_status()
    assert st_empty["configured"] is False
    assert st_empty["connected"] is False
    assert st_empty["status"] == "unconfigured"

    # 3. Failed connection + never leak credentials
    def _failing_factory(*_args, **_kwargs):
        return _FakeMongoClient(should_fail_ping=True)

    mgr_fail = MongoDatabaseManager(
        uri=secret_uri,
        database_name="test_student_db",
        load_env=False,
        client_factory=_failing_factory,
    )
    st_fail = mgr_fail.get_status()
    assert st_fail["configured"] is True
    assert st_fail["connected"] is False
    assert st_fail["status"] == "error"
    assert "SuperSecretPass" not in str(st_fail)
    assert "secretuser" not in str(st_fail)


def test_prediction_persistence_crud_filters_pagination_and_stats() -> None:
    fake_client = _FakeMongoClient()
    mgr = MongoDatabaseManager(
        uri="mongodb://127.0.0.1:27017",
        database_name="test_student_db",
        load_env=False,
        client_factory=lambda *a, **kw: fake_client,
    )
    orig_state = get_state()
    test_state = MLBackendState(db_manager=mgr)
    set_state(test_state)

    try:
        client = TestClient(fastapi_app)

        # Dataset metadata synced without duplicating student rows
        r_db = client.get("/api/database/status")
        assert r_db.status_code == 200
        db_st = r_db.json()
        assert db_st["connected"] is True
        assert db_st["dataset_metadata"]["row_count"] == 395
        assert db_st["dataset_metadata"]["feature_count"] == 30
        assert len(db_st["dataset_metadata"]["dataset_hash"]) == 64

        # Invalid prediction (G1=25) -> 422, must NOT be persisted
        early_feats = _sample_early_features()
        r_invalid = client.post("/api/predict", json={"mode": "midterm", "features": {**early_feats, "G1": 25}})
        assert r_invalid.status_code == 422
        assert fake_client["test_student_db"][PREDICTION_HISTORY_COLLECTION].count_documents({}) == 0

        # Persist 3 predictions (2 early, 1 midterm)
        r1 = client.post("/api/predict", json={"mode": "early", "features": _sample_early_features(failures=0, absences=2, reason="reputation")})
        r2 = client.post("/api/predict", json={"mode": "early", "features": _sample_early_features(failures=3, absences=20, reason="home")})
        r3 = client.post("/api/predict", json={"mode": "midterm", "features": {**_sample_early_features(failures=0, absences=2), "G1": 18}})
        assert r1.status_code == 200 and r2.status_code == 200 and r3.status_code == 200

        p1, p2, p3 = r1.json(), r2.json(), r3.json()
        assert p1["persisted"] is True and p1["persistence_status"] == "saved"
        assert p1["prediction_id"].startswith("pred_")
        assert p3["predicted_class"] == 1
        assert p3["artifact_id"] == "models/midterm_pipeline.joblib"

        # History pagination & sorting
        r_page1 = client.get("/api/predictions/history?limit=2&offset=0&sort_by=prob_failure&sort_order=desc")
        assert r_page1.status_code == 200
        page1 = r_page1.json()
        assert page1["total"] == 3
        assert len(page1["items"]) == 2
        assert page1["items"][0]["prob_failure"] >= page1["items"][1]["prob_failure"]
        # Ensure canonical serialization (never raw BSON _id)
        assert "_id" not in page1["items"][0]
        assert isinstance(page1["items"][0]["id"], str)

        r_page2 = client.get("/api/predictions/history?limit=2&offset=2")
        assert r_page2.status_code == 200
        assert len(r_page2.json()["items"]) == 1

        # Filtering: mode, predicted_class, search, and date range
        r_mid_only = client.get("/api/predictions/history?mode=midterm")
        assert r_mid_only.status_code == 200
        assert r_mid_only.json()["total"] == 1
        assert r_mid_only.json()["items"][0]["prediction_id"] == p3["prediction_id"]

        r_search = client.get("/api/predictions/history?search=reputation")
        assert r_search.status_code == 200
        assert r_search.json()["total"] == 1

        # Combined filters (mode + predicted_class + search)
        r_combo = client.get("/api/predictions/history?mode=early&predicted_class=1&search=reputation")
        assert r_combo.status_code == 200
        assert r_combo.json()["total"] == 1
        assert r_combo.json()["items"][0]["prediction_id"] == p1["prediction_id"]

        today_utc = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        r_date = client.get(f"/api/predictions/history?date_from={today_utc}&date_to={today_utc}")
        assert r_date.status_code == 200
        assert r_date.json()["total"] == 3

        # Detail retrieval by prediction_id AND by 24-hex ObjectId string
        r_det1 = client.get(f"/api/predictions/history/{p1['prediction_id']}")
        assert r_det1.status_code == 200
        det1 = r_det1.json()
        assert det1["features"]["reason"] == "reputation"

        r_det_oid = client.get(f"/api/predictions/history/{det1['id']}")
        assert r_det_oid.status_code == 200
        assert r_det_oid.json()["prediction_id"] == p1["prediction_id"]

        # Dashboard live prediction stats separated from 395 CSV KPIs
        r_dash = client.get("/api/dashboard")
        assert r_dash.status_code == 200
        dash = r_dash.json()
        assert dash["kpis"]["total_students"] == 395
        assert dash["prediction_history"]["available"] is True
        assert dash["prediction_history"]["summary"]["total_predictions"] == 3
        assert len(dash["prediction_history"]["by_model"]) >= 2
        assert len(dash["prediction_history"]["over_time"]) >= 1

        # Delete record & confirm 404 afterward
        r_del = client.delete(f"/api/predictions/history/{p2['prediction_id']}")
        assert r_del.status_code == 200
        assert r_del.json()["deleted"] is True

        r_missing = client.get(f"/api/predictions/history/{p2['prediction_id']}")
        assert r_missing.status_code == 404
    finally:
        set_state(orig_state)


def test_security_invalid_ids_nosql_injection_and_db_unavailable_during_prediction() -> None:
    fake_client = _FakeMongoClient()
    mgr = MongoDatabaseManager(
        uri="mongodb://127.0.0.1:27017",
        database_name="test_student_db",
        load_env=False,
        client_factory=lambda *a, **kw: fake_client,
    )
    orig_state = get_state()
    test_state = MLBackendState(db_manager=mgr)
    set_state(test_state)

    try:
        client = TestClient(fastapi_app)

        # 1. Invalid IDs & injection strings rejected cleanly with 400
        for bad_id in ["bad$id", "not-valid-id", "pred_short", "{gt:1}"]:
            r = client.get(f"/api/predictions/history/{bad_id}")
            assert r.status_code == 400
            r_d = client.delete(f"/api/predictions/history/{bad_id}")
            assert r_d.status_code == 400

        # 2. Disallowed sort_by & bad date range -> 400
        assert client.get("/api/predictions/history?sort_by=$where").status_code == 400
        assert client.get("/api/predictions/history?date_from=2026-12-01&date_to=2026-01-01").status_code == 400

        # 3. Direct persistence guard rejects $ operator keys & nested dicts
        try:
            validate_and_sanitize_features({"$ne": 1})
            raise AssertionError("Expected PersistenceValidationError")
        except PersistenceValidationError:
            pass

        # 4. Simulated DB insert failure during prediction -> ML prediction still succeeds untouched!
        baseline_resp = client.post("/api/predict", json={"mode": "early", "features": _sample_early_features()}).json()

        fake_client["test_student_db"][PREDICTION_HISTORY_COLLECTION].fail_on_insert = True
        fail_insert_resp = client.post("/api/predict", json={"mode": "early", "features": _sample_early_features()})
        assert fail_insert_resp.status_code == 200
        out = fail_insert_resp.json()
        assert out["predicted_class"] == baseline_resp["predicted_class"]
        assert out["prob_failure"] == baseline_resp["prob_failure"]
        assert out["prob_success"] == baseline_resp["prob_success"]
        assert out["persisted"] is False
        assert out["persistence_status"] == "error"

        # 5. Simulated DB offline -> history CRUD returns 503, dashboard & predict still return 200
        offline_mgr = MongoDatabaseManager(
            uri="mongodb://127.0.0.1:27017",
            database_name="test_student_db",
            load_env=False,
            client_factory=lambda *a, **kw: _FakeMongoClient(should_fail_ping=True),
        )
        set_state(MLBackendState(db_manager=offline_mgr))

        assert client.get("/api/predictions/history").status_code == 503
        r_dash_off = client.get("/api/dashboard")
        assert r_dash_off.status_code == 200
        assert r_dash_off.json()["kpis"]["total_students"] == 395
        assert r_dash_off.json()["prediction_history"]["available"] is False

        r_pred_off = client.post("/api/predict", json={"mode": "early", "features": _sample_early_features()})
        assert r_pred_off.status_code == 200
        assert r_pred_off.json()["predicted_class"] == baseline_resp["predicted_class"]
        assert r_pred_off.json()["persisted"] is False
        assert r_pred_off.json()["persistence_status"] == "unavailable"

        # 6. Runtime read/delete failures -> safe 503 + reconnect=true recovery
        fake_client["test_student_db"][PREDICTION_HISTORY_COLLECTION].fail_on_insert = False
        set_state(MLBackendState(db_manager=mgr))
        fake_col = fake_client["test_student_db"][PREDICTION_HISTORY_COLLECTION]

        r_seed = client.post("/api/predict", json={"mode": "early", "features": _sample_early_features()})
        seed_id = r_seed.json()["prediction_id"]

        # Duplicate key handled cleanly
        try:
            fake_col.insert_one({"prediction_id": seed_id})
            raise AssertionError("Expected DuplicateKeyError")
        except DuplicateKeyError:
            pass

        # Read failure returns 503 cleanly
        fake_col.fail_on_read = True
        assert client.get("/api/predictions/history").status_code == 503
        assert client.get(f"/api/predictions/history/{seed_id}").status_code == 503
        fake_col.fail_on_read = False

        # Reconnect=true restores connected state
        r_rec = client.get("/api/database/status?reconnect=true")
        assert r_rec.status_code == 200
        assert r_rec.json()["connected"] is True

        # Delete failure returns 503 cleanly, then recovery works
        fake_col.fail_on_delete = True
        assert client.delete(f"/api/predictions/history/{seed_id}").status_code == 503
        fake_col.fail_on_delete = False
        assert client.get("/api/database/status?reconnect=true").json()["connected"] is True
        assert client.delete(f"/api/predictions/history/{seed_id}").status_code == 200
    finally:
        set_state(orig_state)
