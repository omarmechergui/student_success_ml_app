"""
Backend ML service layer wrapping existing `src/` modules and saved artifacts.

Strict guarantees:
- Reuses `src.data_loader`, `src.preprocessing`, `src.train`, `src.evaluate`,
  `src.predict`, and `src.concepts` without altering ML algorithms or datasets.
- Active dataset: `student_data_original.csv` (395 x 33).
- Early Prediction excludes G1, G2, G3; Mid-Term Prediction excludes G2, G3.
"""

from __future__ import annotations

from dataclasses import asdict
import json
import os
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.inspection import permutation_importance
from sklearn.metrics import f1_score, roc_curve

from backend.database import MongoDatabaseManager
from src.concepts import ML_CONCEPTS
from src.data_loader import (
    LEAKAGE_COLUMNS,
    PASS_THRESHOLD,
    TARGET_COLUMN,
    DatasetValidationError,
    build_column_dictionary_df,
    create_target_column,
    get_column_label,
    get_column_meaning,
    get_dataset_summary,
    load_student_dataset,
)
from src.evaluate import (
    EvaluationResult,
    build_comparison_table,
    evaluate_all_models,
    select_best_model,
)
from src.predict import (
    PRODUCTION_FAILURE_THRESHOLD,
    InputValidationError,
    build_feature_schema,
    explain_student_inputs,
    predict_student,
    validate_and_align_input,
)
from src.preprocessing import (
    PreparedFeatures,
    SplitData,
    prepare_features_and_target,
    prepare_features_for_mode,
    split_train_test,
)
from src.train import (
    MODEL_CATALOG,
    TrainedModelResult,
    train_selected_models,
    train_single_model,
)

APP_ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = APP_ROOT / "student_data_original.csv"
MIDTERM_MODEL_PATH = APP_ROOT / "models" / "midterm_pipeline.joblib"
MIDTERM_META_PATH = APP_ROOT / "models" / "midterm_metadata.json"

MODEL_ALIASES: dict[str, str] = {
    "logistic regression": "Logistic Regression",
    "logistic-regression": "Logistic Regression",
    "decision tree": "Decision Tree",
    "decision-tree": "Decision Tree",
    "random forest": "Random Forest",
    "random-forest": "Random Forest",
    "k-nearest neighbors (knn)": "K-Nearest Neighbors (KNN)",
    "knn": "K-Nearest Neighbors (KNN)",
    "k-nearest-neighbors": "K-Nearest Neighbors (KNN)",
    "mid-term logistic regression": "Mid-Term Logistic Regression",
    "midterm": "Mid-Term Logistic Regression",
}


class ModelNotFoundError(Exception):
    """Raised when a requested model name or artifact does not exist."""


class MLBackendState:
    """In-memory initialized backend state holding verified datasets, splits, and models."""

    def __init__(
        self,
        data_path: Path = DATA_PATH,
        db_manager: MongoDatabaseManager | None = None,
        pure_inference_only: bool | None = None,
    ) -> None:
        self.data_path = data_path
        self.pure_inference_only: bool = (
            pure_inference_only
            if pure_inference_only is not None
            else os.getenv("ML_PURE_INFERENCE", "false").strip().lower() == "true"
        )
        self.raw_df: pd.DataFrame = load_student_dataset(data_path)
        self.df_with_target: pd.DataFrame = create_target_column(self.raw_df, threshold=PASS_THRESHOLD)
        self.summary: dict[str, Any] = get_dataset_summary(self.df_with_target)

        # Early preparation & standard 80/20 stratified split (random_state=42) for model comparison
        self.early_prep: PreparedFeatures = prepare_features_and_target(self.df_with_target)
        self.early_split: SplitData = split_train_test(
            self.early_prep.X,
            self.early_prep.y,
            test_size=0.20,
            random_state=42,
            stratify=True,
        )
        self.early_schema = build_feature_schema(self.early_prep.X)

        # Train & evaluate all 4 comparison models on the 80/20 split (never touching test during fit)
        self.trained_models: dict[str, TrainedModelResult] = train_selected_models(
            selected_models=list(MODEL_CATALOG.keys()),
            X_train=self.early_split.X_train,
            y_train=self.early_split.y_train,
            numerical_columns=self.early_prep.numerical_columns,
            categorical_columns=self.early_prep.categorical_columns,
            random_state=42,
        )
        self.eval_results: dict[str, EvaluationResult] = evaluate_all_models(
            self.trained_models,
            self.early_split.X_test,
            self.early_split.y_test,
        )

        # Production Early Random Forest refitted on all 395 original rows (threshold=0.30)
        self.prod_early_result: TrainedModelResult = train_single_model(
            model_name="Random Forest",
            X_train=self.early_prep.X,
            y_train=self.early_prep.y,
            numerical_columns=self.early_prep.numerical_columns,
            categorical_columns=self.early_prep.categorical_columns,
            random_state=42,
        )

        # Load independent Mid-Term joblib artifact & metadata if available
        self.midterm_available = MIDTERM_MODEL_PATH.exists() and MIDTERM_META_PATH.exists()
        self.midterm_pipeline = joblib.load(MIDTERM_MODEL_PATH) if self.midterm_available else None
        self.midterm_meta: dict[str, Any] = (
            json.loads(MIDTERM_META_PATH.read_text(encoding="utf-8"))
            if self.midterm_available
            else {}
        )
        self.midterm_prep: PreparedFeatures = prepare_features_for_mode(self.df_with_target, mode="midterm")
        self.midterm_schema = build_feature_schema(self.midterm_prep.X)
        self.midterm_threshold: float = float(self.midterm_meta.get("failure_threshold", 0.50))

        # Cache permutation importance lazily by model name
        self._perm_cache: dict[str, dict[str, Any]] = {}

        # Optional persistent MongoDB layer (non-blocking if unconfigured or offline)
        self.db = db_manager if db_manager is not None else MongoDatabaseManager()
        self.dataset_metadata_record = self.db.sync_dataset_metadata(
            dataset_path=self.data_path,
            rows=int(self.raw_df.shape[0]),
            early_feature_count=int(self.early_prep.X.shape[1]),
            midterm_feature_count=int(self.midterm_prep.X.shape[1]),
            target_definition="Success = 1 if G3 >= 10 else 0",
        )

    def resolve_model_name(self, raw_name: str) -> str:
        """Resolve canonical model name from exact match or URL-safe alias."""
        key = raw_name.strip().lower()
        if raw_name in self.eval_results:
            return raw_name
        if key in MODEL_ALIASES:
            return MODEL_ALIASES[key]
        raise ModelNotFoundError(
            f"Unknown model '{raw_name}'. Available models: {', '.join(list(self.eval_results.keys()) + ['Mid-Term Logistic Regression'])}"
        )

    def get_health(self) -> dict[str, Any]:
        return {
            "status": "ok",
            "dataset": self.data_path.name,
            "rows": int(self.raw_df.shape[0]),
            "columns": int(self.raw_df.shape[1]),
            "early_production_model": "Random Forest (n_estimators=200, max_depth=8, threshold=0.30)",
            "midterm_artifact_loaded": self.midterm_available,
            "available_models": list(self.eval_results.keys()),
            "database": self.db.get_status(verify_live=True),
        }

    def get_database_status(self, reconnect: bool = False) -> dict[str, Any]:
        status_payload = self.db.get_status(verify_live=True, attempt_reconnect=reconnect)
        if status_payload["connected"] and self.dataset_metadata_record is None:
            self.dataset_metadata_record = self.db.sync_dataset_metadata(
                dataset_path=self.data_path,
                rows=int(self.raw_df.shape[0]),
                early_feature_count=int(self.early_prep.X.shape[1]),
                midterm_feature_count=int(self.midterm_prep.X.shape[1]),
                target_definition="Success = 1 if G3 >= 10 else 0",
            )
        status_payload["dataset_metadata"] = self.dataset_metadata_record
        return status_payload

    def get_dashboard_data(self) -> dict[str, Any]:
        # Study time vs success rate
        study_labels = {1: "< 2 hrs", 2: "2–5 hrs", 3: "5–10 hrs", 4: "> 10 hrs"}
        study_grp = (
            self.df_with_target.groupby("studytime")[TARGET_COLUMN]
            .agg(["mean", "count"])
            .reset_index()
        )
        study_insights = [
            {
                "studytime": int(r["studytime"]),
                "label": study_labels.get(int(r["studytime"]), str(r["studytime"])),
                "success_rate": round(float(r["mean"]) * 100.0, 1),
                "students": int(r["count"]),
            }
            for _, r in study_grp.iterrows()
        ]

        # Previous failures vs success rate
        fail_grp = (
            self.df_with_target.groupby("failures")[TARGET_COLUMN]
            .agg(["mean", "count"])
            .reset_index()
        )
        failure_insights = [
            {
                "failures": int(r["failures"]),
                "label": f"{int(r['failures'])} past fail(s)",
                "success_rate": round(float(r["mean"]) * 100.0, 1),
                "students": int(r["count"]),
            }
            for _, r in fail_grp.iterrows()
        ]

        # Absences summary by outcome
        abs_grp = self.df_with_target.groupby(TARGET_COLUMN)["absences"].agg(["mean", "median", "max"]).to_dict("index")
        absences_insights = [
            {
                "outcome": "Passed (G3 >= 10)",
                "mean_absences": round(float(abs_grp[1]["mean"]), 2),
                "median_absences": float(abs_grp[1]["median"]),
                "max_absences": int(abs_grp[1]["max"]),
            },
            {
                "outcome": "At Risk / Failed (G3 < 10)",
                "mean_absences": round(float(abs_grp[0]["mean"]), 2),
                "median_absences": float(abs_grp[0]["median"]),
                "max_absences": int(abs_grp[0]["max"]),
            },
        ]

        best_name, best_f1 = select_best_model(self.eval_results, metric="F1-score")

        return {
            "kpis": {
                "total_students": self.summary["total_students"],
                "successful_students": self.summary["success_count"],
                "at_risk_students": self.summary["failure_count"],
                "success_rate": round(self.summary["success_pct"], 1),
                "failure_rate": round(self.summary["failure_pct"], 1),
                "num_columns": self.summary["num_columns"],
                "early_feature_count": int(self.early_prep.X.shape[1]),
                "missing_values": self.summary["missing_values"],
                "duplicate_rows": self.summary["duplicate_rows"],
            },
            "class_distribution": [
                {"name": "Passed (G3 >= 10)", "count": self.summary["success_count"], "percentage": round(self.summary["success_pct"], 1)},
                {"name": "Failed (G3 < 10)", "count": self.summary["failure_count"], "percentage": round(self.summary["failure_pct"], 1)},
            ],
            "model_comparison_overview": self.get_model_comparison()["models"],
            "best_comparison_model": {"name": best_name, "f1_score": round(best_f1, 3)},
            "production_summary": {
                "early_model": "Random Forest (200 trees, max_depth=8)",
                "early_threshold": PRODUCTION_FAILURE_THRESHOLD,
                "early_heldout_test": {
                    "accuracy": 0.595,
                    "balanced_accuracy": 0.581,
                    "failure_recall": 0.538,
                    "failure_f1": 0.467,
                    "test_size": int(len(self.early_split.y_test)),
                },
                "midterm_available": self.midterm_available,
                "midterm_model": self.midterm_meta.get("selected_model", "LogReg_L2_C0.3_Bal"),
                "midterm_threshold": self.midterm_threshold,
                "midterm_nested_cv": {
                    "accuracy": 0.8304,
                    "balanced_accuracy": 0.8324,
                    "failure_recall": 0.8385,
                    "failure_f1": 0.7649,
                    "roc_auc": 0.9240,
                },
            },
            "insights": {
                "study_time": study_insights,
                "previous_failures": failure_insights,
                "absences": absences_insights,
            },
            "prediction_history": None if self.pure_inference_only else self.db.get_prediction_stats(),
        }

    def get_dataset_overview(self) -> dict[str, Any]:
        col_dict = build_column_dictionary_df(self.df_with_target)
        features = []
        for _, row in col_dict.iterrows():
            col = str(row["Column"])
            if col == TARGET_COLUMN:
                continue
            features.append(
                {
                    "column": col,
                    "friendly_label": str(row["Friendly Label"]),
                    "data_type": str(row["Data Type"]),
                    "missing_values": int(row["Missing Values"]),
                    "unique_values": int(row["Unique Values"]),
                    "meaning": str(row["Meaning"]),
                    "excluded_from_early_model": col in LEAKAGE_COLUMNS,
                    "excluded_from_midterm_model": col in ("G2", "G3"),
                }
            )
        return {
            "dataset_name": self.data_path.name,
            "rows": int(self.raw_df.shape[0]),
            "columns": int(self.raw_df.shape[1]),
            "missing_values": self.summary["missing_values"],
            "duplicate_rows": self.summary["duplicate_rows"],
            "class_distribution": [
                {"label": "Passed (G3 >= 10)", "value": 1, "count": self.summary["success_count"], "percentage": round(self.summary["success_pct"], 2)},
                {"label": "Failed (G3 < 10)", "value": 0, "count": self.summary["failure_count"], "percentage": round(self.summary["failure_pct"], 2)},
            ],
            "excluded_leakage_columns": LEAKAGE_COLUMNS,
            "features": features,
        }

    def get_dataset_preview(
        self,
        outcome: str = "All",
        search: str = "",
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any]:
        display_df = self.raw_df.drop(columns=[c for c in LEAKAGE_COLUMNS if c in self.raw_df.columns]).copy()
        display_df.insert(0, "Outcome", self.df_with_target[TARGET_COLUMN].map({1: "Passed", 0: "Failed"}))

        if outcome == "Passed":
            display_df = display_df[display_df["Outcome"] == "Passed"]
        elif outcome == "Failed":
            display_df = display_df[display_df["Outcome"] == "Failed"]

        if search.strip():
            q = search.strip().lower()
            mask = (
                display_df.astype(str)
                .apply(lambda col: col.str.lower().str.contains(q, regex=False))
                .any(axis=1)
            )
            display_df = display_df[mask]

        total_matching = int(len(display_df))
        safe_offset = max(0, offset)
        safe_limit = min(max(1, limit), 200)
        sliced = display_df.iloc[safe_offset : safe_offset + safe_limit]

        return {
            "total_matching": total_matching,
            "offset": safe_offset,
            "limit": safe_limit,
            "columns": list(sliced.columns),
            "column_labels": {c: ("Outcome" if c == "Outcome" else get_column_label(c)) for c in sliced.columns},
            "rows": sliced.to_dict(orient="records"),
        }

    def get_model_comparison(self) -> dict[str, Any]:
        comp_df = build_comparison_table(self.eval_results)
        models_out = []
        for _, row in comp_df.iterrows():
            name = str(row["Model"])
            res = self.eval_results[name]
            spec = MODEL_CATALOG[name]
            fail_f1 = (
                (2.0 * res.failure_precision * res.failure_recall)
                / (res.failure_precision + res.failure_recall)
                if (res.failure_precision + res.failure_recall) > 0
                else 0.0
            )
            models_out.append(
                {
                    "model": name,
                    "accuracy": round(res.accuracy, 4),
                    "precision": round(res.precision, 4),
                    "recall": round(res.recall, 4),
                    "f1_score": round(res.f1_score, 4),
                    "failure_precision": round(res.failure_precision, 4),
                    "failure_recall": round(res.failure_recall, 4),
                    "failure_f1": round(fail_f1, 4),
                    "roc_auc": round(res.roc_auc, 4) if res.roc_auc is not None else None,
                    "train_time_seconds": round(res.training_seconds, 4),
                    "scale_numeric": self.trained_models[name].scale_numeric,
                    "description": spec.short_description,
                }
            )
        return {
            "split": {
                "train_samples": int(len(self.early_split.y_train)),
                "test_samples": int(len(self.early_split.y_test)),
                "test_size": 0.20,
                "random_state": 42,
                "stratified": True,
                "features_count": int(self.early_prep.X.shape[1]),
                "excluded_columns": LEAKAGE_COLUMNS,
            },
            "models": models_out,
        }

    def get_model_evaluation(self, raw_model_name: str, threshold: float | None = None) -> dict[str, Any]:
        name = self.resolve_model_name(raw_model_name)
        if name == "Mid-Term Logistic Regression":
            if not self.midterm_available:
                raise ModelNotFoundError("Mid-Term artifact is not available.")
            # Return verified Phase 8 Nested 5x5 CV evaluation (no single held-out split fabrication)
            return {
                "model": "Mid-Term Logistic Regression (30 early features + G1)",
                "evaluation_type": "Strict Nested 5x5 Stratified Cross-Validation (n=395)",
                "threshold": self.midterm_threshold,
                "accuracy": 0.8304,
                "precision": None,
                "recall": None,
                "f1_score": None,
                "failure_precision": 0.7146,
                "failure_recall": 0.8385,
                "failure_f1": 0.7649,
                "specificity": 0.8264,
                "fpr": 0.1736,
                "roc_auc": 0.9240,
                "pr_auc": 0.8475,
                "confusion_matrix": {
                    "labels": ["Failure (0)", "Success (1)"],
                    "matrix": [[109, 21], [46, 219]],
                    "failure_positive": {"tp": 109, "fn": 21, "fp": 46, "tn": 219},
                },
                "roc_curve": [],
                "classification_report": [],
                "note": "Aggregated across all 5 untouched outer CV folds (395 students total). G2 and G3 excluded.",
            }

        res = self.eval_results[name]
        pipeline = self.trained_models[name].pipeline
        X_test = self.early_split.X_test
        y_test = self.early_split.y_test

        # Default uses standard src/evaluate.py result (0.50); optional threshold override for RF@0.30 inspection
        used_th = 0.50 if threshold is None else float(threshold)
        if hasattr(pipeline, "predict_proba"):
            classes = list(pipeline.classes_)
            fail_idx = classes.index(0)
            pass_idx = classes.index(1)
            probs = pipeline.predict_proba(X_test)
            p_fail = probs[:, fail_idx]
            p_pass = probs[:, pass_idx]
            fpr_arr, tpr_arr, _ = roc_curve(y_test, p_pass)
            # Sample at most 40 points cleanly for smooth chart rendering
            step = max(1, len(fpr_arr) // 40)
            roc_points = [
                {"fpr": round(float(f), 4), "tpr": round(float(t), 4)}
                for f, t in zip(fpr_arr[::step], tpr_arr[::step])
            ]
            if roc_points[-1]["fpr"] != 1.0 or roc_points[-1]["tpr"] != 1.0:
                roc_points.append({"fpr": 1.0, "tpr": 1.0})
        else:
            p_fail = None
            roc_points = []

        if threshold is not None and p_fail is not None:
            from sklearn.metrics import accuracy_score, confusion_matrix, precision_score, recall_score

            y_pred = np.where(p_fail >= used_th, 0, 1)
            cm = confusion_matrix(y_test, y_pred, labels=[0, 1])
            tp_fail, fn_fail, fp_fail, tn_fail = int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1])
            acc = float(accuracy_score(y_test, y_pred))
            prec_pass = float(precision_score(y_test, y_pred, pos_label=1, zero_division=0))
            rec_pass = float(recall_score(y_test, y_pred, pos_label=1, zero_division=0))
            f1_pass = float(f1_score(y_test, y_pred, pos_label=1, zero_division=0))
            fail_prec = float(precision_score(y_test, y_pred, pos_label=0, zero_division=0))
            fail_rec = float(recall_score(y_test, y_pred, pos_label=0, zero_division=0))
            fail_f1 = float(f1_score(y_test, y_pred, pos_label=0, zero_division=0))
            cm_matrix = [[tp_fail, fn_fail], [fp_fail, tn_fail]]
        else:
            tp_fail, fn_fail, fp_fail, tn_fail = res.tn, res.fp, res.fn, res.tp
            acc = res.accuracy
            prec_pass = res.precision
            rec_pass = res.recall
            f1_pass = res.f1_score
            fail_prec = res.failure_precision
            fail_rec = res.failure_recall
            fail_f1 = (
                (2.0 * fail_prec * fail_rec) / (fail_prec + fail_rec)
                if (fail_prec + fail_rec) > 0
                else 0.0
            )
            cm_matrix = res.confusion_matrix.tolist()

        report_rows = []
        for idx_label, row in res.classification_report_df.iterrows():
            report_rows.append(
                {
                    "class": str(idx_label),
                    "precision": round(float(row["precision"]), 4),
                    "recall": round(float(row["recall"]), 4),
                    "f1_score": round(float(row["f1-score"]), 4),
                    "support": int(row["support"]) if "support" in row else 0,
                }
            )

        return {
            "model": name,
            "evaluation_type": f"Held-Out Stratified 20% Test Split (n={len(y_test)}, random_state=42)",
            "threshold": used_th,
            "accuracy": round(acc, 4),
            "precision": round(prec_pass, 4),
            "recall": round(rec_pass, 4),
            "f1_score": round(f1_pass, 4),
            "failure_precision": round(fail_prec, 4),
            "failure_recall": round(fail_rec, 4),
            "failure_f1": round(fail_f1, 4),
            "specificity": round(tn_fail / (fp_fail + tn_fail), 4) if (fp_fail + tn_fail) else 0.0,
            "fpr": round(fp_fail / (fp_fail + tn_fail), 4) if (fp_fail + tn_fail) else 0.0,
            "roc_auc": round(res.roc_auc, 4) if res.roc_auc is not None else None,
            "confusion_matrix": {
                "labels": ["Failure (0)", "Success (1)"],
                "matrix": cm_matrix,
                "failure_positive": {
                    "tp": tp_fail,
                    "fn": fn_fail,
                    "fp": fp_fail,
                    "tn": tn_fail,
                },
            },
            "roc_curve": roc_points,
            "classification_report": report_rows,
        }

    def get_feature_schema_payload(self, mode: str = "early") -> dict[str, Any]:
        if mode not in ("early", "midterm"):
            raise InputValidationError("mode must be 'early' or 'midterm'.")
        schema = self.midterm_schema if mode == "midterm" else self.early_schema
        return {
            "mode": mode,
            "feature_count": len(schema),
            "excluded_columns": ["G2", "G3"] if mode == "midterm" else LEAKAGE_COLUMNS,
            "default_threshold": self.midterm_threshold if mode == "midterm" else PRODUCTION_FAILURE_THRESHOLD,
            "features": [asdict(item) for item in schema],
        }

    def predict(
        self,
        features: dict[str, Any],
        mode: str = "early",
        model_name: str | None = None,
    ) -> dict[str, Any]:
        if mode not in ("early", "midterm"):
            raise InputValidationError("mode must be 'early' or 'midterm'.")

        if mode == "midterm":
            if not self.midterm_available or self.midterm_pipeline is None:
                raise ModelNotFoundError("Mid-Term model artifact is missing.")
            schema = self.midterm_schema
            pipeline = self.midterm_pipeline
            threshold = self.midterm_threshold
            selected_name = str(self.midterm_meta.get("selected_model", "LogReg_L2_C0.3_Bal"))
            used_model_name = f"Mid-Term {selected_name}"
            model_version = f"phase8-midterm-{selected_name}"
            artifact_id = "models/midterm_pipeline.joblib"
        else:
            schema = self.early_schema
            if model_name is None or model_name.strip() == "" or model_name.strip().lower() in ("production", "random forest", "random-forest"):
                pipeline = self.prod_early_result.pipeline
                threshold = PRODUCTION_FAILURE_THRESHOLD
                used_model_name = "Random Forest (Early Production, 395 rows)"
                model_version = "early-rf-200-d8-395"
                artifact_id = "early_production_rf_395"
            else:
                resolved = self.resolve_model_name(model_name)
                if resolved == "Mid-Term Logistic Regression":
                    raise InputValidationError("Mid-Term model cannot be used in Early mode.")
                pipeline = self.trained_models[resolved].pipeline
                threshold = 0.50
                used_model_name = f"{resolved} (80/20 Comparison Split)"
                model_version = f"early-80-20-{resolved.lower().replace(' ', '_')}"
                artifact_id = None

        aligned_df = validate_and_align_input(features, schema)
        output = predict_student(pipeline, aligned_df, failure_threshold=threshold)
        reasons = explain_student_inputs(features, output.predicted_class, mode=mode)
        predicted_label = "Likely to Pass" if output.predicted_class == 1 else "At Risk of Failing"

        sanitized_inputs = aligned_df.iloc[0].to_dict()
        if self.pure_inference_only:
            persistence = {
                "prediction_id": None,
                "created_at": None,
                "persisted": False,
                "persistence_status": "delegated_to_gateway",
                "persistence_message": "ML Service executed pure inference without direct prediction_history write.",
            }
        else:
            persistence = self.db.save_prediction(
                mode=mode,
                model_name=used_model_name,
                model_version=model_version,
                artifact_id=artifact_id,
                features=sanitized_inputs,
                predicted_class=output.predicted_class,
                predicted_label=predicted_label,
                prob_success=output.prob_success,
                prob_failure=output.prob_failure,
                threshold_used=output.threshold_used,
                reasons=reasons,
            )

        return {
            "mode": mode,
            "prediction_type": "Mid-Term Prediction" if mode == "midterm" else "Early Prediction",
            "model_used": used_model_name,
            "model_version": model_version,
            "artifact_id": artifact_id,
            "predicted_class": output.predicted_class,
            "predicted_label": predicted_label,
            "prob_success": round(output.prob_success, 4),
            "prob_failure": round(output.prob_failure, 4),
            "threshold_used": output.threshold_used,
            "reasons": reasons,
            "disclaimer": (
                "This prediction is an estimate based on patterns in past student data, not a guarantee. "
                "It should never be used as a final judgment about a student's ability or future."
            ),
            **persistence,
        }

    def get_prediction_history(self, **kwargs: Any) -> dict[str, Any]:
        return self.db.list_predictions(**kwargs)

    def get_prediction_detail(self, prediction_id: str) -> dict[str, Any] | None:
        return self.db.get_prediction(prediction_id)

    def delete_prediction_record(self, prediction_id: str) -> bool:
        return self.db.delete_prediction(prediction_id)

    def get_prediction_stats(self) -> dict[str, Any]:
        return self.db.get_prediction_stats()

    def get_feature_importance(self, raw_model_name: str) -> dict[str, Any]:
        name = self.resolve_model_name(raw_model_name)
        if name in self._perm_cache:
            return self._perm_cache[name]

        if name == "Mid-Term Logistic Regression":
            if not self.midterm_available:
                raise ModelNotFoundError("Mid-Term artifact is not available.")
            top_meta = self.midterm_meta.get("top_permutation_importance_roc_auc", [])
            payload = {
                "model": name,
                "supported_native": True,
                "native_method": "Permutation Importance (ROC-AUC) from verified Mid-Term metadata",
                "methodology": (
                    "Computed using scikit-learn `permutation_importance` (10 repeats, scoring='roc_auc', "
                    "random_state=42) on the Mid-Term Logistic Regression pipeline (30 early features + G1). "
                    "Feature importance measures predictive contribution, not causation."
                ),
                "features": [
                    {
                        "feature": item["feature"],
                        "label": get_column_label(item["feature"]),
                        "importance": round(float(item["mean_importance"]), 4),
                        "std": round(float(item["std"]), 4),
                    }
                    for item in top_meta
                ],
            }
            self._perm_cache[name] = payload
            return payload

        pipeline = self.trained_models[name].pipeline
        X_test = self.early_split.X_test
        y_test = self.early_split.y_test

        if name == "K-Nearest Neighbors (KNN)":
            # KNN is an instance-based distance model and has NO native feature coefficients or split importances.
            # We report this honestly and compute real permutation importance on the held-out test set.
            perm = permutation_importance(
                pipeline, X_test, y_test, n_repeats=10, random_state=42, scoring="roc_auc"
            )
            ranked = sorted(
                zip(X_test.columns, perm.importances_mean, perm.importances_std),
                key=lambda x: x[1],
                reverse=True,
            )[:12]
            payload = {
                "model": name,
                "supported_native": False,
                "native_method": "None — KNN has no native feature weights or tree importances",
                "methodology": (
                    "K-Nearest Neighbors predicts by measuring distance to similar students and therefore has no "
                    "internal feature weights or coefficients. Below are real Permutation Importance scores "
                    "(drop in held-out test ROC-AUC when each feature is shuffled, 10 repeats). "
                    "Importance shows predictive association, not causation."
                ),
                "features": [
                    {
                        "feature": col,
                        "label": get_column_label(col),
                        "importance": round(float(mean), 4),
                        "std": round(float(std), 4),
                    }
                    for col, mean, std in ranked
                ],
            }
            self._perm_cache[name] = payload
            return payload

        # For Random Forest, Decision Tree, and Logistic Regression:
        # Compute real Permutation Importance on held-out test set + native inspection note
        perm = permutation_importance(
            pipeline, X_test, y_test, n_repeats=10, random_state=42, scoring="roc_auc"
        )
        ranked = sorted(
            zip(X_test.columns, perm.importances_mean, perm.importances_std),
            key=lambda x: x[1],
            reverse=True,
        )[:15]

        method_desc = (
            "Tree-based model (supports native Gini impurity importance) evaluated with held-out Test Permutation Importance (ROC-AUC, 10 repeats)."
            if name in ("Random Forest", "Decision Tree")
            else "Linear model (supports log-odds coefficients on standardized/encoded features) evaluated with held-out Test Permutation Importance (ROC-AUC, 10 repeats)."
        )

        payload = {
            "model": name,
            "supported_native": True,
            "native_method": (
                "Gini Impurity Feature Importance + Test Permutation Importance (ROC-AUC)"
                if name in ("Random Forest", "Decision Tree")
                else "Linear Log-Odds Coefficients + Test Permutation Importance (ROC-AUC)"
            ),
            "methodology": (
                f"{method_desc} Using original-column Permutation Importance avoids bias toward multi-category "
                "one-hot splits and measures held-out predictive contribution, not causality."
            ),
            "features": [
                {
                    "feature": col,
                    "label": get_column_label(col),
                    "importance": round(float(mean), 4),
                    "std": round(float(std), 4),
                }
                for col, mean, std in ranked
            ],
        }
        self._perm_cache[name] = payload
        return payload

    def get_concepts(self) -> list[dict[str, Any]]:
        return [asdict(c) for c in ML_CONCEPTS]
