# Student Success Predictor

A full-stack machine learning and microservices web platform for predicting student academic success (`G3 >= 10`) and early failure risk (`G3 < 10`) without target leakage, backed by the verified 395-student Portuguese secondary school dataset (`student_data_original.csv`).

---

## 1. Project Overview

**Student Success Predictor** combines a Python Scikit-learn / FastAPI inference engine with a Node.js / Express microservices layer (API Gateway, Authentication Service, and Prediction History Service), MongoDB persistence, and a React + Vite single-page application. A legacy standalone Streamlit interface (`app.py`) is also preserved in the repository.

The platform supports three access tiers (**Guest**, **User**, and **Admin**) and two strictly separated prediction modes:
- **Early Prediction (No Grades):** Uses 30 pre-term demographic, behavioral, and support features (`G1`, `G2`, and `G3` excluded) with a tuned Random Forest classifier and a `0.30` failure-probability threshold.
- **Mid-Term Prediction (With `G1`):** Uses `G1` plus the 30 early features (`G2` and `G3` excluded) via a persisted Logistic Regression pipeline (`models/midterm_pipeline.joblib`) with a `0.50` threshold.

---

## 2. Problem Statement

Educational institutions often identify struggling students only after final exams, when intervention is too late. Conversely, naive ML models trained on student records frequently suffer from **data leakage** (accidentally including mid-term/final grades `G1`, `G2`, or `G3` in early-term predictions) or optimize overall accuracy while missing at-risk students due to class imbalance (`67.1%` pass vs `32.9%` fail in the 395-student cohort).

---

## 3. Project Objectives

1. **Zero Data Leakage:** Enforce strict feature isolation between Early (`30` features, excluding `G1`, `G2`, `G3`) and Mid-Term (`31` features, excluding `G2`, `G3`) prediction modes.
2. **Recall-Oriented Early Risk Detection:** Prioritize catching at-risk students (`Class 0`) using threshold tuning (`P(Failure) >= 0.30` for Early mode) alongside transparent probability and factor explanations.
3. **Production-Grade Microservices & Security:** Isolate authentication, prediction history persistence, and ML inference behind a fail-closed API Gateway with Argon2id hashing, JWT verification, atomic refresh-token rotation, CSRF protection, and IDOR defense.
4. **Role-Appropriate UX:** Provide a simple, jargon-free experience for Guests and Students while reserving model comparisons, confusion matrices, permutation feature importance, and system monitoring for Administrators.

---

## 4. Key Features

- **Dual-Mode ML Inference:** Early Prediction (no grades) and Mid-Term Prediction (including `G1` in `0–20`) with per-prediction risk probabilities and plain-language key factors.
- **Role-Based Access Control (RBAC):**
  - **Guest:** Public health summary, cohort overview, and unpersisted predictions.
  - **User (Student):** All Guest capabilities plus personal MongoDB prediction history, filtering, sorting, inspection, deletion, and password management.
  - **Admin:** User role/status management, global prediction history, system/database monitoring, Dataset Explorer, Model Comparison, Model Evaluation (confusion matrix & ROC curve), Feature Importance, and ML Learning Center.
- **Resilient Outage Handling:** If MongoDB or the History Service is unavailable, ML predictions still execute and return exact results with `persisted: false`.
- **Containerized Production Stack:** Multi-stage Dockerfiles with non-root runtime users, isolated Docker networks (`edge_net` and `internal_net`), and an Nginx reverse proxy.

---

## 5. System Architecture

```mermaid
flowchart LR
  Browser["Browser (React 19 + Vite / Nginx)"] -->|"HTTPS / HTTP :5173 or :8080"| Gateway["API Gateway (Express 5 :8080)"]
  Gateway -->|"x-internal-service-token"| Auth["Auth Service (Express 5 :4001)"]
  Gateway -->|"x-internal-service-token"| History["History Service (Express 5 :4002)"]
  Gateway -->|"x-internal-service-token"| ML["ML FastAPI Service (Uvicorn :8000)"]
  Auth -->|"users, refresh_tokens"| Mongo[("MongoDB / Atlas")]
  History -->|"prediction_history"| Mongo
```

External clients communicate **only** with the API Gateway. The Gateway strips spoofed internal headers, validates Bearer JWTs and live session state against the Auth Service, enforces RBAC and rate limits, and forwards trusted `x-internal-service-token`, `x-actor-id`, and `x-actor-role` headers to downstream services.

---

## 6. Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React `19.3.1` (JSX), React DOM `19.3.1`, React Router `7.18.7`, Vite `8.4.0`, `@vitejs/plugin-react` `6.3.0`, Tailwind CSS `4.3.5` (`@tailwindcss/vite`), Recharts `3.11.2`, Lucide React `1.83.0` |
| **API Gateway** | Node.js `>= 24`, Express `5.3.0`, Helmet `8.3.0`, CORS `2.8.6`, `express-rate-limit` `8.7.5`, `cookie-parser` `1.4.7`, `jsonwebtoken` `9.0.3`, `dotenv` `18.0.10` |
| **Auth Service** | Node.js `>= 24`, Express `5.3.0`, MongoDB Node Driver `7.9.1`, Argon2id (`node:crypto`), `express-rate-limit` `8.7.5`, `cookie-parser` `1.4.7`, `jsonwebtoken` `9.0.3`, `dotenv` `18.0.10` |
| **History Service** | Node.js `>= 24`, Express `5.3.0`, MongoDB Node Driver `7.9.1`, `dotenv` `18.0.10` |
| **ML Backend** | Python `3.12`, FastAPI, Uvicorn, Scikit-learn, Pandas, NumPy, Joblib, PyMongo, dnspython, HTTPX, Pydantic |
| **Legacy UI & Audit** | Streamlit, Matplotlib, Seaborn |
| **Package & Container Tooling** | `pnpm` `12.6.0`, Docker Compose v2, Nginx `1.27-alpine`, GitHub Actions |

---

## 7. Repository Structure

```text
student_success_ml_app/
├── .github/workflows/ci.yml        # Automated CI pipeline (Python, Auth, Gateway, History, Frontend, Docker)
├── .streamlit/config.toml          # Streamlit configuration for legacy app.py
├── assets/style.css                # Styling for legacy Streamlit app
├── audit_results/                  # Generated dataset audit CSVs and diagnostic plots
├── backend/                        # ML FastAPI Service (port 8000)
│   ├── Dockerfile
│   ├── database.py                 # PyMongo manager & validation helpers
│   ├── main.py                     # FastAPI routes, lifespan, internal token middleware
│   ├── requirements.txt
│   └── service.py                  # ML state, schema, evaluation, feature importance
├── deploy/nginx/                   # Nginx reverse proxy and TLS example configs
├── frontend/                       # React + Vite SPA (port 5173 dev / 8080 Nginx)
│   ├── Dockerfile
│   ├── package.json
│   ├── pnpm-lock.yaml
│   ├── pnpm-workspace.yaml
│   ├── vite.config.js
│   ├── src/
│   │   ├── components/             # Layout, ProtectedRoute, StateViews
│   │   ├── context/AuthContext.jsx # In-memory access token & cross-tab refresh state
│   │   ├── pages/                  # Dashboard, Predict, History, Admin & ML Analytics pages
│   │   ├── services/api.js         # Gateway HTTP client with single-flight 401 refresh
│   │   └── utils/                  # Redirect sanitizer & BroadcastChannel/WebLocks coordinator
│   └── tests/security.test.mjs
├── models/                         # Saved Mid-Term Logistic Regression artifact & metadata JSON
├── scripts/
│   └── import_dataset_to_mongodb.py # Idempotent CLI importer for student_data_original.csv
├── services/
│   ├── auth/                       # Authentication Service (port 4001)
│   ├── gateway/                    # API Gateway (port 8080)
│   └── history/                    # Prediction History Service (port 4002)
├── src/                            # Core Python ML pipeline (data_loader, preprocessing, train, evaluate, predict, audit, charts, concepts)
├── tests/                          # Pytest suites (pipeline, audit, FastAPI, Phase 8, MongoDB, dataset import, Streamlit UI)
├── app.py                          # Legacy Streamlit application
├── docker-compose.yml              # Multi-container stack (frontend, gateway, auth, history, ml, optional mongodb)
├── PRODUCTION_DEPLOYMENT.md        # Production Docker, TLS, backup, and rollback runbook
├── PRODUCTION_ENVIRONMENT.md       # Production environment variable & secret checklist
├── pytest.ini                      # Pytest rootpath configuration
├── requirements.txt                # Root Python dependencies
├── student_data.csv                # Dataset used by src/audit.py
└── student_data_original.csv       # Authoritative 395 x 33 student dataset
```

---

## 8. Application Components

### Backend Architecture
- **ML FastAPI Service (`backend/main.py`, `backend/service.py`, `src/`):** Loads `student_data_original.csv` and `models/midterm_pipeline.joblib`, computes model comparisons/evaluations/permutation importance, and executes Early and Mid-Term predictions. When `ML_PURE_INFERENCE=true`, it delegates persistence to the History Service via the Gateway.
- **API Gateway (`services/gateway`):** Single public HTTP entry point (`8080`). Applies `helmet`, `cors`, JSON body limits (`128kb`), `Cache-Control: no-store` on sensitive routes, rate limiters, spoofed-header stripping, JWT verification, live Auth session-state verification, and downstream orchestration.
- **Authentication Service (`services/auth`):** Manages user registration (hardcoded `role: "user"`), login with brute-force lockout (`5` failures → `15` min lock), Argon2id password hashing, JWT issuance, atomic refresh-token rotation, reuse family revocation, and admin user management.
- **Prediction History Service (`services/history`):** Persists predictions to MongoDB `prediction_history` and enforces server-side `user_id` ownership, query validation, filtering, sorting, pagination, and statistics aggregation.

### Frontend Architecture
- **React 19 SPA (`frontend/src/`):** Uses `AuthContext` to store the short-lived JWT access token strictly in memory (never `localStorage`), `sessionSync.js` (`Web Locks` + `BroadcastChannel`) to serialize cross-tab token refreshes, and `api.js` to retry `401` responses once after silent refresh.
- **Routing (`App.jsx`, `ProtectedRoute.jsx`):**
  - Public: `/`, `/predict`, `/login`, `/register`
  - Authenticated (`user` or `admin`): `/history`, `/profile`
  - Admin-only (`requiredRole="admin"`): `/admin/users`, `/admin/system`, `/models`, `/evaluation`, `/dataset`, `/feature-importance`, `/learn`

### Microservices Architecture
- `frontend` (Nginx `:8080` in Docker / Vite `:5173` in dev) → `gateway` (`:8080`) → `auth` (`:4001`), `history` (`:4002`), `ml` (`:8000`).
- In Docker Compose, `auth`, `history`, `ml`, and optional `mongodb` sit on an `internal: true` bridge network (`internal_net`) with no published host ports.

---

## 9. Database Design and Integration

MongoDB database (`student_success_predictor` by default) stores application state across the following collections:

| Collection | Owner | Purpose & Key Indexes |
|---|---|---|
| `users` | Auth Service | User accounts (`user_id`, `email`, `display_name`, `password_hash`, `role`, `status`, `token_version`, `failed_login_attempts`, `locked_until`). Unique indexes: `ux_user_id`, `ux_email`. |
| `refresh_tokens` | Auth Service | Hashed refresh tokens (`token_id`, `family_id`, `user_id`, `token_hash`, `expires_at`, `revoked_at`, `replaced_by_token_id`). Unique: `ux_token_id`, `ux_token_hash`; TTL index: `ttl_expires_at` (`expireAfterSeconds: 0`). |
| `prediction_history` | History Service | Saved predictions (`prediction_id`, `user_id`, `owner_type`, `mode`, `model_name`, `features`, `predicted_class`, `prob_success`, `prob_failure`, `threshold_used`, `reasons`, `created_at`). Unique: `ux_prediction_id`; compound indexes on `user_id` + `created_at` and `mode`. |
| `student_dataset_records` & `dataset_metadata` | Import CLI (`scripts/import_dataset_to_mongodb.py`) | Optional idempotent mirror of `student_data_original.csv` (`395` rows) for auditing/reference. |

---

## 10. Authentication and Authorization

- **Passwords:** Hashed with **Argon2id** (PHC `$argon2id$v=19$...` via Node `node:crypto` in `services/auth/src/password.js`), minimum 10 characters with letters and numbers.
- **Access Tokens:** Short-lived HS256 JWTs (`ACCESS_TOKEN_TTL_SECONDS=900`, `iss`, `aud`, `sub`, `ver`, `jti`). Every authenticated Gateway call checks live `status`, `role`, and `token_version` via `GET /internal/users/:userId/session-state`.
- **Refresh Tokens:** Stored in an `HttpOnly`, `SameSite` cookie (`ss_refresh_token`) and SHA-256 hashed in MongoDB. `POST /auth/refresh` uses an atomic compare-and-set (`updateOne` requiring `revoked_at: null` and `expires_at > now`). Any replay of a consumed token revokes the entire `family_id`.
- **CSRF Defenses:** Refresh and logout routes validate `Sec-Fetch-Site !== "cross-site"`, `Origin`/`Referer` allowlists, `application/json` / `X-Requested-With: XMLHttpRequest`, and reject non-JSON payloads with HTTP `415`.
- **IDOR Protection:** Normal users are locked to their own `req.actor.userId` server-side; accessing another user's `prediction_id` returns `404`.

---

## 11. API Documentation

All public browser requests go through the **API Gateway** (`http://127.0.0.1:8080`):

### Public & Health Endpoints
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Sanitized liveness & dataset summary |
| `GET` | `/api/ready` | Public | Downstream readiness (`ml`, `auth`, `history`) |
| `GET` | `/api/dashboard` | Public / Role-aware | Guest KPIs, User personal stats, or Admin full ML dashboard |
| `GET` | `/api/features?mode=early\|midterm` | Public | Dynamic form feature schema |
| `POST` | `/api/predict` | Public / Authenticated | Runs Early or Mid-Term ML prediction; persists if signed in |

### Authentication & Profile Endpoints (`/api/auth/*` and `/auth/*`)
| Method | Path | Access | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Creates standard `user` account and sets refresh cookie |
| `POST` | `/api/auth/login` | Public | Authenticates user, returns access token, sets refresh cookie |
| `POST` | `/api/auth/refresh` | Refresh Cookie + CSRF | Atomically rotates refresh token and issues new access token |
| `POST` | `/api/auth/logout` | Refresh Cookie + CSRF | Revokes refresh token family and clears cookie |
| `GET` | `/api/auth/me` | Authenticated | Returns current user profile |
| `POST` | `/api/auth/change-password` | Authenticated | Updates password, increments `token_version`, revokes sessions |

### Prediction History Endpoints
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/predictions/stats` | Authenticated | Aggregated prediction statistics (scoped to user unless Admin) |
| `GET` | `/api/predictions/history` | Authenticated | Paginated, filterable, sortable prediction list |
| `GET` | `/api/predictions/history/:predictionId` | Authenticated (Owner/Admin) | Single prediction record detail |
| `DELETE` | `/api/predictions/history/:predictionId` | Authenticated (Owner/Admin) | Deletes prediction record |

### Admin-Only Endpoints
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/admin/users` | Admin | List/search/filter user accounts |
| `PATCH` | `/api/admin/users/:id/role` | Admin | Promote/demote user role (self-demotion blocked) |
| `PATCH` | `/api/admin/users/:id/status` | Admin | Enable/disable user account (self-disable blocked) |
| `GET` | `/api/admin/system-health` | Admin | Microservice, MongoDB, and ML model status |
| `GET` | `/api/database/status` | Admin | History MongoDB connection status (`?reconnect=true`) |
| `GET` | `/api/dataset/overview` | Admin | Dataset schema and summary |
| `GET` | `/api/dataset/preview` | Admin | Paginated dataset preview (`G1`, `G2`, `G3` excluded) |
| `GET` | `/api/models/metrics` & `/api/models/comparison` | Admin | 80/20 test-split comparison across 4 Early models |
| `GET` | `/api/models/:modelName/evaluation` | Admin | Confusion matrix, ROC curve, and classification report |
| `GET` | `/api/feature-importance/:modelName` | Admin | Permutation feature importance |
| `GET` | `/api/concepts` | Admin | Educational ML concepts |

---

## 12. Prerequisites & Installation Requirements

- **Node.js:** `>= 24.0.0`
- **pnpm:** `12.6.0` (`npm install -g pnpm@12.6.0`)
- **Python:** `3.12`
- **MongoDB:** MongoDB Atlas cluster (`mongodb+srv://...`) or local MongoDB `7.0+`
- **Docker Desktop / Docker Engine:** Optional, required only for Docker Compose deployment

---

## 13. Environment Variables

Copy each `.env.example` template to `.env` in its directory (never commit `.env` files):

| Template | Target | Owner |
|---|---|---|
| `.env.example` | `.env` | ML FastAPI Service |
| `services/auth/.env.example` | `services/auth/.env` | Auth Service |
| `services/history/.env.example` | `services/history/.env` | History Service |
| `services/gateway/.env.example` | `services/gateway/.env` | API Gateway |
| `frontend/.env.example` | `frontend/.env` | Frontend |

Key variables by name and purpose (see [PRODUCTION_ENVIRONMENT.md](PRODUCTION_ENVIRONMENT.md) for full production rules):
- `MONGODB_URI`, `MONGODB_DATABASE`: MongoDB connection string and database name (`student_success_predictor`).
- `JWT_ACCESS_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`: Must match identically between `services/auth` and `services/gateway` (`JWT_ACCESS_SECRET` >= 32 chars in production).
- `INTERNAL_SERVICE_SECRET`: Shared secret (`>= 16` chars in production) that must match across `.env`, `services/auth/.env`, `services/history/.env`, and `services/gateway/.env`.
- `ML_PURE_INFERENCE`: Set `true` in `.env` when running behind API Gateway.
- `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`: Token lifetimes (`900` seconds, `14` days).
- `COOKIE_SECURE`, `COOKIE_SAMESITE`, `CORS_ALLOWED_ORIGINS`, `CORS_ORIGINS`, `TRUST_PROXY`: Cookie and CORS transport security settings.
- `AUTH_PORT`, `HISTORY_PORT`, `GATEWAY_PORT`, `AUTH_SERVICE_URL`, `ML_SERVICE_URL`, `HISTORY_SERVICE_URL`: Service bind ports and internal URLs.
- `VITE_API_URL`: Public URL of API Gateway (`http://127.0.0.1:8080` in dev, `/` behind Nginx in Docker). Never place secrets in `frontend/.env`.

---

## 14. Local Development Setup & Running the Application

All commands below assume working directory `student_success_ml_app/`.

### Installation Commands

```powershell
# 1. Python virtual environment & packages
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r backend\requirements.txt

# 2. Node.js services & frontend
pnpm --dir services/auth install --frozen-lockfile
pnpm --dir services/history install --frozen-lockfile
pnpm --dir services/gateway install --frozen-lockfile
pnpm --dir frontend install --frozen-lockfile
```

### Copy Environment Templates

```powershell
Copy-Item .env.example .env
Copy-Item services\auth\.env.example services\auth\.env
Copy-Item services\history\.env.example services\history\.env
Copy-Item services\gateway\.env.example services\gateway\.env
Copy-Item frontend\.env.example frontend\.env
```

### Seed an Initial Admin Account (Optional, One-Time)

```powershell
$env:ADMIN_BOOTSTRAP_EMAIL="admin@school.edu"
$env:ADMIN_BOOTSTRAP_PASSWORD="StrongAdminPassword123!"
$env:ADMIN_BOOTSTRAP_NAME="Platform Admin"
pnpm --dir services/auth run seed:admin
```

### Running All Services (5 Separate Terminals)

1. **ML FastAPI Service (`:8000`):**
   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
   ```
2. **Auth Service (`:4001`):**
   ```powershell
   pnpm --dir services/auth start
   ```
3. **Prediction History Service (`:4002`):**
   ```powershell
   pnpm --dir services/history start
   ```
4. **API Gateway (`:8080`):**
   ```powershell
   pnpm --dir services/gateway start
   ```
5. **React + Vite Frontend (`:5173`):**
   ```powershell
   pnpm --dir frontend dev -- --host 127.0.0.1 --port 5173
   ```

Open `http://127.0.0.1:5173/` in your browser.

### Optional Utility Scripts
- **Legacy Streamlit App:** `.\.venv\Scripts\python.exe -m streamlit run app.py`
- **Legacy History Backfill:** `pnpm --dir services/history run migrate:legacy`
- **Import Original Dataset to MongoDB:** `.\.venv\Scripts\python.exe scripts\import_dataset_to_mongodb.py --dry-run` (omit `--dry-run` to write)

---

## 15. Docker Setup

Production container orchestration is defined in [docker-compose.yml](docker-compose.yml). See [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) for full details.

```powershell
Copy-Item .env.production.example .env.production
# Fill in MONGODB_URI, JWT_ACCESS_SECRET, INTERNAL_SERVICE_SECRET, PUBLIC_APP_ORIGIN

docker compose --env-file .env.production build
docker compose --env-file .env.production up -d
```

For a disposable local MongoDB container instead of Atlas, set `MONGODB_URI=mongodb://mongodb:27017/student_success_predictor` in `.env.production` and run:

```powershell
docker compose --profile local-db --env-file .env.production up -d
```

---

## 16. Testing Instructions

```powershell
# Python / ML / FastAPI / MongoDB / Streamlit test suite
$env:MPLBACKEND="Agg"
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m pytest -v

# Node.js microservices test suites
pnpm --dir services/auth test
pnpm --dir services/gateway test
pnpm --dir services/history test

# Frontend security unit tests, production build, and dependency audits
pnpm --dir frontend test
pnpm --dir frontend build
pnpm --dir frontend audit
pnpm --dir services/auth audit
pnpm --dir services/gateway audit
pnpm --dir services/history audit
```

---

## 17. CI/CD Workflow

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs 6 automated jobs on pushes and pull requests to `main`:
1. **`python-ml`:** Python `3.12`, installs `requirements.txt` + `backend/requirements.txt` + `pytest`, runs `python -m pytest -v`.
2. **`auth-service`:** Node `24` + `pnpm@12.6.0`, `--frozen-lockfile`, `test`, `audit`.
3. **`gateway-service`:** Installs `auth`, `history`, `gateway` with `--frozen-lockfile`, runs `gateway` `test` and `audit`.
4. **`history-service`:** `--frozen-lockfile`, `test`, `audit`.
5. **`frontend`:** `--frozen-lockfile`, `test`, `build`, `audit`.
6. **`docker-validation`:** Validates `docker compose --profile local-db config --quiet` and `docker compose build`.

---

## 18. Security Considerations

- Never commit `.env`, `.env.production`, or real `MONGODB_URI` / `JWT_ACCESS_SECRET` / `INTERNAL_SERVICE_SECRET` values.
- Production startup fails closed if secrets are missing, placeholder-like, or weak, if `COOKIE_SECURE=false`, or if `MONGODB_URI` points to `localhost` in production mode.
- Always terminate TLS (`HTTPS`) in front of the Nginx `frontend` container in production deployments.

---

## 19. Troubleshooting

- **Port `8080` `EACCES` on Windows:** If Windows/Hyper-V reserves port `8080`, set `GATEWAY_PORT=8081` for Gateway and `VITE_API_URL=http://127.0.0.1:8081` in `frontend/.env`.
- **`ModuleNotFoundError: No module named 'src'` when running `pytest`:** Use `python -m pytest -v` (or ensure `pytest.ini` with `pythonpath = .` is present at the repository root).
- **MongoDB Atlas connection errors:** Verify your IP is allowed in MongoDB Atlas **Network Access** and that `MONGODB_URI` is set in both `services/auth/.env` and `services/history/.env`.
- **Frontend shows "Service Offline":** Confirm all 4 backend services (`8000`, `4001`, `4002`, `8080`) are running and `INTERNAL_SERVICE_SECRET` matches across all services.

---

## 20. Future Improvements (Planned)

- Automated browser E2E tests (e.g., Playwright) covering full UI flows.
- Route-based code splitting (`React.lazy` / Rolldown `codeSplitting`) to reduce initial frontend bundle size.
- Dedicated ESLint/Prettier configuration and automated formatting checks in CI.
- Adding an explicit open-source `LICENSE` file.

---

## 21. Contributing Guidelines

1. Branch from `main` with a descriptive branch name.
2. Keep changes scoped and preserve anti-leakage rules (`G1`, `G2`, `G3` isolation) and security controls.
3. Run all Python, Node.js, and frontend tests plus `pnpm audit` before opening a pull request.
4. Never commit `.env` files, credentials, or temporary debug artifacts.

---

## 22. License

No `LICENSE` file is currently included in this repository. All rights remain with the repository author unless a license is added.

---

## 23. Author / Project Maintainer

- **Omar Mechergui** — [@omarmechergui](https://github.com/omarmechergui)
