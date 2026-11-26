# Phase 8 — Final Production Recommendation

**Date:** 2026-11-26  
**Active Dataset:** `student_data_original.csv` (`395` students)

---

## 1. Dual-Mode Production Configuration

### Mode A — Early Prediction (Start of Year — Protected Unchanged)
- **Features (`30`):** All early student attributes (`G1`, `G2`, `G3` strictly excluded).
- **Model:** `RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42, class_weight=None)` inside `Pipeline` (`SimpleImputer` + `OneHotEncoder`).
- **Threshold:** `P(Failure) >= 0.30`.
- **Nested 5×5 CV Performance:** Accuracy `59.24% ± 5.33%`, Balanced Accuracy `61.79% ± 6.25%`, Failure Recall `69.23% ± 9.42%`, Failure F1 `0.5274 ± 0.0650`, ROC-AUC `0.6919 ± 0.0435`.

### Mode B — Mid-Term Prediction (After 1st Period Grade `G1` — New Isolated Artifact)
- **Artifact:** `models/midterm_pipeline.joblib` + `models/midterm_metadata.json` (`parity_verified = True`).
- **Features (`31`):** `30` early features + `G1` (`G2` and `G3` strictly excluded).
- **Model:** `LogisticRegression(max_iter=1000, C=0.3, class_weight="balanced", random_state=42)` inside `Pipeline` (`SimpleImputer` + `StandardScaler` + `OneHotEncoder`).
- **Threshold:** `P(Failure) >= 0.50` (selected via 5-fold inner CV under `Fail Recall >= 0.55` and `FPR <= 0.35`).
- **Nested 5×5 CV Performance:** Accuracy **`83.04% ± 2.91%`**, Balanced Accuracy **`83.24% ± 2.78%`**, Failure Recall **`83.85% ± 10.32%`**, Failure Precision **`71.46% ± 7.73%`**, Failure F1 **`0.7649 ± 0.0319`**, FPR **`17.36% ± 7.71%`**, ROC-AUC **`0.9240 ± 0.0242`**.

---

## 2. Deployment & Limitations

- **Is `G1` valid for Mid-Term deployment?** Yes, **conditional on timing**: teachers must only use Mode B after the first grading period when `G1` is actually known. For start-of-year screening, Mode A (`Early Prediction`) must be used.
- **Limitations:** Small sample size (`395` students from two Portuguese schools), no external validation dataset, and predictions remain probabilistic decision-support estimates rather than definitive judgments.

## 3. Reproducible Commands

```powershell
cd C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app
.venv\Scripts\Activate.ps1
python -m src.phase8_experiments
$env:MPLBACKEND="Agg"; python -m pytest -v
python -m streamlit run app.py
```
