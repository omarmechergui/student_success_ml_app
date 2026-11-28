# Student Success Predictor — Four-Service ML & Auth Platform

A full-stack **React (JSX) + API Gateway + Auth Service + FastAPI ML Service + Prediction History Service + MongoDB** application for predicting student academic success (`G3 >= 10`) or failure risk (`G3 < 10`) without data leakage, backed by the verified 395-student dataset (`student_data_original.csv`). The legacy Streamlit app (`app.py`) is also preserved.

---

## Architecture

| Component | Stack | Port | Responsibility |
| --- | --- | --- | --- |
| **Frontend** | React 18 (JSX), Vite, Tailwind CSS v4, React Router v7 (`7.18.7`), Recharts | `5173` (dev) / `8080` (Nginx) | Role-aware UI (Guest, User, Admin). Communicates exclusively with API Gateway via `VITE_API_URL`. Keeps access tokens in memory only with cross-tab refresh sync. |
| **API Gateway** | Node.js / Express | `8080` | Single public entry point. Enforces CORS, Helmet security headers, rate limits, JSON validation, spoofed internal-header stripping, JWT verification, live Auth session-state checks, RBAC, and orchestration. |
| **Authentication Service** | Node.js / Express + MongoDB | `4001` | Owns `users` and `refresh_tokens` collections. Handles Argon2id hashing, registration (`role: "user"` hardcoded), login lockouts, JWT access-token issuance, atomic refresh-token rotation, CSRF validation, and admin user management. |
| **ML FastAPI Service** | Python FastAPI + Scikit-learn | `8000` | Authoritative ML inference, feature schema validation, dataset analytics, and model evaluations from `student_data_original.csv` and `models/midterm_pipeline.joblib`. |
| **Prediction History Service** | Node.js / Express + MongoDB | `4002` | Owns `prediction_history` collection. Enforces server-side `user_id` ownership / IDOR protection, filtering, pagination, and stats aggregation. |

### MongoDB Responsibilities & Service Communication

- **MongoDB (`student_success_predictor`)**:
  - **Auth Service** manages `users` (accounts, Argon2id hashes, roles, status, `token_version`, lockout counters) and `refresh_tokens` (SHA-256 token hashes, `family_id`, `revoked_at`, `replaced_by_token_id`, TTL index on `expires_at`).
  - **Prediction History Service** manages `prediction_history` (persisted predictions scoped by `user_id` and `owner_type`).
  - **ML Service** runs in pure inference mode (`ML_PURE_INFERENCE=true`) behind the API Gateway so History Service exclusively owns `prediction_history` persistence.
- **Service-to-Service Communication**:
  - External clients never call Auth, History, or ML directly.
  - API Gateway strips client-supplied `x-internal-service-token`, `x-actor-id`, `x-actor-role`, and `x-correlation-id`, verifies Bearer JWTs (except cookie-authenticated `POST` `/api/auth/refresh`, `/auth/refresh`, `/api/auth/logout`, `/auth/logout`), validates live account status/role/`token_version` via `GET /internal/users/:userId/session-state`, and attaches `x-internal-service-token` plus verified actor headers downstream.
  - Auth, History, and ML (when `INTERNAL_SERVICE_SECRET` or `ML_PURE_INFERENCE=true` is configured) fail closed (`403`/`503`) if `x-internal-service-token` is missing or invalid.

---

## Project Structure

```text
student_success_ml_app/
├── .github/workflows/ci.yml   # Automated CI for Python/ML, Auth, Gateway, History, Frontend
├── backend/                   # ML FastAPI Service (port 8000) & requirements.txt
├── frontend/                  # React + Vite JSX SPA (port 5173) & security tests
├── models/                    # Persisted Phase 8 Mid-Term Logistic Regression joblib & metadata
├── services/
│   ├── auth/                  # Authentication Service (port 4001)
│   ├── gateway/               # API Gateway (port 8080)
│   └── history/               # Prediction History Service (port 4002)
├── src/                       # Core Scikit-learn data_loader, preprocessing, train, evaluate, predict
├── tests/                     # Pytest suites (ML pipeline, audit, Phase 8, FastAPI, MongoDB)
├── student_data_original.csv  # Authoritative 395 x 33 dataset
└── app.py                     # Legacy Streamlit application (preserved)
```

---

## Environment Configuration

Copy each `.env.example` to `.env` in its own service directory before starting services locally (never commit real `.env` files):

| Template | Target `.env` | Owning Service |
| --- | --- | --- |
| `.env.example` | `.env` | ML FastAPI Service (port 8000) |
| `services/auth/.env.example` | `services/auth/.env` | Auth Service (port 4001) |
| `services/history/.env.example` | `services/history/.env` | Prediction History Service (port 4002) |
| `services/gateway/.env.example` | `services/gateway/.env` | API Gateway (port 8080) |
| `frontend/.env.example` | `frontend/.env` | Frontend Vite app (port 5173) |

### Variables That Must Match Across Services

1. **`JWT_ACCESS_SECRET`**, **`JWT_ISSUER`**, **`JWT_AUDIENCE`**:
   - Must match identically between `services/auth/.env` and `services/gateway/.env`.
   - In production (`NODE_ENV=production`), `JWT_ACCESS_SECRET` must be at least 32 characters (generate a random 64-byte hex/base64 secret; do not use dev placeholders).
2. **`INTERNAL_SERVICE_SECRET`**:
   - Must match identically across `.env`, `services/auth/.env`, `services/history/.env`, and `services/gateway/.env`.
   - In production (`NODE_ENV=production`), must be at least 16 characters.
   - Set `ML_PURE_INFERENCE=true` in root `.env` when running behind API Gateway.
3. **MongoDB Atlas (`MONGODB_URI`, `MONGODB_DATABASE`)**:
   - Configure `MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-url>/?retryWrites=true&w=majority&appName=StudentSuccessPredictor` and `MONGODB_DATABASE=student_success_predictor` in `services/auth/.env` and `services/history/.env` (and root `.env` only if running standalone without `ML_PURE_INFERENCE=true`).
   - In MongoDB Atlas, create a database user with `readWrite` access and allow your application IP under **Network Access**.
4. **Frontend API Gateway URL (`frontend/.env`)**:
   - Set `VITE_API_URL=http://127.0.0.1:8080` so the browser communicates only with the API Gateway (never put database URIs or backend secrets in `frontend/.env`).
5. **Production Cookie & HTTPS Requirements**:
   - Always terminate TLS/HTTPS in front of the Gateway and Frontend in production.
   - Set `COOKIE_SECURE=true` in `services/auth/.env` (defaults to `true` when `NODE_ENV=production`).
   - Set `COOKIE_SAMESITE=lax` for same-site deployments, or `COOKIE_SAMESITE=none` (with `COOKIE_SECURE=true`) if Frontend and Gateway are hosted on separate HTTPS origins.
   - Set `CORS_ORIGINS` (`services/gateway/.env`) and `CORS_ALLOWED_ORIGINS` (`services/auth/.env`) to your exact production frontend origin(s).

---

## Local Development Setup (Windows PowerShell)

All commands below assume your working directory is `student_success_ml_app/` unless noted otherwise.

### 1. Python Virtual Environment & Dependencies

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r backend\requirements.txt
```

### 2. Install Node.js Dependencies (pnpm)

```powershell
pnpm --dir services/auth install
pnpm --dir services/history install
pnpm --dir services/gateway install
pnpm --dir frontend install
```

*(Optional one-time admin bootstrap after configuring `services/auth/.env` with `MONGODB_URI`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, `ADMIN_BOOTSTRAP_NAME`: `pnpm --dir services/auth seed:admin`.)*

### 3. Start All Five Processes (Separate PowerShell Terminals)

**Terminal 1 — ML FastAPI Service (port 8000):**
```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Authentication Service (port 4001):**
```powershell
pnpm --dir services/auth start
```

**Terminal 3 — Prediction History Service (port 4002):**
```powershell
pnpm --dir services/history start
```

**Terminal 4 — API Gateway (port 8080):**
```powershell
pnpm --dir services/gateway start
```

**Terminal 5 — React + Vite Frontend (port 5173):**
```powershell
pnpm --dir frontend dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/` in your browser.

### 4. Running Tests & Building the Frontend

```powershell
# Python / ML / FastAPI test suite
$env:MPLBACKEND="Agg"; .\.venv\Scripts\python.exe -m pytest -v

# Node.js service test suites
pnpm --dir services/auth test
pnpm --dir services/gateway test
pnpm --dir services/history test

# Frontend security unit tests & production bundle
pnpm --dir frontend test
pnpm --dir frontend build
```

---

## Security & Role Model

### Roles & Permissions

- **Guest (unauthenticated)**:
  - Allowed: public health summary (`GET /api/health`), sanitized public KPIs (`GET /api/dashboard`), prediction form schema (`GET /api/features`), and non-persisted predictions (`POST /api/predict` returns `persisted: false`, `persistence_status: "guest_not_persisted"`).
  - Denied (`401`): personal prediction history, profile/auth endpoints, admin routes, dataset explorer, model comparisons/evaluations, feature importance, and learning center analytics.
- **Normal User (`role: "user"`)**:
  - Public registration (`POST /api/auth/register`) always assigns `role: "user"` and rejects client-supplied `role`, `status`, `user_id`, or `token_version`.
  - Allowed: all Guest features plus persisted predictions saved under their own `user_id`, personal prediction stats/history/detail/delete, `GET /api/auth/me`, and `POST /api/auth/change-password`.
  - Denied (`403`): admin user management, system health topology, database status, dataset explorer, model comparisons/evaluations, and feature importance.
- **Administrator (`role: "admin"`)**:
  - Must be provisioned out-of-band (e.g., `pnpm --dir services/auth seed:admin` or role promotion by an existing admin).
  - Allowed: all user features plus global prediction history/stats, `GET /api/admin/users`, `PATCH /api/admin/users/:id/role`, `PATCH /api/admin/users/:id/status`, `GET /api/admin/system-health`, `GET /api/database/status`, and advanced ML/dataset analytics. Cannot self-demote or self-disable.

### Session, Token & CSRF Protections

- **JWT Access Tokens**: Short-lived (`ACCESS_TOKEN_TTL_SECONDS=900`, HS256, `iss`/`aud`/`sub`/`ver`/`jti`), stored only in React memory (`AuthContext`), never in `localStorage`. On every authenticated Gateway request, Gateway verifies both the JWT signature and live user state (`status`, `role`, `token_version`) against Auth Service (`GET /internal/users/:userId/session-state`). Password changes, role changes, and account disabling immediately increment `token_version` and revoke active refresh tokens.
- **HttpOnly Refresh Cookies (`ss_refresh_token`)**: Stored as SHA-256 hashes in MongoDB `refresh_tokens`. Refresh (`POST /api/auth/refresh`) and logout (`POST /api/auth/logout`) authenticate via the HttpOnly cookie without depending on an active or unexpired Bearer access token; the frontend explicitly omits the `Authorization` header on refresh/logout and enforces single-flight refresh locking.
- **Atomic Rotation, Concurrency Policy & Reuse Detection**: `POST /auth/refresh` consumes the presented refresh token using an atomic compare-and-set (`updateOne` matching `token_id`, `token_hash`, `revoked_at: null`, and `expires_at > now`) before issuing a successor. Only one request can transition a token from unrevoked to consumed. If a concurrent or replayed request fails the atomic check because `revoked_at` is already set, Auth Service revokes the entire `family_id`, clears the cookie, and returns HTTP `401` (requiring the user to sign in again). If successor persistence fails after consumption, the old token remains permanently revoked to prevent replay.
- **CSRF & Transport Controls**: Cookie-using endpoints enforce `Sec-Fetch-Site !== "cross-site"`, `Origin` / `Referer` allowlists (`CORS_ALLOWED_ORIGINS`), `X-Requested-With: XMLHttpRequest` or `application/json` intent, and Gateway `415` rejection of non-JSON content types such as `application/x-www-form-urlencoded`.
- **Prediction Ownership & IDOR Protection**: History Service scopes `user` queries, stats, single-record reads, and deletes strictly by `req.actor.userId` (injected by the Gateway after stripping client headers) and returns `404` when a user attempts to access another user's record.

### Production Deployment & Environment Guides

- **[PRODUCTION_ENVIRONMENT.md](PRODUCTION_ENVIRONMENT.md)** — Complete environment variable audit, secret generation, fail-closed startup rules, and Atlas verification procedure.
- **[PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md)** — Containerized Docker Compose deployment, Nginx HTTPS reverse proxy, health/readiness checks, backup/restore, rollback, and release checklist.
- **[FINAL_SECURITY_AND_PRODUCTION_READINESS_REPORT.md](FINAL_SECURITY_AND_PRODUCTION_READINESS_REPORT.md)** — Release Candidate verification report and `CONDITIONAL GO` assessment.

---

## Anti-Data Leakage & ML Integrity

- **Target Creation**: `Success = 1 if G3 >= 10 else 0`.
- **Early Prediction**: Excludes `G1`, `G2`, and `G3` (`RandomForestClassifier(n_estimators=200, max_depth=8)`, decision threshold `P(Failure) >= 0.30`).
- **Mid-Term Prediction**: Uses `G1` + 30 early features via `models/midterm_pipeline.joblib` (`LogReg_L2_C0.3_Bal`, decision threshold `P(Failure) >= 0.50`), with `G2` and `G3` excluded.
- **Dataset Authority**: `student_data_original.csv` (`395 x 33`) remains the authoritative ML training and evaluation dataset; MongoDB stores user accounts and prediction history, never replacement training data.
- **Verification Scope Note**: Automated unit/integration tests verify Node services and Gateway orchestration using isolated in-memory stores and verify Python ML/FastAPI using offline/mocked MongoDB states. Live MongoDB Atlas cluster connectivity requires valid Atlas credentials in local `.env` files and is not exercised by offline CI runs.
