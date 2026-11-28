"""
Idempotent, validated importer for `student_data_original.csv` into MongoDB.

Usage (from `student_success_ml_app/`):
    .\\.venv\\Scripts\\python.exe scripts\\import_dataset_to_mongodb.py
    .\\.venv\\Scripts\\python.exe scripts\\import_dataset_to_mongodb.py --dry-run

Security & integrity guarantees:
- Never modifies or overwrites `student_data_original.csv`.
- Validates UTF-8 encoding, 33 expected columns, zero missing values, and domain bounds.
- Computes SHA-256 checksum and deterministic per-row `record_id`.
- Checks whether the exact `(dataset_name, dataset_hash, dataset_version)` is already imported
  and uses `UpdateOne(..., $setOnInsert, upsert=True)` bulk writes for partial-failure safety.
- Never prints `MONGODB_URI`, credentials, or raw connection strings.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
from typing import Any

from pymongo import UpdateOne

APP_ROOT = Path(__file__).resolve().parent.parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))

from backend.database import (  # noqa: E402
    DATASET_METADATA_COLLECTION,
    STUDENT_DATASET_COLLECTION,
    MongoDatabaseManager,
    compute_file_sha256,
    sanitize_scalar_value,
)
from src.audit import analyze_missing_values, check_structure_and_domains  # noqa: E402
from src.data_loader import (  # noqa: E402
    PASS_THRESHOLD,
    TARGET_COLUMN,
    create_target_column,
    load_student_dataset,
)

DEFAULT_CSV_PATH = APP_ROOT / "student_data_original.csv"
DEFAULT_DATASET_VERSION = "1.0.0"


class DatasetImportError(Exception):
    """Raised when dataset validation, database connection, or verification fails."""


def validate_source_dataset(csv_path: Path) -> dict[str, Any]:
    """Read, validate, and fingerprint the original dataset CSV without modifying it."""
    if not csv_path.exists() or not csv_path.is_file():
        raise DatasetImportError(f"Dataset file not found: '{csv_path.name}'.")

    try:
        raw_bytes = csv_path.read_bytes()
        raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise DatasetImportError(f"Dataset '{csv_path.name}' is not valid UTF-8: {exc}") from exc

    dataset_hash = compute_file_sha256(csv_path)
    df = load_student_dataset(csv_path)
    structure, violations = check_structure_and_domains(df)
    if not structure.get("expected_33_columns_present", False):
        raise DatasetImportError(
            f"Unexpected dataset schema: missing={structure.get('missing_expected_columns')}, "
            f"unexpected={structure.get('unexpected_columns')}"
        )
    if violations:
        raise DatasetImportError(f"Dataset domain validation failed: {violations}")

    missing_df = analyze_missing_values(df)
    total_missing = int(missing_df["missing_count"].sum())
    if total_missing > 0:
        raise DatasetImportError(f"Dataset contains {total_missing} unexpected missing values.")

    df_with_target = create_target_column(df, threshold=PASS_THRESHOLD)
    return {
        "df": df,
        "df_with_target": df_with_target,
        "dataset_hash": dataset_hash,
        "rows": int(df.shape[0]),
        "columns": int(df.shape[1]),
        "missing_values": total_missing,
        "pass_count": int((df_with_target[TARGET_COLUMN] == 1).sum()),
        "fail_count": int((df_with_target[TARGET_COLUMN] == 0).sum()),
    }


def build_dataset_records(
    df_with_target,
    *,
    dataset_name: str,
    dataset_version: str,
    dataset_hash: str,
    imported_at: datetime,
) -> list[dict[str, Any]]:
    """Build deterministic, validated MongoDB documents preserving every original column."""
    original_cols = [c for c in df_with_target.columns if c != TARGET_COLUMN]
    records: list[dict[str, Any]] = []
    for row_index, row in enumerate(df_with_target.to_dict(orient="records")):
        features = {col: sanitize_scalar_value(row[col]) for col in original_cols}
        records.append(
            {
                "record_id": f"ds_{dataset_hash[:12]}_r{row_index:04d}",
                "dataset_name": dataset_name,
                "dataset_version": dataset_version,
                "dataset_hash": dataset_hash,
                "source_filename": dataset_name,
                "row_index": int(row_index),
                "features": features,
                "G3": int(features["G3"]),
                "result": int(row[TARGET_COLUMN]),
                "imported_at": imported_at,
            }
        )
    return records


def import_dataset_to_mongodb(
    csv_path: Path = DEFAULT_CSV_PATH,
    *,
    dataset_version: str = DEFAULT_DATASET_VERSION,
    db_manager: MongoDatabaseManager | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Validate and idempotently import `student_data_original.csv` into MongoDB."""
    validated = validate_source_dataset(csv_path)
    dataset_name = csv_path.name
    dataset_hash = validated["dataset_hash"]
    expected_rows = validated["rows"]
    now = datetime.now(timezone.utc)

    report: dict[str, Any] = {
        "dataset_name": dataset_name,
        "dataset_version": dataset_version,
        "dataset_hash": dataset_hash,
        "rows_validated": expected_rows,
        "columns_validated": validated["columns"],
        "missing_values": validated["missing_values"],
        "pass_count": validated["pass_count"],
        "fail_count": validated["fail_count"],
        "dry_run": dry_run,
    }

    if dry_run:
        report["status"] = "dry_run_validated"
        report["records_inserted"] = 0
        report["database_row_count"] = None
        return report

    owns_manager = db_manager is None
    mgr = db_manager or MongoDatabaseManager(load_env=True)
    try:
        if not mgr.configured or not mgr.connected:
            raise DatasetImportError(
                "MongoDB is not configured or unreachable. Set MONGODB_URI in environment or .env before importing."
            )

        records_col = mgr.get_collection(STUDENT_DATASET_COLLECTION)
        meta_col = mgr.get_collection(DATASET_METADATA_COLLECTION)

        existing_meta = meta_col.find_one(
            {
                "dataset_name": dataset_name,
                "dataset_hash": dataset_hash,
                "dataset_version": dataset_version,
            }
        )
        existing_count = int(records_col.count_documents({"dataset_hash": dataset_hash}))

        if existing_meta is not None and existing_count == expected_rows:
            mgr.sync_dataset_metadata(
                dataset_path=csv_path,
                rows=expected_rows,
                early_feature_count=expected_rows and 30,
                midterm_feature_count=31,
                target_definition="result = 1 if G3 >= 10 else 0",
                dataset_version=dataset_version,
            )
            report["status"] = "already_imported"
            report["records_inserted"] = 0
            report["database_row_count"] = existing_count
            report["database"] = mgr.database_name
            report["imported_at"] = (
                existing_meta.get("imported_at").isoformat()
                if hasattr(existing_meta.get("imported_at"), "isoformat")
                else str(existing_meta.get("imported_at") or now.isoformat())
            )
            return report

        docs = build_dataset_records(
            validated["df_with_target"],
            dataset_name=dataset_name,
            dataset_version=dataset_version,
            dataset_hash=dataset_hash,
            imported_at=now,
        )
        ops = [
            UpdateOne(
                {"dataset_hash": dataset_hash, "row_index": doc["row_index"]},
                {"$setOnInsert": doc},
                upsert=True,
            )
            for doc in docs
        ]
        bulk_res = records_col.bulk_write(ops, ordered=False)
        inserted_count = int(getattr(bulk_res, "upserted_count", 0))

        final_count = int(records_col.count_documents({"dataset_hash": dataset_hash}))
        if final_count != expected_rows:
            raise DatasetImportError(
                f"Post-import row count verification failed: expected {expected_rows}, found {final_count}."
            )

        meta_doc = mgr.sync_dataset_metadata(
            dataset_path=csv_path,
            rows=expected_rows,
            early_feature_count=30,
            midterm_feature_count=31,
            target_definition="result = 1 if G3 >= 10 else 0",
            dataset_version=dataset_version,
        )
        if meta_doc is not None:
            meta_col.update_one(
                {"dataset_name": dataset_name, "dataset_hash": dataset_hash},
                {"$set": {"records_count": final_count, "source_filename": dataset_name}},
            )

        report["status"] = "imported" if existing_count == 0 else "completed_partial_import"
        report["records_inserted"] = inserted_count
        report["database_row_count"] = final_count
        report["database"] = mgr.database_name
        report["imported_at"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        return report
    finally:
        if owns_manager:
            mgr.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate and idempotently import student dataset into MongoDB.")
    parser.add_argument("--csv", type=Path, default=DEFAULT_CSV_PATH, help="Path to student_data_original.csv")
    parser.add_argument("--version", default=DEFAULT_DATASET_VERSION, help="Dataset version tag")
    parser.add_argument("--dry-run", action="store_true", help="Validate dataset without connecting to MongoDB")
    args = parser.parse_args(argv)

    try:
        report = import_dataset_to_mongodb(
            csv_path=args.csv,
            dataset_version=args.version,
            dry_run=args.dry_run,
        )
        print(json.dumps(report, indent=2))
        return 0
    except Exception as exc:
        print(json.dumps({"status": "error", "detail": str(exc)}, indent=2), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
