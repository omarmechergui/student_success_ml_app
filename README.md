# Student Success Predictor — ML Analytics & Persistence Platform

An end-to-end **FastAPI + React (JSX) + Scikit-learn + MongoDB** application for predicting student academic success (`G3 >= 10`) or failure risk (`G3 < 10`) without data leakage, backed by the verified 395-student dataset (`student_data_original.csv`). The legacy Streamlit app (`app.py`) is also preserved.

---

## Architecture & Project Structure

```text
student_success_ml_app/
├── backend/
│   ├── __init__.py
│   ├── database.py           # PyMongo Atlas/local manager, indexes, security guards, CRUD
│   ├── main.py               # FastAPI REST API endpoints & CORS configuration
│   ├── service.py            # Verified Scikit-learn ML pipeline & inference wrapper
│   └── requirements.txt      # FastAPI + PyMongo + ML dependencies
├── frontend/
│   ├── .env                  # VITE_API_URL=http://127.0.0.1:8000 (no DB secrets)
│   ├── package.json          # React 18 (JSX), Vite, Tailwind CSS v4, Router, Recharts, Lucide
│   └── src/
│       ├── components/       # Layout shell (with DB status pill), Loading/Error/Empty states
│       ├── pages/            # Dashboard, Models, Prediction, History, Evaluation, Dataset, FI, Learn
│       └── services/api.js   # Centralized REST API client
├── models/                   # Persisted Phase 8 Mid-Term Logistic Regression joblib & metadata
├── src/                      # Core Scikit-learn data_loader, preprocessing, train, evaluate, predict
├── tests/                    # Pytest suites (ML pipeline, Phase 8, FastAPI, MongoDB integration)
├── .env.example              # Backend MongoDB configuration template (copy to `.env`)
├── .gitignore                # Ignores `.env`, `.env.*`, `.venv/`, caches
├── app.py                    # Legacy Streamlit application (preserved)
├── FRONTEND_MIGRATION_REPORT.md
└── MONGODB_INTEGRATION_REPORT.md
```

---

## MongoDB Atlas Configuration (Backend Only)

1. Copy `.env.example` to `.env` inside `student_success_ml_app/`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Edit `.env` locally (never committed — excluded by `.gitignore`) and set your MongoDB Atlas URI:
   ```env
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-url>/?retryWrites=true&w=majority&appName=StudentSuccessPredictor
   MONGODB_DATABASE=student_success_predictor
   ```
3. In MongoDB Atlas:
   - Create a Cluster (M0 Free Tier works) and Database User (readWrite access).
   - Add your IP address (or `0.0.0.0/0` only for temporary testing) under **Network Access**.
4. **Offline resilience:** If `MONGODB_URI` is left blank or Atlas is unreachable, FastAPI starts normally and all ML predictions continue working without altering results (returned with `persisted: false`).

---

## Running Locally (Windows PowerShell)

### 1. Start FastAPI Backend (Terminal 1)

From `student_success_ml_app/`:

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

### 2. Start React + Vite Frontend (Terminal 2)

From `student_success_ml_app\frontend`:

```powershell
pnpm dev --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/` (API docs: `http://127.0.0.1:8000/docs`).

*(Using `.\.venv\Scripts\python.exe -m uvicorn ...` avoids Windows Application Control blocks on pip-generated `.exe` shims. Legacy Streamlit remains runnable via `.\.venv\Scripts\python.exe -m streamlit run app.py`.)*

---

## Running Automated Tests & Frontend Build

```powershell
# Backend + ML + MongoDB integration tests (from student_success_ml_app/)
$env:MPLBACKEND="Agg"; .\.venv\Scripts\python.exe -m pytest -v

# Frontend production bundle (from student_success_ml_app/frontend/)
pnpm build
```

---

## Anti-Data Leakage & ML Integrity

- **Target Creation:** `Success = 1 if G3 >= 10 else 0`
- **Early Prediction:** Excludes `G1`, `G2`, and `G3` (`RandomForestClassifier(n_estimators=200, max_depth=8)`, threshold `P(Failure) >= 0.30`).
- **Mid-Term Prediction:** Uses `G1` + 30 early features via saved `models/midterm_pipeline.joblib` (`LogReg_L2_C0.3_Bal`, threshold `P(Failure) >= 0.50`), with `G2` and `G3` excluded.
- **CSV Authority:** `student_data_original.csv` (`395 x 33`) remains the authoritative ML training and evaluation source; MongoDB stores only persisted prediction records and verified dataset metadata fingerprints.
