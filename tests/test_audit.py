"""
Automated tests for the Dataset Quality Audit logic (`src/audit.py`).
Verifies target generation, G1/G2/G3 exclusion, duplicate detection,
missing value detection, shape checks, and half-vs-half comparison.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from src.audit import (
    analyze_duplicates,
    analyze_missing_values,
    analyze_target,
    check_leakage_and_contamination,
    check_structure_and_domains,
    compare_halves_and_detect_synthetic,
    run_full_audit,
)

APP_ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = APP_ROOT / "student_data.csv"


def test_audit_structure_and_missing_values() -> None:
    df = pd.read_csv(CSV_PATH)
    structure, violations = check_structure_and_domains(df)
    assert structure["rows"] == 790
    assert structure["columns"] == 33
    assert structure["expected_33_columns_present"] is True
    assert violations == []

    missing_df = analyze_missing_values(df)
    assert int(missing_df["missing_count"].sum()) == 0


def test_audit_target_and_leakage_exclusion() -> None:
    df = pd.read_csv(CSV_PATH)
    target = analyze_target(df)
    assert target["total"] == 790
    assert target["success_count"] + target["failure_count"] == 790
    assert target["success_count"] == 515
    assert target["failure_count"] == 275

    leak = check_leakage_and_contamination(df)
    assert leak["leakage_cols_in_X"] == []
    assert leak["X_shape"] == (790, 30)


def test_audit_duplicate_and_half_comparison() -> None:
    df = pd.read_csv(CSV_PATH)
    dups = analyze_duplicates(df)
    assert dups["exact_duplicate_extra_rows"] == 6
    assert dups["feature_only_duplicate_extra_rows"] == 16
    assert dups["near_duplicate_pairs_28plus_of_30"] > 0

    comp_df, signals = compare_halves_and_detect_synthetic(df)
    assert signals["comparable"] is True
    assert signals["h1_rows"] == 395
    assert signals["h2_rows"] == 395
    assert len(comp_df) == 33
    assert signals["nn_match_ge_28_of_33_count"] == 293


def test_full_audit_outputs_exist(tmp_path: Path) -> None:
    res = run_full_audit(CSV_PATH, out_dir=tmp_path)
    assert res.shape == (790, 33)
    assert (tmp_path / "audit_numerical_summary.csv").exists()
    assert (tmp_path / "audit_categorical_summary.csv").exists()
    assert (tmp_path / "audit_h1_vs_h2_comparison.csv").exists()
    assert (tmp_path / "audit_summary_findings.csv").exists()
    assert (tmp_path / "01_target_distribution.png").exists()
    assert (tmp_path / "07_original_vs_added_comparison.png").exists()
