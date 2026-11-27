# Hybrid Microservices & RBAC Architecture Plan — Student Success Predictor

**Project Root:** `C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app`  
**Audit Date:** 2026-11-27  
**Baseline Git Commit:** `a173be8` (`feat: integrate MongoDB backend and frontend`)  
**Audit Mode:** Strictly Read-Only Planning Document (zero code, dependency, ML, or database modifications performed)

---

## 1. Current Architecture Findings

### 1.1 Working Tree & Git Status
- `git status --short` inside `student_success_ml_app` shows a **clean working tree** on commit `a173be8` (0 modified tracked files, 0 untracked files prior to creating this plan).
- Parent directory `C:\Users\USER\Desktop\ml_miadmin\` is not a git repository and contains the shared Python 3.12 virtual environment (`.venv/`) and workspace [.gitignore](file:///c:/Users/USER/Desktop/ml_miadmin/.gitignore).
- Inside `student_success_ml_app/`:
  - `.env` does **not** exist yet (MongoDB Atlas credentials have not been configured).
  - `.env.example` contains placeholders only (`MONGODB_URI=`, `MONGODB_DATABASE=student_success_predictor`, `MONGODB_SERVER_SELECTION_TIMEOUT_MS=3000`, `MONGODB_CONNECT_TIMEOUT_MS=3000`).
  - `frontend/.env` contains only `VITE_API_URL=http://127.0.0.1:8000` (no database or auth secrets).
  - `.gitignore` excludes `.env`, `.env.*` (preserving `!.env.example`), `.venv/`, `__pycache__/`, `.pytest_cache/`, `node_modules/`, `dist/`, `.vite/`, `.pnpm-store/`, and `.streamlit/secrets.toml`.

### 1.2 Current Monolithic Runtime & Coupling
- **Frontend SPA (`frontend/`):** React 18 (`.jsx` / `.js` only — no TypeScript), Vite, `pnpm`, Tailwind CSS v4, React Router v6, Recharts, Lucide React; 8 client routes (`/`, `/models`, `/predict`, `/history`, `/evaluation`, `/dataset`, `/feature-importance`, `/learn`) communicating through [frontend/src/services/api.js](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/services/api.js).
- **Backend Layered Monolith (`backend/`):**
  - [backend/main.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/backend/main.py) (`230` lines): Single FastAPI app exposing 16 `/api/*` endpoints with CORS restricted to localhost/127.0.0.1 Vite origins (`5173`, `4173`) and no authentication or authorization layer.
  - [backend/service.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/backend/service.py) (`740` lines): `MLBackendState` mixes **ML inference/analytics** (`src/` modules, `student_data_original.csv`, `models/midterm_pipeline.joblib`) with **MongoDB calls** (`self.db.save_prediction`, `self.db.get_prediction_stats`, `self.db.list_predictions`, etc.).
  - [backend/database.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/backend/database.py) (`754` lines): `MongoDatabaseManager` manages `prediction_history` CRUD/stats, `dataset_metadata` sync (SHA-256 fingerprint), NoSQL injection guards (`$`, `.`, scalar validation), canonical serialization, and non-blocking prediction resilience (`persisted=False` when offline/unconfigured).
- **Legacy UI (`app.py`):** Streamlit app still present and covered by existing regression tests (`test_ui_app.py`, `test_phase8.py`).

### 1.3 Key Structural Coupled Points to Decouple
1. `MLBackendState.predict()` directly performs `self.db.save_prediction(...)`. In the microservices split, the **ML Service** should compute predictions purely in Python, while the **API Gateway** conditionally delegates persistence to the **Prediction History Service** (preserving identical external API behavior and non-blocking resilience).
2. `MLBackendState.get_dashboard_data()` combines static CSV cohort KPIs (`395` rows) with `self.db.get_prediction_stats()`. In the split, **API Gateway** will compose CSV analytics from **ML Service** with user/admin-scoped history stats from **Prediction History Service**.
3. `prediction_history` currently has no `user_id` ownership field; all callers share global access to `/api/predictions/*`.

---

## 2. Existing Endpoint Inventory

All 16 currently implemented REST routes in [backend/main.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/backend/main.py):

| Method | Path | Handler | Responsibility | Current Dependencies | Target Destination Service | Target Access Policy |
|---|---|---|---|---|---|---|
| `GET` | `/api/health` | `api_health` | Backend liveness, dataset summary (`395x33`), model availability, DB status | `MLBackendState`, `MongoDatabaseManager` | **API Gateway** (aggregates downstream `/health` checks) | **Public / Guest** (sanitized summary only) |
| `GET` | `/api/database/status` | `api_database_status` | Safe DB connection/index status + `dataset_metadata` & optional reconnect | `MongoDatabaseManager`, `dataset_metadata` | **API Gateway -> Admin / Ops** (internal aggregation of History/Auth DB status; `dataset_metadata` stays safe/internal) | **Admin-Only** (or sanitized boolean inside `/api/health`; avoid exposing infra topology to public/guests) |
| `GET` | `/api/dashboard` | `api_dashboard` | Static cohort KPIs, 80/20 model comparison overview, study/failure insights + `prediction_history` summary | `MLBackendState` (CSV) + `MongoDatabaseManager` (`prediction_history`) | **API Gateway** composing **ML Service** + scoped **Prediction History Service** | **Public / Guest** for CSV & ML metrics; **User/Admin** additionally receive scoped `prediction_history` stats |
| `GET` | `/api/dataset/overview` | `api_dataset_overview` | Dataset counts, missing/duplicate stats, leakage list, column dictionary | `src.data_loader` | **ML Service** | **Public / Guest** |
| `GET` | `/api/dataset/preview` | `api_dataset_preview` | Paginated, filtered (`Passed`/`Failed`), searchable preview without `G1/G2/G3` | `raw_df`, `df_with_target` | **ML Service** | **Public / Guest** |
| `GET` | `/api/models/metrics` | `api_models_metrics` | Held-out 80/20 comparison metrics (alias of `/comparison`) | `eval_results`, `MODEL_CATALOG` | **ML Service** | **Public / Guest** |
| `GET` | `/api/models/comparison` | `api_models_comparison` | Held-out split metadata + 4 baseline model comparison rows | `eval_results`, `MODEL_CATALOG` | **ML Service** | **Public / Guest** |
| `GET` | `/api/models/{model_name}/evaluation` | `api_model_evaluation` | Confusion matrix, ROC curve, Recall/Precision/F1/ROC-AUC (4 Early + Mid-Term Nested CV) | `eval_results`, `midterm_meta` | **ML Service** | **Public / Guest** |
| `GET` | `/api/features` | `api_features` | Dynamic feature input schema for `mode=early` (30) or `mode=midterm` (31) | `src.predict.build_feature_schema` | **ML Service** | **Public / Guest** |
| `POST` | `/api/predict` | `api_predict` | Input validation, ML inference, explanation factors + non-blocking DB persistence | `MLBackendState` + `MongoDatabaseManager` | **API Gateway** -> **ML Service** (+ **Prediction History Service** if authenticated) | **Public / Guest-Accessible** for inference; **User/Admin** persist to personal history (Guests ephemeral by default) |
| `GET` | `/api/predictions/stats` | `api_prediction_stats` | Saved prediction totals, pass/fail counts, by-model & daily trends | `prediction_history` | **Prediction History Service** | **Authenticated User (own records) / Admin (global or filtered)** |
| `GET` | `/api/predictions/history` | `api_prediction_history` | Paginated, sorted, searched, filtered (`mode`, `model_name`, `predicted_class`, dates) history | `prediction_history` | **Prediction History Service** | **Authenticated User (own `user_id` enforced) / Admin (all or `user_id`-filtered)** |
| `GET` | `/api/predictions/history/{prediction_id}` | `api_prediction_detail` | Single saved prediction detail + input features by `pred_...` or `ObjectId` | `prediction_history` | **Prediction History Service** | **Authenticated Owner (`user_id` check) / Admin** (IDOR-protected) |
| `DELETE` | `/api/predictions/history/{prediction_id}` | `api_prediction_delete` | Delete saved prediction by `pred_...` or `ObjectId` | `prediction_history` | **Prediction History Service** | **Authenticated Owner (`user_id` check) / Admin** (IDOR-protected) |
| `GET` | `/api/feature-importance/{model_name}` | `api_feature_importance` | ROC-AUC Permutation Importance + honest KNN non-native flag | `permutation_importance`, `midterm_meta` | **ML Service** | **Public / Guest** |
| `GET` | `/api/concepts` | `api_concepts` | 20 educational ML concepts | `src.concepts.ML_CONCEPTS` | **ML Service** | **Public / Guest** |

---

## 3. Dependency Map

### 3.1 Existing Python Dependencies
- **ML & Legacy UI ([requirements.txt](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/requirements.txt)):** `streamlit>=1.35.0`, `pandas>=2.1.0`, `numpy>=2.1.0`, `matplotlib>=3.8.0`, `seaborn>=0.13.0`, `scikit-learn>=1.4.0`, `joblib>=1.3.0`.
- **Backend API ([backend/requirements.txt](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/backend/requirements.txt)):** `fastapi>=0.115.0`, `uvicorn>=0.30.0`, `pandas>=2.1.0`, `numpy>=1.26.0`, `scikit-learn>=1.4.0`, `joblib>=1.3.0`, `httpx>=0.27.0`, `pymongo>=4.8.0`, `dnspython>=2.7.0`, `python-dotenv>=1.0.1`.
  - *Post-migration:* **ML Service** only needs FastAPI/Uvicorn + Pandas/NumPy/Scikit-learn/Joblib (and `pymongo` ONLY if `ML Service` continues syncing `dataset_metadata`, or `pymongo` can be removed from `ML Service` if metadata hash sync moves cleanly or stays lightweight).

### 3.2 Existing Frontend Dependencies ([frontend/package.json](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/package.json))
- `react@^18.3.1`, `react-dom@^18.3.1`, `react-router-dom@^6.28.0`, `recharts@^2.15.0`, `lucide-react@^0.475.0`, `vite@^6.1.0`, `tailwindcss@^4.0.0`, `@tailwindcss/vite@^4.0.0`, `@vitejs/plugin-react@^4.3.4`.

### 3.3 Planned Node.js Service Dependencies (Target Architecture — Not Installed Yet)
- **API Gateway:** `express`, `cors`, `helmet`, `express-rate-limit`, `jsonwebtoken` (or `jose`), `cookie-parser`, `dotenv`, HTTP proxy/fetch client (`undici` / `http-proxy-middleware` or native `fetch`).
- **Authentication Service:** `express`, `mongodb` (or `mongoose`), `argon2`, `jsonwebtoken` (or `jose`), `cookie-parser`, `express-rate-limit`, `zod`, `dotenv`.
- **Prediction History Service:** `express`, `mongodb` (native Node driver with explicit schema/sanitization), `zod`, `dotenv`.

---

## 4. Proposed Four-Service Architecture

```text
React + Vite SPA (http://127.0.0.1:5173)
        │  HTTPS / JSON + Authorization Bearer / HttpOnly Refresh Cookie
        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 1. API Gateway — Node.js + Express (Port 8080, public entry point)      │
│    • CORS, Helmet, Request ID, Rate Limiting, JWT Verification, RBAC    │
│    • Orchestrates /api/predict + History save, and /api/dashboard       │
└───────┬──────────────────────────┬──────────────────────────┬───────────┘
        │ Internal Service Trust   │                          │
        ▼ (`x-internal-token` + `x-actor-id` / `x-actor-role`)
┌──────────────────┐     ┌────────────────────┐     ┌─────────────────────┐
│ 2. Auth Service  │     │ 3. ML Service      │     │ 4. History Service  │
│ Node.js + Express│     │ Python + FastAPI   │     │ Node.js + Express   │
│ Port 4001        │     │ Port 8000          │     │ Port 4002           │
└────────┬─────────┘     └─────────┬──────────┘     └──────────┬──────────┘
         │                         │                           │
         ▼                         ▼                           ▼
   MongoDB Atlas              Local CSV + Joblib         MongoDB Atlas
   • users                    • student_data_original    • prediction_history
   • refresh_tokens           • midterm_pipeline.joblib  • (optional audit)
                              • dataset_metadata
```

### Service Specifications

#### 1. API Gateway (`services/gateway` — Node.js + Express)
- **Port:** `8080` (sole backend port exposed to the React SPA via `VITE_API_URL=http://127.0.0.1:8080`).
- **Responsibilities:** Single public edge, CORS enforcement, security headers (`helmet`), correlation IDs, auth & prediction rate limiting, JWT access-token verification (populating `req.actor = { userId, role, isAuthenticated }`, or `{ userId: null, role: "guest", isAuthenticated: false }`), coarse RBAC route guards, cookie/header forwarding for `/auth/*`, composition for `POST /api/predict` (ML inference -> non-blocking History save if authenticated) and `GET /api/dashboard`, and reverse proxying for `/api/models/*`, `/api/dataset/*`, `/api/features`, `/api/feature-importance/*`, `/api/concepts`, `/api/predictions/*`, and `/admin/*`.
- **Environment Variables:** `GATEWAY_PORT=8080`, `CORS_ORIGINS`, `AUTH_SERVICE_URL`, `ML_SERVICE_URL`, `HISTORY_SERVICE_URL`, `JWT_PUBLIC_KEY` (or `JWT_ACCESS_SECRET`), `JWT_ISSUER`, `JWT_AUDIENCE`, `INTERNAL_SERVICE_SECRET`, `REQUEST_TIMEOUT_MS=5000`.
- **Health Checks:** `GET /api/health` (public sanitized aggregate showing Gateway `ok`, ML Service ready/dataset summary, Auth/History service liveness — never leaking URIs or internals) and `GET /internal/health` / `GET /api/admin/system-health` (detailed component status for Admin).
- **Database Ownership:** **None** (stateless edge/orchestrator).

#### 2. Authentication Service (`services/auth` — Node.js + Express)
- **Port:** `4001` (internal-only; reachable via API Gateway).
- **Endpoints:** `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`, `GET /admin/users`, `PATCH /admin/users/:id/role`, `PATCH /admin/users/:id/status`, `GET /health`.
- **Database Ownership:** MongoDB collections `users` and `refresh_tokens`.
- **Environment Variables:** `AUTH_PORT=4001`, `MONGODB_URI`, `MONGODB_DATABASE=student_success_predictor`, `JWT_PRIVATE_KEY` (EdDSA/RS256) or `JWT_ACCESS_SECRET`, `ACCESS_TOKEN_TTL=15m`, `REFRESH_TOKEN_TTL_DAYS=14`, `INTERNAL_SERVICE_SECRET`, `ADMIN_BOOTSTRAP_TOKEN` (disabled once bootstrap completes), `COOKIE_SECURE`, `COOKIE_SAMESITE`.
- **Internal Auth:** Rejects requests lacking valid `x-internal-service-token` (except `/health`); `/admin/*` endpoints independently re-verify `x-actor-role === "admin"`.

#### 3. ML Service (`services/ml` / refactored `backend/` — Python + FastAPI)
- **Port:** `8000` (internal-only post-migration; remains directly testable during migration).
- **Endpoints:** `GET /health`, `GET /api/dashboard/ml-summary` (plus backward-compatible `GET /api/dashboard` during transition), `GET /api/dataset/overview`, `GET /api/dataset/preview`, `GET /api/models/metrics`, `GET /api/models/comparison`, `GET /api/models/{model_name}/evaluation`, `GET /api/features`, `POST /api/predict` (pure inference + reasons only), `GET /api/feature-importance/{model_name}`, `GET /api/concepts`.
- **Dependencies:** Existing `src/*`, `student_data_original.csv`, `models/midterm_pipeline.joblib`, `models/midterm_metadata.json`.
- **Environment Variables:** `ML_PORT=8000`, `INTERNAL_SERVICE_SECRET`, optional `MONGODB_URI` / `MONGODB_DATABASE` (ONLY for `dataset_metadata` SHA-256 sync, or omitted cleanly without affecting inference).
- **Error Handling:** Preserves HTTP `400`, `404`, `422`, `500` domain errors (`InputValidationError`, `ModelNotFoundError`, `DatasetValidationError`).
- **Database Ownership:** Read-only on CSV & Joblib files; optional owner of `dataset_metadata` collection only.

#### 4. Prediction History Service (`services/history` — Node.js + Express + MongoDB)
- **Port:** `4002` (internal-only; reachable via API Gateway).
- **Endpoints:** `POST /internal/predictions` (persist validated record from Gateway), `GET /api/predictions/history`, `GET /api/predictions/history/:predictionId`, `DELETE /api/predictions/history/:predictionId`, `GET /api/predictions/stats`, `GET /health`, `GET /api/database/status`.
- **Database Ownership:** Exclusive owner of MongoDB collection `prediction_history` (plus optional `admin_audit_logs`).
- **Environment Variables:** `HISTORY_PORT=4002`, `MONGODB_URI`, `MONGODB_DATABASE=student_success_predictor`, `MONGODB_SERVER_SELECTION_TIMEOUT_MS=3000`, `INTERNAL_SERVICE_SECRET`.
- **Internal Auth & Trust Boundary:** Every `/api/predictions/*` call requires valid `x-internal-service-token` plus validated `x-actor-id` and `x-actor-role` forwarded by the Gateway. History Service independently enforces ownership (`role === "user"` -> scoped strictly to `user_id === actor.userId`; `role === "guest"` -> `401 Unauthorized`; `role === "admin"` -> global read/delete with optional `?user_id=` filter).

---

## 5. Authentication & Authorization Design

### 5.1 User & Role Model
- **Role Enum:** `"user" | "admin"` stored on user documents (`"guest"` is an unauthenticated anonymous runtime state, never stored as an account role).
- **`users` Collection Schema:**
  - `_id` (`ObjectId`, internal only)
  - `user_id` (`string`, unique UUID `usr_<32hex>`)
  - `email` (`string`, lowercase trimmed, unique index)
  - `display_name` (`string`, 2–80 chars, sanitized)
  - `password_hash` (`string`, Argon2id PHC string — never serialized or returned)
  - `role` (`"user" | "admin"`, default `"user"`)
  - `status` (`"active" | "disabled" | "locked"`, default `"active"`)
  - `token_version` (`integer`, default `1` — incremented on password change, disable, or admin role change to invalidate active sessions cleanly)
  - `failed_login_attempts` (`integer`), `locked_until` (`Date | null`)
  - `created_at`, `updated_at`, `last_login_at` (`Date` UTC)
- **`refresh_tokens` Collection Schema:**
  - `token_id` (`string`, unique UUID), `family_id` (`string`, indexed UUID for reuse detection), `user_id` (`string`, indexed), `token_hash` (`string`, SHA-256 hex digest of raw 32-byte random token — plaintext token never stored), `expires_at` (`Date` UTC, TTL index), `revoked_at` (`Date | null`), `replaced_by_token_id` (`string | null`), `created_at` (`Date` UTC).

### 5.2 Authentication Endpoints
1. **`POST /auth/register`**:
   - Accepts `{ email, password, display_name }` validated via strict allowlist schema (`zod`). Any client-supplied `role`, `status`, `user_id`, or `token_version` field is **rejected (`400`) or stripped** — public registration **always** creates `role: "user"`.
   - Password rules: minimum 10–12 chars (max 128 chars), complexity/common-password check. Hashed with **Argon2id** (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`).
   - Returns `201` with `{ user: { user_id, email, display_name, role: "user" }, access_token, expires_in }` and sets rotated `HttpOnly` refresh cookie (or prompts login if email verification is added later). Generic error on duplicate email or uniform timing when mitigating enumeration.
2. **`POST /auth/login`**:
   - Accepts `{ email, password }`. Verifies account `status === "active"` (disabled/locked returns `403`/`423`) and Argon2id hash. Increments `failed_login_attempts` on mismatch; temporarily locks after repeated failures (e.g., 5–10 attempts).
   - Issues short-lived **JWT Access Token** (`15 min`, claims: `sub: user_id`, `role`, `ver: token_version`, `jti`, `iss`, `aud`, `iat`, `exp`) + sets opaque **Refresh Token** in `HttpOnly; SameSite=Lax; Secure (HTTPS); Path=/auth` cookie + stores SHA-256 hash in `refresh_tokens`.
3. **`POST /auth/refresh`**:
   - Reads refresh cookie, hashes it, looks up matching active row in `refresh_tokens`, checks `user.status === "active"` and `expires_at > now`.
   - **Token Rotation & Reuse Detection:** Marks current token `revoked_at = now`, issues a brand-new refresh token in the same `family_id` (`replaced_by_token_id`), and issues a new 15-min Access Token. If an already-revoked refresh token is replayed, **immediately revokes the entire `family_id`** and returns `401` (protecting against stolen refresh cookies).
4. **`POST /auth/logout`**:
   - Revokes current refresh token family in MongoDB and clears the `HttpOnly` refresh cookie (`200`).
5. **`GET /auth/me`**:
   - Requires valid Access Token. Returns sanitized `{ user_id, email, display_name, role, status, created_at, last_login_at }` (never `password_hash`).
6. **Evaluated Lifecycle & Admin Endpoints**:
   - `POST /auth/change-password` (`user` / `admin`): Verifies `current_password`, updates `password_hash`, increments `token_version`, revokes all user refresh tokens.
   - `GET /admin/users` (`admin` only): Paginated/filtered list of users (`password_hash` omitted).
   - `PATCH /admin/users/:id/role` (`admin` only): Updates `"user"` <-> `"admin"` (prevents self-demotion/last-admin lockout), increments `token_version`, revokes user refresh tokens, writes audit entry.
   - `PATCH /admin/users/:id/status` (`admin` only): Enables/disables user (`"active"` / `"disabled"`), immediately revokes all refresh tokens & bumps `token_version`.

### 5.3 Admin Bootstrap Process
- Public admin signup is **strictly forbidden** (`POST /auth/register` always assigns `"user"`).
- Initial admin creation runs exclusively via an out-of-band **server CLI seed script** (`node services/auth/scripts/seed-admin.js`) using an interactive password prompt or ephemeral env variables (`ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`) cleared immediately after creation — or only executed once if `countDocuments({ role: "admin" }) === 0`. Subsequent admins are promoted only by an existing `admin` via `PATCH /admin/users/:id/role`.

### 5.4 Token Validation, Cookies, CSRF, and Rate Limiting
- **Access Token Storage & CSRF:** Keep short-lived Access Tokens in **React memory** (rehydrated smoothly via `/auth/refresh` on page reload) and transmit in `Authorization: Bearer <token>`. Because Bearer headers are never auto-attached by browsers, `/api/*` endpoints are immune to classic CSRF.
- **Refresh Cookie CSRF Protection:** Since `/auth/refresh` and `/auth/logout` read an `HttpOnly` cookie, defend them with:
  1. `SameSite=Lax` (or `Strict` when SPA and Gateway share exact origin) + `HttpOnly` + `Secure` (production) + `Path=/auth`.
  2. Strict `Origin` / `Referer` header allowlist validation at Gateway + Auth Service on `/auth/refresh` and `/auth/logout` (rejecting mismatched/missing cross-site origins with `403`).
- **Rate Limiting (API Gateway + Auth Service):**
  - `POST /auth/login`: e.g. max 10 requests / 15 min per IP + per-email lockout backoff.
  - `POST /auth/register`: max 5 requests / hour per IP.
  - `POST /auth/refresh` & `/auth/change-password`: max 20 requests / 15 min per IP/user.
  - `POST /api/predict`: separate generous burst rate limit (e.g., 60/min for Guest IP, higher quota for Authenticated Users) to protect ML CPU resources.

---

## 6. Guest, User & Admin Permission Matrix

| Endpoint / Route | Category | Guest | Normal User | Admin | Backend Enforcement Rule |
|---|---|---|---|---|---|
| `GET /api/health` | Public | Allow | Allow | Allow | Sanitized operational status; no secrets/URIs |
| `GET /api/dashboard` | Guest / Mixed | CSV + ML metrics only | CSV + ML + **own** `prediction_history` stats | CSV + ML + **global** `prediction_history` stats | Gateway omits or scopes `prediction_history` by `actor.role` |
| `GET /api/dataset/overview` | Public | Allow | Allow | Allow | Static CSV dictionary (`G1/G2/G3` leakage rules preserved) |
| `GET /api/dataset/preview` | Public | Allow | Allow | Allow | Static CSV preview (`G1/G2/G3` excluded) |
| `GET /api/models/*` & `evaluation` | Public | Allow | Allow | Allow | Static ML model metrics/ROC/CM |
| `GET /api/features` | Public | Allow | Allow | Allow | Early (30) & Mid-Term (31) input schema |
| `GET /api/feature-importance/*` | Public | Allow | Allow | Allow | Permutation importance & KNN non-native flag |
| `GET /api/concepts` | Public | Allow | Allow | Allow | Educational ML cards |
| `POST /api/predict` | Guest / User | Allow (ML inference; **ephemeral, not persisted**) | Allow (ML inference + **persisted** under `user_id`) | Allow (ML inference + **persisted** under `user_id`) | ML runs regardless of DB; History writes only with verified `actor.userId` |
| `GET /api/predictions/stats` | User / Admin | Deny (`401`) | Allow (**own `user_id` only**) | Allow (all or `?user_id=`) | History Service merges `{ user_id: actor.userId }` for `role === "user"` |
| `GET /api/predictions/history` | User / Admin | Deny (`401`) | Allow (**own `user_id` only**) | Allow (all or `?user_id=`) | Server injects `user_id` filter for `user`; ignores client `user_id` param unless `admin` |
| `GET /api/predictions/history/:id` | User / Admin | Deny (`401`) | Allow (**owner only**) | Allow (any record) | Single DB query `{ ...idSelector, user_id }` for `user` (`404`/`403` prevents IDOR) |
| `DELETE /api/predictions/history/:id` | User / Admin | Deny (`401`) | Allow (**owner only**) | Allow (any record) | Single DB delete `{ ...idSelector, user_id }` for `user` |
| `GET /api/database/status` | Admin | Deny (`401`/`403`) | Deny (`403`) | Allow | Gateway + History require `role === "admin"` |
| `POST /auth/register`, `login`, `refresh`, `logout` | Public Auth | Allow | Allow | Allow | Public register strictly sets `role: "user"` |
| `GET /auth/me`, `POST /auth/change-password` | User / Admin | Deny (`401`) | Allow (self only) | Allow (self only) | Access Token `sub` identifies self; never trusts client `user_id` |
| `GET /admin/users`, `PATCH /admin/users/:id/*` | Admin Only | Deny (`401`) | Deny (`403`) | Allow | Gateway checks `role === "admin"` AND Auth Service re-verifies `x-actor-role === "admin"` |

*Frontend React Router guards (`ProtectedRoute`, `AdminRoute`) hide/redirect unauthorized pages cleanly for UX only; every security boundary is enforced independently at the API Gateway and downstream backend services.*

---

## 7. MongoDB Collection Ownership

| Collection | Owning Microservice | Primary Keys / Indexes | Access Pattern |
|---|---|---|---|
| `users` | **Auth Service** | Unique `user_id`, unique `email`, index `role`, `status` | Exclusively read/written by Auth Service |
| `refresh_tokens` | **Auth Service** | Unique `token_id`, unique `token_hash`, index `family_id`, index `user_id`, TTL index `expires_at` | Exclusively read/written by Auth Service |
| `prediction_history` | **Prediction History Service** | Unique `prediction_id`, compound `(user_id, created_at DESC)`, `(user_id, mode, created_at DESC)`, `model_name`, `predicted_class` | Read/written ONLY by Prediction History Service; ML Service has zero access |
| `dataset_metadata` | **ML Service** | Unique `(dataset_name, dataset_hash)`, index `imported_at DESC` | Read/synced by ML Service startup only; never duplicated CSV rows |

---

## 8. Prediction History Ownership Strategy

### 8.1 Current Schema Review
In [backend/database.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/backend/database.py), `prediction_history` stores:
`prediction_id`, `mode`, `prediction_type`, `model_name`, `model_version`, `artifact_id`, `features`, `predicted_class`, `predicted_label`, `prob_success`, `prob_failure`, `threshold_used`, `reasons`, `created_at`. Currently there is **no `user_id` field**.

### 8.2 Proposed Ownership Fields (Future Migration)
- `user_id` (`string | null`): `usr_<32hex>` of authenticated creator (`null` only for pre-auth `legacy_unassigned` records).
- `owner_type` (`"user" | "admin" | "legacy_unassigned"`).
- `created_by_role` (`"user" | "admin"`).

### 8.3 IDOR Prevention & Query Rules
- For `role === "user"`, Prediction History Service **always** constructs Mongo filters using `user_id = req.headers["x-actor-id"]` unconditionally (`findOne({ $and: [idSelector, { user_id }] })`, `deleteOne(...)`). Any query parameter `?user_id=...` supplied by a non-admin is ignored or rejected with `403`.
- Missing or cross-user `prediction_id` lookups return a consistent `404` (avoiding oracle leaks about whether another user owns an ID).
- Admins may list/inspect/delete across users and filter by `user_id`, with actions logged to `admin_audit_logs`.

### 8.4 Guest Prediction Persistence Policy
- **Recommended Policy:** Guests can run Early and Mid-Term predictions cleanly via `POST /api/predict` (preserving existing open product evaluation UX), **without persisting Guest predictions to MongoDB** (`persisted: false`, `persistence_status: "guest_not_persisted"`, explicit UI banner encouraging sign-in to save history).
- **Rationale:** Persisting anonymous predictions creates unowned records vulnerable to accidental sharing across guests on public history endpoints, increases MongoDB Atlas M0 free-tier storage DoS risk from anonymous bots, and mixes anonymous spam into user history statistics.

### 8.5 Legacy Data Migration & Compatibility Risks
- Pre-auth `prediction_history` records have no `user_id`.
- **Safe Strategy:** Backfill existing docs via an idempotent one-time script setting `{ user_id: null, owner_type: "legacy_unassigned" }` (only matching `{ user_id: { $exists: false } }`). Do **not** auto-assign them to the first user who registers; allow **Admins** to view/clean up `legacy_unassigned` records separately from personal histories.

---

## 9. Service Communication & Internal Contracts

### 9.1 Internal Authentication & Header Propagation
- Downstream services (`Auth`, `ML`, `History`) bind to private/internal ports and reject external traffic lacking a valid `x-internal-service-token` (HMAC or shared high-entropy secret, rotated independently of user JWT secrets).
- Gateway validates the user's JWT once and forwards verified immutable context headers:
  - `x-actor-id`: `usr_...` or empty if guest
  - `x-actor-role`: `"admin" | "user" | "guest"`
  - `x-correlation-id`: UUID per request for cross-service tracing

### 9.2 `POST /api/predict` Orchestration Contract
1. **Gateway** authenticates optional Bearer token (`actor = user | admin | guest`), validates payload shape/size.
2. **Gateway -> ML Service (`POST /api/predict`)**: Validates ML schema (`G1` `0..20`, 30 early features, no leakage), computes exact prediction & reasons (`422`/`404` returned immediately without saving).
3. **If ML succeeds (`200`) & `actor.role in ("user", "admin")`**: **Gateway -> Prediction History Service (`POST /internal/predictions`)** with validated ML output + inputs + `user_id: actor.userId` (timeout `2000ms`).
   - If History Service succeeds -> merges `{ prediction_id, created_at, persisted: true, persistence_status: "saved", persistence_message }`.
   - If History Service fails/times out -> returns **exact ML prediction (`200`)** with `{ prediction_id: null, persisted: false, persistence_status: "unavailable" | "error", persistence_message }` (**critical invariant preserved**).
4. **If `actor.role === "guest"`**: Skips History Service and returns exact ML prediction (`200`) with `{ persisted: false, persistence_status: "guest_not_persisted", persistence_message: "Sign in to save predictions to personal history." }`.

---

## 10. Recommended Phased Migration Roadmap

1. **Phase A — Extract Prediction History & Gateway Skeleton (Parity First):** Stand up API Gateway (`8080`) + Prediction History Service (`4002`) in Node/Express mirroring exact current `/api/*` paths; point ML Service (`8000`) to pure ML inference (removing `save_prediction` side effects behind a feature flag or Gateway orchestration) and verify `test_backend_api.py` compatibility.
2. **Phase B — Build Auth Service & DB Collections (`4001`):** Implement `users`, `refresh_tokens`, Argon2id hashing, token rotation, admin bootstrap CLI, rate limits, and unit/security tests (role escalation, token reuse detection).
3. **Phase C — Enforce Gateway JWT & History Ownership (`user_id`):** Enable Gateway JWT middleware + internal headers, add `user_id` ownership enforcement & `legacy_unassigned` migration in Prediction History Service, enforce Guest ephemeral prediction policy & Admin guards.
4. **Phase D — React SPA Integration (JSX Only):** Add Login/Register modal & pages, in-memory token refresh bootstrap, User vs Admin UI routes, and clear Guest `"Sign in to save predictions"` banner.
5. **Phase E — End-to-End Security, Parity & Browser QA:** Test IDOR, privilege escalation, token revocation, ML parity, offline History Service resilience during `POST /api/predict`, and multi-role Browser QA.

---

## 11. Security & Migration Risk Register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **API Breaking Change on `/api/predict` or `/api/dashboard`** | Medium | High | Keep exact response field names; use additive fields (`persisted`, `persistence_status`); run automated contract parity tests against baseline JSON snapshots. |
| **Privilege Escalation via `/auth/register` or Payload Tampering** | High (if unguarded) | Critical | Strictly ignore/reject `role` in register schemas; hardcode `role: "user"`; create Admins only via offline seed CLI or authenticated Admin endpoint. |
| **IDOR on `/api/predictions/history/:id`** | High (if unguarded) | Critical | Never rely on frontend hiding IDs; enforce `user_id === req.actor.userId` directly in Mongo query filters inside History Service. |
| **Stolen / Revoked JWT Reuse (`15m` window) or Disabled Account Delay** | Medium | High | Keep access tokens short (`10–15m`), rotate refresh tokens with reuse-family revocation, and bump `token_version` + check user status on refresh/sensitive actions. |
| **Header Spoofing (`x-actor-role: admin`) Directly Against Downstream Services** | High (if unauthenticated) | Critical | Bind Auth/ML/History to internal network + require `x-internal-service-token` on every downstream endpoint. |
| **Partial Failure During Orchestrated `POST /api/predict`** | Medium | Medium | Wrap History Service call in `try/catch` with `2s` timeout at Gateway; always return exact ML output with accurate `persisted: false` metadata. |
| **Startup Ordering (Gateway Ready Before ML Model Loads / History Connects)** | Medium | Medium | Separate `/health/live` from `/health/ready`; Gateway uses bounded retries and returns `503` cleanly only for affected routes (ML prediction must never require History up). |
| **Split CORS & Env Secret Drift Across 4 Services** | Medium | High | Terminate browser CORS strictly at **API Gateway** only; give each service isolated `.env` + `.env.example` (never expose internal/JWT/Mongo secrets to `frontend/.env`). |
| **Cross-Service Testing Gap** | Medium | Medium | Add contract tests per service, Gateway orchestration tests with down-service fault injection, RBAC/IDOR security suite, and Playwright/Browser E2E tests. |

---

## 12. Test & Acceptance Criteria

### 12.1 Observed Read-Only Baseline (Executed Task 9)
Executed read-only before creating this document on commit `a173be8`:
- **Pytest Command:** `$env:MPLBACKEND="Agg"; .\.venv\Scripts\python.exe -m pytest -v`
  - **Result:** **24 passed, 0 failed** (`4 warnings in 19.80s`):
    - `tests/test_audit.py` (4 passed)
    - `tests/test_backend_api.py` (5 passed)
    - `tests/test_mongodb_integration.py` (3 passed)
    - `tests/test_phase8.py` (5 passed)
    - `tests/test_pipeline.py` (6 passed)
    - `tests/test_ui_app.py` (1 passed)
- **Frontend Build Command:** `Set-Location frontend; pnpm build`
  - **Result:** **Succeeded in `2.46s`** (`2018` modules transformed; `dist/index.html 0.47 kB`, `dist/assets/index-Clh0KxZ3.css 27.26 kB`, `dist/assets/index-ggsIDXe-.js 669.48 kB`).

### 12.2 Acceptance Criteria for Future Migration
1. All 24 existing pytest ML/audit/UI/API checks continue passing (or Gateway equivalents maintain 100% numeric prediction & threshold parity).
2. Unauthenticated Guests cannot access `/api/predictions/history*` or `/admin/*` (`401`), yet can browse public pages and run non-persisted predictions (`200`).
3. Standard Users cannot register as Admin, access `/admin/*` (`403`), or read/delete another User's `prediction_history` (`404`/`403` IDOR blocked).
4. Refresh token reuse revokes the entire token family; disabled accounts cannot refresh or log in.
5. Disconnecting MongoDB or stopping History Service does **not** break `POST /api/predict` ML responses (`persisted: false`).

---

## 13. Protected Files List (Must Remain Unchanged Throughout Migration)

- [src/data_loader.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/src/data_loader.py)
- [src/preprocessing.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/src/preprocessing.py)
- [src/train.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/src/train.py)
- [src/evaluate.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/src/evaluate.py)
- [src/predict.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/src/predict.py)
- [src/concepts.py](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/src/concepts.py)
- [student_data_original.csv](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/student_data_original.csv)
- [models/midterm_pipeline.joblib](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/models/midterm_pipeline.joblib)
- [models/midterm_metadata.json](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/models/midterm_metadata.json)
