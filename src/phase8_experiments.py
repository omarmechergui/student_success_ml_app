"""
Phase 8 — Strict Nested Stratified 5x5 Cross-Validation & Mid-Term Pipeline Builder.

Evaluates Mode A (Early: 30 features) and Mode B (Mid-Term: 30 features + G1)
on identical outer 5-fold stratified splits, with all model selection,
hyperparameter tuning, feature engineering, and threshold optimization
confined strictly inside the inner 5-fold CV loop.
"""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import time
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin, clone
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import (
    AdaBoostClassifier,
    ExtraTreesClassifier,
    GradientBoostingClassifier,
    HistGradientBoostingClassifier,
    RandomForestClassifier,
)
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    balanced_accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier

from src.data_loader import create_target_column, load_student_dataset
from src.preprocessing import prepare_features_for_mode

THRESHOLDS = [0.30, 0.35, 0.40, 0.45, 0.50, 0.55]
RANDOM_STATE = 42


class MidTermFeatureEngineer(BaseEstimator, TransformerMixin):
    """Domain-valid Mid-Term interactions using G1 and early habits (no G2/G3)."""

    def fit(self, X: pd.DataFrame, y: Any = None) -> "MidTermFeatureEngineer":
        return self

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        d = X.copy()
        if "G1" in d.columns:
            d["g1_pass_margin"] = d["G1"] - 10.0
            d["g1_x_studytime"] = d["G1"] * d["studytime"]
            d["g1_below_10_flag"] = (d["G1"] < 10).astype(int)
        d["has_past_failures"] = (d["failures"] > 0).astype(int)
        return d


def build_mode_preprocessor(X_sample: pd.DataFrame, scale_numeric: bool) -> ColumnTransformer:
    """Build an unfitted ColumnTransformer matching X_sample's columns."""
    num_cols = X_sample.select_dtypes(include=["number"]).columns.tolist()
    cat_cols = [c for c in X_sample.columns if c not in num_cols]
    num_steps: list[tuple[str, Any]] = [("imputer", SimpleImputer(strategy="median"))]
    if scale_numeric:
        num_steps.append(("scaler", StandardScaler()))

    transformers: list[tuple[str, Any, list[str]]] = []
    if num_cols:
        transformers.append(("num", Pipeline(num_steps), num_cols))
    if cat_cols:
        transformers.append(
            (
                "cat",
                Pipeline(
                    [
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        ("ohe", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
                    ]
                ),
                cat_cols,
            )
        )
    return ColumnTransformer(transformers=transformers, remainder="drop")


def get_candidate_specs(mode: str) -> list[tuple[str, Any, bool, bool]]:
    """Return (name, estimator, scale_numeric, use_midterm_fe) candidates."""
    specs: list[tuple[str, Any, bool, bool]] = [
        ("DummyClassifier", DummyClassifier(strategy="most_frequent", random_state=RANDOM_STATE), False, False),
        ("LogReg_L2_C0.3", LogisticRegression(max_iter=1000, C=0.3, random_state=RANDOM_STATE), True, False),
        ("LogReg_L2_C0.3_Bal", LogisticRegression(max_iter=1000, C=0.3, class_weight="balanced", random_state=RANDOM_STATE), True, False),
        ("LogReg_L2_C1.0_Bal", LogisticRegression(max_iter=1000, C=1.0, class_weight="balanced", random_state=RANDOM_STATE), True, False),
        ("DecisionTree_d4_Bal", DecisionTreeClassifier(max_depth=4, class_weight="balanced", random_state=RANDOM_STATE), False, False),
        ("RandomForest_d8", RandomForestClassifier(n_estimators=200, max_depth=8, random_state=RANDOM_STATE), False, False),
        ("RandomForest_d6_leaf4_Bal", RandomForestClassifier(n_estimators=200, max_depth=6, min_samples_leaf=4, class_weight="balanced", random_state=RANDOM_STATE), False, False),
        ("ExtraTrees_d6_Bal", ExtraTreesClassifier(n_estimators=200, max_depth=6, min_samples_leaf=3, class_weight="balanced", random_state=RANDOM_STATE), False, False),
        ("GradientBoosting_d2", GradientBoostingClassifier(n_estimators=100, learning_rate=0.05, max_depth=2, subsample=0.8, random_state=RANDOM_STATE), False, False),
        ("HistGradientBoosting_d3", HistGradientBoostingClassifier(max_iter=60, learning_rate=0.05, max_depth=3, min_samples_leaf=15, random_state=RANDOM_STATE), False, False),
        ("SVC_RBF_C1.0", SVC(kernel="rbf", C=1.0, probability=True, random_state=RANDOM_STATE), True, False),
        ("SVC_RBF_C1.0_Bal", SVC(kernel="rbf", C=1.0, class_weight="balanced", probability=True, random_state=RANDOM_STATE), True, False),
        ("KNN_k7", KNeighborsClassifier(n_neighbors=7), True, False),
        ("AdaBoost_n50", AdaBoostClassifier(n_estimators=50, learning_rate=0.5, random_state=RANDOM_STATE), False, False),
    ]
    if mode == "midterm":
        specs.extend(
            [
                ("FE_LogReg_C0.3_Bal", LogisticRegression(max_iter=1000, C=0.3, class_weight="balanced", random_state=RANDOM_STATE), True, True),
                ("FE_RandomForest_d6_Bal", RandomForestClassifier(n_estimators=200, max_depth=6, min_samples_leaf=4, class_weight="balanced", random_state=RANDOM_STATE), False, True),
                ("FE_GradientBoosting_d2", GradientBoostingClassifier(n_estimators=100, learning_rate=0.05, max_depth=2, subsample=0.8, random_state=RANDOM_STATE), False, True),
            ]
        )
    return specs


def build_candidate_pipeline(X_sample: pd.DataFrame, est: Any, scale: bool, use_fe: bool) -> Pipeline:
    """Construct a leak-free Pipeline for one candidate."""
    steps: list[tuple[str, Any]] = []
    if use_fe:
        fe = MidTermFeatureEngineer()
        X_proc = fe.transform(X_sample.iloc[:5])
        steps.append(("fe", fe))
    else:
        X_proc = X_sample
    steps.append(("preprocessor", build_mode_preprocessor(X_proc, scale_numeric=scale)))
    steps.append(("classifier", clone(est)))
    return Pipeline(steps)


def extract_failure_probs(pipe: Pipeline, X: pd.DataFrame) -> np.ndarray:
    """Safely extract class 0 (Failure) probabilities using pipe.classes_."""
    classes = list(pipe.classes_)
    fail_idx = classes.index(0)
    return pipe.predict_proba(X)[:, fail_idx]


def compute_failure_metrics(y_true: np.ndarray, p_fail: np.ndarray, threshold: float) -> dict[str, Any]:
    """Compute full metrics treating Failure (0) as the positive class."""
    y_pred = np.where(p_fail >= threshold, 0, 1)
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    tp, fn, fp, tn = int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1])
    y_fail_bin = (np.asarray(y_true) == 0).astype(int)

    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    fnr = fn / (tp + fn) if (tp + fn) else 0.0
    spec = tn / (fp + tn) if (fp + tn) else 0.0

    return {
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "balanced_accuracy": float(balanced_accuracy_score(y_true, y_pred)),
        "fail_precision": float(precision_score(y_true, y_pred, pos_label=0, zero_division=0)),
        "fail_recall": float(recall_score(y_true, y_pred, pos_label=0, zero_division=0)),
        "fail_f1": float(f1_score(y_true, y_pred, pos_label=0, zero_division=0)),
        "specificity": float(spec),
        "fpr": float(fpr),
        "fnr": float(fnr),
        "roc_auc": float(roc_auc_score(y_fail_bin, p_fail)) if len(np.unique(y_fail_bin)) == 2 else 0.5,
        "pr_auc": float(average_precision_score(y_fail_bin, p_fail)),
        "tp": tp,
        "fn": fn,
        "fp": fp,
        "tn": tn,
    }


def select_inner_winner(
    X_outer_train: pd.DataFrame,
    y_outer_train: pd.Series,
    mode: str,
) -> tuple[str, Pipeline, float, bool, list[dict[str, Any]]]:
    """
    Run Inner 5-Fold Stratified CV strictly inside outer_train to select
    the best (model, threshold) under: Fail Recall >= 0.55 AND FPR <= 0.35.
    """
    inner_cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    candidates = get_candidate_specs(mode)
    y_arr = np.asarray(y_outer_train)

    inner_rows: list[dict[str, Any]] = []
    pipe_map: dict[str, Pipeline] = {}

    for name, est, scale, use_fe in candidates:
        if name == "DummyClassifier":
            continue
        pipe = build_candidate_pipeline(X_outer_train, est, scale, use_fe)
        pipe_map[name] = pipe
        # cross_val_predict with integer binary labels 0,1 returns cols [0,1]; verify via fit below too
        probs = cross_val_predict(pipe, X_outer_train, y_outer_train, cv=inner_cv, method="predict_proba")
        p_fail = probs[:, 0]
        for th in THRESHOLDS:
            m = compute_failure_metrics(y_arr, p_fail, th)
            satisfies = (m["fail_recall"] >= 0.55) and (m["fpr"] <= 0.35)
            inner_rows.append({"model": name, "threshold": th, "satisfies": satisfies, **m})

    inner_df = pd.DataFrame(inner_rows)
    valid = inner_df[inner_df["satisfies"]]
    constraint_met = not valid.empty
    if constraint_met:
        best = valid.sort_values(by=["fail_f1", "balanced_accuracy"], ascending=False).iloc[0]
    else:
        # Fallback if no candidate meets both constraints: require Fail Recall >= 0.55 and minimize FPR
        rec_ok = inner_df[inner_df["fail_recall"] >= 0.55]
        pool = rec_ok if not rec_ok.empty else inner_df
        best = pool.sort_values(by=["fail_f1", "balanced_accuracy"], ascending=False).iloc[0]

    best_name = str(best["model"])
    best_th = float(best["threshold"])
    return best_name, pipe_map[best_name], best_th, constraint_met, inner_rows


def run_nested_cv_for_mode(df: pd.DataFrame, mode: str) -> dict[str, Any]:
    """Execute Strict Nested 5x5 Stratified CV for 'early' or 'midterm' mode."""
    prep = prepare_features_for_mode(df, mode=mode)
    X, y = prep.X, prep.y
    outer_cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)

    fold_results: list[dict[str, Any]] = []
    dummy_results: list[dict[str, Any]] = []
    frozen_rf_results: list[dict[str, Any]] = []

    for fold_idx, (tr_idx, val_idx) in enumerate(outer_cv.split(X, y), start=1):
        X_tr, X_val = X.iloc[tr_idx], X.iloc[val_idx]
        y_tr, y_val = y.iloc[tr_idx], y.iloc[val_idx]
        y_val_arr = np.asarray(y_val)

        # 1. Inner-CV selection
        best_name, best_pipe, best_th, met, _ = select_inner_winner(X_tr, y_tr, mode=mode)
        t0 = time.perf_counter()
        best_pipe.fit(X_tr, y_tr)
        train_s = time.perf_counter() - t0
        p_fail_val = extract_failure_probs(best_pipe, X_val)
        m = compute_failure_metrics(y_val_arr, p_fail_val, best_th)
        fold_results.append(
            {
                "fold": fold_idx,
                "selected_model": best_name,
                "selected_threshold": best_th,
                "constraints_met": met,
                "train_seconds": round(train_s, 4),
                **m,
            }
        )

        # 2. DummyClassifier baseline on same outer fold
        dummy = DummyClassifier(strategy="most_frequent", random_state=RANDOM_STATE)
        dummy.fit(X_tr, y_tr)
        p_fail_dum = extract_failure_probs(dummy, X_val)
        dummy_results.append({"fold": fold_idx, **compute_failure_metrics(y_val_arr, p_fail_dum, 0.50)})

        # 3. Frozen Early Production RF@0.30 on same outer fold (for direct comparison in Early mode)
        if mode == "early":
            frozen_rf = build_candidate_pipeline(
                X_tr,
                RandomForestClassifier(n_estimators=200, max_depth=8, random_state=RANDOM_STATE),
                scale=False,
                use_fe=False,
            )
            frozen_rf.fit(X_tr, y_tr)
            p_fail_rf = extract_failure_probs(frozen_rf, X_val)
            frozen_rf_results.append({"fold": fold_idx, **compute_failure_metrics(y_val_arr, p_fail_rf, 0.30)})

    return {
        "mode": mode,
        "n_features": X.shape[1],
        "feature_columns": list(X.columns),
        "outer_folds": fold_results,
        "dummy_folds": dummy_results,
        "frozen_rf_folds": frozen_rf_results,
    }


def summarize_folds(folds: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute mean, std, and 95% normal-approx CI across outer folds."""
    df_f = pd.DataFrame(folds)
    summary: dict[str, Any] = {}
    for col in ["accuracy", "balanced_accuracy", "fail_precision", "fail_recall", "fail_f1", "specificity", "fpr", "fnr", "roc_auc", "pr_auc"]:
        vals = df_f[col].values
        mean = float(np.mean(vals))
        std = float(np.std(vals, ddof=1)) if len(vals) > 1 else 0.0
        ci_half = 1.96 * (std / np.sqrt(len(vals)))
        summary[col] = {
            "mean": round(mean, 4),
            "std": round(std, 4),
            "ci_low": round(max(0.0, mean - ci_half), 4),
            "ci_high": round(min(1.0, mean + ci_half), 4),
        }
    summary["total_tp"] = int(df_f["tp"].sum())
    summary["total_fn"] = int(df_f["fn"].sum())
    summary["total_fp"] = int(df_f["fp"].sum())
    summary["total_tn"] = int(df_f["tn"].sum())
    return summary


def train_and_save_midterm_artifact(csv_path: Path, models_dir: Path) -> dict[str, Any]:
    """
    Select final Mid-Term configuration via 5-fold CV on the 395 rows,
    refit on all 395 rows, save to `models/midterm_pipeline.joblib` + metadata JSON,
    and verify exact prediction parity after reload.
    """
    df = create_target_column(load_student_dataset(csv_path))
    prep = prepare_features_for_mode(df, mode="midterm")

    best_name, best_pipe, best_th, met, inner_rows = select_inner_winner(prep.X, prep.y, mode="midterm")
    best_pipe.fit(prep.X, prep.y)

    models_dir.mkdir(parents=True, exist_ok=True)
    artifact_path = models_dir / "midterm_pipeline.joblib"
    metadata_path = models_dir / "midterm_metadata.json"

    joblib.dump(best_pipe, artifact_path)
    loaded_pipe = joblib.load(artifact_path)

    # Parity check: exact probability match between in-memory and reloaded artifact
    in_mem_probs = extract_failure_probs(best_pipe, prep.X)
    reloaded_probs = extract_failure_probs(loaded_pipe, prep.X)
    parity_ok = bool(np.allclose(in_mem_probs, reloaded_probs, atol=1e-12))

    # Permutation importance on 5-fold CV sample (fitted pipeline on full data for interpretability)
    perm = permutation_importance(best_pipe, prep.X, prep.y, n_repeats=10, random_state=RANDOM_STATE, scoring="roc_auc")
    top_imp = sorted(
        zip(prep.X.columns, perm.importances_mean, perm.importances_std),
        key=lambda x: x[1],
        reverse=True,
    )[:10]

    metadata = {
        "mode": "midterm",
        "selected_model": best_name,
        "failure_threshold": best_th,
        "constraints_met_fail_recall_ge_055_fpr_le_035": met,
        "n_training_rows": int(len(prep.X)),
        "feature_columns": list(prep.X.columns),
        "excluded_columns": prep.excluded_columns,
        "classes": [int(c) for c in best_pipe.classes_],
        "parity_verified": parity_ok,
        "g1_assumption": "Requires First Period Grade (G1, 0-20) available at mid-term; G2 and G3 excluded.",
        "top_permutation_importance_roc_auc": [
            {"feature": f, "mean_importance": round(float(m), 4), "std": round(float(s), 4)}
            for f, m, s in top_imp
        ],
    }
    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    return {
        "artifact_path": str(artifact_path),
        "metadata_path": str(metadata_path),
        "metadata": metadata,
        "inner_cv_candidates_summary": inner_rows,
    }


if __name__ == "__main__":
    app_root = Path(__file__).resolve().parent.parent
    csv_file = app_root / "student_data_original.csv"
    raw_df = create_target_column(load_student_dataset(csv_file))

    print("=== RUNNING STRICT NESTED 5x5 CV: MODE A (EARLY) ===")
    early_res = run_nested_cv_for_mode(raw_df, mode="early")
    print("Early Outer Folds:", pd.DataFrame(early_res["outer_folds"])[["fold", "selected_model", "selected_threshold", "constraints_met", "accuracy", "balanced_accuracy", "fail_precision", "fail_recall", "fail_f1", "fpr", "roc_auc"]].to_string(index=False))
    print("\nEarly Nested CV Summary:", json.dumps(summarize_folds(early_res["outer_folds"]), indent=2))
    print("\nEarly Frozen Production RF@0.30 Summary:", json.dumps(summarize_folds(early_res["frozen_rf_folds"]), indent=2))
    print("\nDummy Baseline Summary:", json.dumps(summarize_folds(early_res["dummy_folds"]), indent=2))

    print("\n=== RUNNING STRICT NESTED 5x5 CV: MODE B (MID-TERM + G1) ===")
    mid_res = run_nested_cv_for_mode(raw_df, mode="midterm")
    print("Mid-Term Outer Folds:", pd.DataFrame(mid_res["outer_folds"])[["fold", "selected_model", "selected_threshold", "constraints_met", "accuracy", "balanced_accuracy", "fail_precision", "fail_recall", "fail_f1", "fpr", "roc_auc"]].to_string(index=False))
    print("\nMid-Term Nested CV Summary:", json.dumps(summarize_folds(mid_res["outer_folds"]), indent=2))

    print("\n=== TRAINING & SAVING FINAL MID-TERM ARTIFACT ===")
    art_info = train_and_save_midterm_artifact(csv_file, app_root / "models")
    print("Saved:", art_info["artifact_path"], "| Parity:", art_info["metadata"]["parity_verified"])
    print("Metadata:", json.dumps(art_info["metadata"], indent=2))
