# Student Success Predictor — Frontend Migration Report

**Project Root:** `C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app`  
**Stack:** Python FastAPI REST API (`backend/`) + React 18 JavaScript/JSX (`frontend/`) with Vite, `pnpm`, Tailwind CSS v4, React Router v6, Lucide React, and Recharts.

---

## 1. Migration Overview & ML Preservation

The Streamlit UI has been migrated to a modern React + JSX analytics dashboard backed by a FastAPI REST API without modifying the verified Scikit-learn pipeline, datasets, evaluation methodology, or model artifacts:

- **Unchanged Core ML & Data Files:** `src/` (`data_loader.py`, `preprocessing.py`, `train.py`, `evaluate.py`, `predict.py`, `concepts.py`), `student_data_original.csv` (395 students, 33 columns), `models/midterm_pipeline.joblib`, `models/midterm_metadata.json`, and existing test suites (`test_audit.py`, `test_phase8.py`, `test_pipeline.py`, `test_ui_app.py`).
- **Legacy Streamlit App Preserved:** `app.py` remains intact alongside the new `backend/` and `frontend/` directories so existing Streamlit QA/pipeline tests continue passing.
- **Zero Fabrication / Real Backend Metrics:** Every chart, table, KPI card, ROC curve, confusion matrix, and permutation importance score is served live from Python ML computations in `backend/service.py`.

---

## 2. Backend REST API (`backend/`)

### Files Created
- `backend/__init__.py` — package marker
- `backend/service.py` — `MLBackendState` and `ModelNotFoundError` wrapping the verified `src/` pipeline and `models/midterm_pipeline.joblib`
- `backend/main.py` — FastAPI application (`lifespan` initialization, CORS configured for Vite dev/preview ports `5173` and `4173`)
- `backend/requirements.txt` — API runtime dependencies (`fastapi`, `uvicorn`, `pandas`, `numpy`, `scikit-learn`, `joblib`, `httpx`)
- `tests/test_backend_api.py` — 5 API integration and prediction parity tests

### Implemented Endpoints (`backend/main.py`)
- `GET /api/health` — backend status, dataset metadata, loaded model availability
- `GET /api/dashboard` — KPIs, Early & Mid-Term verified summaries, class distribution, 80/20 model comparison chart data, and study time / previous failures success-rate breakdowns
- `GET /api/dataset/overview` — dataset dimensions (`395 x 33`), missing/duplicate counts (`0`, `0`), and complete feature dictionary
- `GET /api/dataset/preview` — paginated, searchable, outcome-filterable (`All`, `Passed`, `Failed`) student rows
- `GET /api/models/metrics` and `GET /api/models/comparison` — comparison metrics for Logistic Regression, Decision Tree, Random Forest, and K-Nearest Neighbors (KNN)
- `GET /api/models/{model_name}/evaluation` — test-split confusion matrix (`TN`, `FP`, `FN`, `TP`), ROC curve points, Failure Recall, Failure Precision, Failure F1, ROC-AUC (with optional `threshold` query parameter)
- `GET /api/features` — schema & UI metadata for `mode=early` (30 features) and `mode=midterm` (31 features including `G1`)
- `POST /api/predict` — executes exact Early (`RandomForestClassifier` at `0.30`) or Mid-Term (`LogReg_L2_C0.3_Bal` at `0.50`) inference, returning `422` on invalid/missing inputs (e.g., `G1 < 0`, `G1 > 20`, empty `G1`)
- `GET /api/feature-importance/{model_name}` — real permutation importance (`supported_native: false` honest handling when KNN has no native weights/importances)
- `GET /api/concepts` — ML Learning Center concepts from `src/concepts.py`

---

## 3. React + JSX Frontend (`frontend/`)

JavaScript (`.jsx` / `.js`) only — no TypeScript; package management via `pnpm` (`pnpm-workspace.yaml` permits `esbuild` and `@tailwindcss/oxide` build scripts).

### Key Files Created
- `frontend/.env` — `VITE_API_URL=http://127.0.0.1:8000`
- `frontend/vite.config.js`, `frontend/index.html`, `frontend/src/index.css`, `frontend/package.json`
- `frontend/src/services/api.js` — centralized REST client reading `import.meta.env.VITE_API_URL`
- `frontend/src/components/Layout.jsx` — responsive light-theme sidebar (sticky on desktop, drawer on mobile) and API status header
- `frontend/src/components/StateViews.jsx` — shared `LoadingState`, `ErrorState`, `EmptyState`, and `KpiCard` components
- `frontend/src/App.jsx` & `frontend/src/main.jsx` — React Router routes for all 7 views:
  1. `/` — `frontend/src/pages/DashboardPage.jsx`
  2. `/models` — `frontend/src/pages/ModelComparisonPage.jsx`
  3. `/predict` — `frontend/src/pages/PredictionPage.jsx`
  4. `/evaluation` — `frontend/src/pages/ModelEvaluationPage.jsx`
  5. `/dataset` — `frontend/src/pages/DatasetExplorerPage.jsx`
  6. `/feature-importance` — `frontend/src/pages/FeatureImportancePage.jsx`
  7. `/learn` — `frontend/src/pages/LearningCenterPage.jsx`

---

## 4. Verification Results (Post-Final Edit)

### Automated Backend & Pipeline Suite
Command run from `student_success_ml_app`:
```powershell
$env:MPLBACKEND="Agg"; .\.venv\Scripts\python.exe -m pytest -v
```
- **Result:** **21 passed, 0 failed** (`4 warnings in 22.38s`) across `test_audit.py` (4), `test_backend_api.py` (5), `test_phase8.py` (5), `test_pipeline.py` (6), and `test_ui_app.py` (1).

### Frontend Production Build
Command run from `student_success_ml_app\frontend`:
```powershell
pnpm build
```
- **Result:** **Succeeded** (`vite v6.4.6`, `2017` modules transformed, built in `2.38s`):
  - `dist/index.html`: `0.47 kB` (`gzip: 0.32 kB`)
  - `dist/assets/index-D-MfFnwO.css`: `27.58 kB` (`gzip: 5.83 kB`)
  - `dist/assets/index-jBZdJKAv.js`: `642.31 kB` (`gzip: 180.88 kB`)
  - Note: Vite prints its standard >500 kB minified JS bundle size notice because Recharts and Lucide are bundled in the main chunk.

### Live End-to-End Browser QA (`http://127.0.0.1:5173/` + `http://127.0.0.1:8000`)
- **Zero console errors, zero uncaught page errors, zero failed network requests (`HTTP >= 400`).**
- **Dashboard (`/`):** Verified KPIs (`395` students, `265` Pass / `130` Fail, `67.1%` success rate, `0` missing, `0` duplicates), Early summary (`59.5%` acc, `53.8%` Fail Recall, `0.467` Fail F1), Mid-Term summary (`83.0%` acc, `83.9%` Fail Recall, `0.924` ROC-AUC), all 4 Recharts charts, sticky sidebar, and all 4 X-axis labels visible on `Model Comparison (80/20 Test Split)` (minor spacing note: `"Random Forest"` and `"Logistic Regression"` sit very close horizontally at ~1167px viewport width).
- **Model Comparison (`/models`):** All 4 models rendered in both bar chart and comparison metrics table.
- **Student Prediction (`/predict`):**
  - Early mode (`Random Forest @ 0.30`, sample values): `Prediction: At Risk of Failing`, Passing `67%`, Failing `33%`, Threshold `30%`.
  - Mid-Term mode (`LogReg_L2_C0.3_Bal @ 0.50`):
    - `G1 = 20`: `Prediction: Likely to Pass` (`100%` passing / `0%` failing).
    - `G1 = 0`: `Prediction: At Risk of Failing` (`0%` passing / `100%` failing).
    - `G1 = 25` & empty `G1`: Inline validation errors shown cleanly with no silent fallback.
- **Model Evaluation (`/evaluation`):** Verified switching between `Random Forest` (`59.5%` acc, `53.8%` Fail Recall, `TN=33, FP=20, FN=12, TP=14`, ROC-AUC `0.637`) and `Logistic Regression` (`65.8%` acc, `34.6%` Fail Recall, `TN=43, FP=10, FN=17, TP=9`, ROC-AUC `0.589`) with interactive ROC charts.
- **Dataset Explorer (`/dataset`):** Verified `395` rows / `33` columns, `Passed Only` (`265`), `Failed Only` (`130`), search `"teacher"` (`75`), pagination (`21–40`), and single-line `"Early & Mid-Term"` dictionary badges.
- **Feature Importance (`/feature-importance`):** Verified descending horizontal bar charts for `Random Forest` & `Logistic Regression`, plus the honest `"No Native Feature Weights"` Permutation Importance view for `K-Nearest Neighbors (KNN)`.
- **ML Learning Center (`/learn`):** Verified 3-step pipeline diagram, all `20` concept cards, search (`"leakage"` -> `1`), and category filter (`"Evaluation Metrics"` -> `5`).
- **Responsive Viewport (`390x844`):** Zero horizontal overflow on Dashboard and Prediction pages; mobile drawer menu opens and navigates cleanly.

---

## 5. How to Run Locally

From `C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app`:

1. **Start FastAPI Backend (Terminal 1):**
   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
   ```
2. **Start React Frontend (Terminal 2):**
   ```powershell
   Set-Location .\frontend
   pnpm dev --host 127.0.0.1 --port 5173
   ```
3. Open `http://127.0.0.1:5173/` in a browser (Swagger docs available at `http://127.0.0.1:8000/docs`).
