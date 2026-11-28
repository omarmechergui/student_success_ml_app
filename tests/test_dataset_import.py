"""Tests for validated, idempotent dataset import into MongoDB (`scripts/import_dataset_to_mongodb.py`)."""

from __future__ import annotations

from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace

from bson import ObjectId
import pytest

from backend.database import (
    DATASET_METADATA_COLLECTION,
    STUDENT_DATASET_COLLECTION,
    MongoDatabaseManager,
)
from scripts.import_dataset_to_mongodb import (
    DEFAULT_CSV_PATH,
    DatasetImportError,
    import_dataset_to_mongodb,
    main,
    validate_source_dataset,
)
from tests.test_mongodb_integration import _FakeCollection, _FakeMongoClient, _matches_query


class _BulkAwareCollection(_FakeCollection):
    def bulk_write(self, ops, ordered: bool = False):  # noqa: ARG002
        upserted = 0
        for op in ops:
            filter_q = getattr(op, "_filter", None)
            doc_spec = getattr(op, "_doc", {})
            if filter_q is None:
                continue
            existing = next((d for d in self.docs if _matches_query(d, filter_q)), None)
            if existing is None:
                doc = deepcopy(doc_spec.get("$setOnInsert", {}))
                doc.setdefault("_id", ObjectId())
                self.docs.append(doc)
                upserted += 1
        return SimpleNamespace(upserted_count=upserted)


class _BulkAwareDatabase:
    def __init__(self) -> None:
        self._cols: dict[str, _BulkAwareCollection] = {}

    def __getitem__(self, name: str) -> _BulkAwareCollection:
        if name not in self._cols:
            self._cols[name] = _BulkAwareCollection()
        return self._cols[name]


class _BulkAwareMongoClient(_FakeMongoClient):
    def __init__(self) -> None:
        super().__init__()
        self._dbs: dict[str, _BulkAwareDatabase] = {}

    def __getitem__(self, name: str) -> _BulkAwareDatabase:
        if name not in self._dbs:
            self._dbs[name] = _BulkAwareDatabase()
        return self._dbs[name]


def test_validate_original_dataset_integrity() -> None:
    info = validate_source_dataset(DEFAULT_CSV_PATH)
    assert info["rows"] == 395
    assert info["columns"] == 33
    assert info["missing_values"] == 0
    assert info["pass_count"] == 265
    assert info["fail_count"] == 130
    assert len(info["dataset_hash"]) == 64


def test_idempotent_dataset_import_and_partial_recovery() -> None:
    client = _BulkAwareMongoClient()
    mgr = MongoDatabaseManager(
        uri="mongodb://127.0.0.1:27017",
        database_name="test_dataset_import",
        load_env=False,
        client_factory=lambda *a, **kw: client,
    )
    try:
        # 1. Fresh import inserts all 395 records + metadata
        res1 = import_dataset_to_mongodb(DEFAULT_CSV_PATH, db_manager=mgr)
        assert res1["status"] == "imported"
        assert res1["records_inserted"] == 395
        assert res1["database_row_count"] == 395

        records_col = mgr.get_collection(STUDENT_DATASET_COLLECTION)
        meta_col = mgr.get_collection(DATASET_METADATA_COLLECTION)
        assert records_col.count_documents({"dataset_hash": res1["dataset_hash"]}) == 395
        assert meta_col.count_documents({"dataset_hash": res1["dataset_hash"]}) == 1
        index_names = {idx["name"] for idx in records_col.indexes}
        assert {"ux_dataset_record_id", "ux_dataset_hash_row_index", "ix_dataset_version_result"}.issubset(index_names)

        # 2. Second run is completely idempotent (0 duplicates, 0 inserts)
        res2 = import_dataset_to_mongodb(DEFAULT_CSV_PATH, db_manager=mgr)
        assert res2["status"] == "already_imported"
        assert res2["records_inserted"] == 0
        assert res2["database_row_count"] == 395
        assert records_col.count_documents({"dataset_hash": res1["dataset_hash"]}) == 395

        # 3. Partial-import recovery: simulate 295 missing rows -> re-import fills only remaining 295
        records_col.docs = records_col.docs[:100]
        assert records_col.count_documents({"dataset_hash": res1["dataset_hash"]}) == 100
        res3 = import_dataset_to_mongodb(DEFAULT_CSV_PATH, db_manager=mgr)
        assert res3["status"] == "completed_partial_import"
        assert res3["records_inserted"] == 295
        assert res3["database_row_count"] == 395
        assert records_col.count_documents({"dataset_hash": res1["dataset_hash"]}) == 395
    finally:
        mgr.close()


def test_import_cli_dry_run_and_offline_failure(capsys, monkeypatch, tmp_path: Path) -> None:
    # Dry run validates CSV without MongoDB
    exit_dry = main(["--dry-run"])
    assert exit_dry == 0
    out_dry = capsys.readouterr().out
    assert '"status": "dry_run_validated"' in out_dry
    assert '"rows_validated": 395' in out_dry

    # Offline / missing MONGODB_URI returns non-zero without leaking secrets
    monkeypatch.delenv("MONGODB_URI", raising=False)
    mgr_offline = MongoDatabaseManager(uri="", load_env=False)
    with pytest.raises(DatasetImportError):
        import_dataset_to_mongodb(DEFAULT_CSV_PATH, db_manager=mgr_offline)

    # Corrupted / invalid CSV fails validation
    bad_csv = tmp_path / "bad.csv"
    bad_csv.write_text("col1,col2\n1,2\n", encoding="utf-8")
    assert main(["--csv", str(bad_csv), "--dry-run"]) == 1
