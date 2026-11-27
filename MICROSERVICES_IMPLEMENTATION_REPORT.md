# Hybrid Microservices Implementation Report — Student Success Predictor

**Project Root:** `C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app`  
**Implementation Date:** 2026-11-27  
**Baseline Git Commit:** `a173be8` (working changes intentionally uncommitted per instructions; zero pushes performed)

---

## 1. Implemented Architecture & Service Responsibilities

The backend has been cleanly refactored into the approved **four-service Hybrid Microservices Architecture**, while keeping standalone execution and existing tests backward-compatible:

1. **API Gateway (`services/gateway`, Node.js + Express, default port `8080`):**
   - Single public HTTP edge exposed to the React SPA (`VITE_API_URL=http://127.0.0.1:8080`).
   - Enforces `helmet`, strict `cors` (`credentials: true`), JSON body caps, rate limiting on auth & predict routes, strips external spoofed internal headers (`x-internal-service-token`, `x-actor-id`, `x-actor-role`, `x-correlation-id`), verifies JWT access tokens (`resolveActorMiddleware`), enforces coarse RBAC (`requireAuth`, `requireAdmin`), orchestrates `POST /api/predict` (ML inference -> non-blocking History save for authenticated roles only) and `GET /api/dashboard` (CSV/ML analytics + scoped history stats), and proxies ML, Auth, History, and Admin endpoints.
2. **Authentication Service (`services/auth`, Node.js + Express, default port `4001`):**
   - Owns MongoDB `users` and `refresh_tokens` collections.
   - Implements user registration (`role: "user"` strictly forced; client-supplied `role` rejected with `400`), Argon2id password hashing via Node 24 OpenSSL 3.5.8 `crypto.argon2`, brute-force lockout, short-lived JWT access tokens (`900s`), rotated `HttpOnly` refresh cookies with family reuse detection, logout family revocation, `/auth/me`, `/auth/change-password`, protected CLI Admin bootstrap (`scripts/seed-admin.js`), and Admin user/role/status management (`/admin/users*`).
3. **ML Service (`backend/`, Python + FastAPI, port `8000`):**
   - Serves pure Scikit-learn inference, model comparison, held-out & nested-CV evaluations, dynamic feature schemas, dataset overview/preview, permutation importance, and 20 ML concepts.
   - Supports decoupled microservices execution via `ML_PURE_INFERENCE=true` (delegates `prediction_history` persistence exclusively to API Gateway + History Service) and `INTERNAL_SERVICE_SECRET` verification via `hmac.compare_digest` (leaving `/health` and `/api/health` open for liveness).
4. **Prediction History Service (`services/history`, Node.js + Express + MongoDB, default port `4002`):**
   - Exclusive owner of MongoDB `prediction_history` collection and `scripts/backfill-legacy.js` (`legacy_unassigned`).
   - Enforces server-side `user_id` ownership on every query/detail/delete for `role === "user"` (IDOR-safe), blocks guests (`401`), supports search/filters/sorting/pagination/stats, validates `prediction_id` & 24-hex `ObjectId`, prevents NoSQL `$`/`.` injection, and provides global/admin history views plus `/api/database/status`.

---

## 2. Final Project Structure (New & Updated Areas)

```text
student_success_ml_app/
├── .env.example                          # Added ML_PURE_INFERENCE & INTERNAL_SERVICE_SECRET docs
├── backend/                              # Python FastAPI ML Service (port 8000)
│   ├── main.py                           # Added /health alias & INTERNAL_SERVICE_SECRET guard
│   └── service.py                        # Added pure_inference_only mode for decoupled Gateway orchestration
├── services/
│   ├── auth/                             # Node.js + Express Auth Service (port 4001)
│   │   ├── .env.example, package.json, scripts/seed-admin.js
│   │   ├── src/{app.js, config.js, db.js, password.js, server.js, tokens.js}
│   │   └── tests/auth.test.js
│   ├── history/                          # Node.js + Express + MongoDB History Service (port 4002)
│   │   ├── .env.example, package.json, scripts/backfill-legacy.js
│   │   ├── src/{app.js, config.js, db.js, server.js, validation.js}
│   │   └── tests/history.test.js
│   └── gateway/                          # Node.js + Express API Gateway (port 8080)
│       ├── .env.example, package.json
│       ├── src/{app.js, config.js, middleware.js, server.js}
│       └── tests/gateway.test.js
├── frontend/
│   ├── .env, .env.example                # Points VITE_API_URL to API Gateway (http://127.0.0.1:8080)
│   └── src/
│       ├── App.jsx, context/AuthContext.jsx, components/{Layout.jsx, ProtectedRoute.jsx}
│       ├── services/api.js               # In-memory Bearer auth + silent 401 refresh + Auth/Admin APIs
│       └── pages/{LoginPage.jsx, RegisterPage.jsx, AdminUsersPage.jsx, DashboardPage.jsx, PredictionPage.jsx, PredictionHistoryPage.jsx, ...}
└── tests/
    └── test_ml_service_decoupled.py      # Verifies ML Service internal token + pure inference mode
```

---

## 3. Implemented API Endpoints

### Public / Mixed Gateway Routes (`/api/*`)
- `GET /api/health` — Public sanitized health & downstream service status
- `GET /api/dashboard` — Public CSV cohort & model analytics + scoped `prediction_history` (for User/Admin; Guest receives `status: "guest"`)
- `GET /api/dataset/overview`, `GET /api/dataset/preview`, `GET /api/models/metrics`, `GET /api/models/comparison`, `GET /api/models/{model_name}/evaluation`, `GET /api/features`, `GET /api/feature-importance/{model_name}`, `GET /api/concepts` — Public ML routes proxied to FastAPI ML Service
- `POST /api/predict` — Guest-accessible ML inference (`persisted: false, persistence_status: "guest_not_persisted"`); User/Admin ML inference + non-blocking History Service save (`persisted: true/false`)

### Auth & Account Routes (`/api/auth/*` and `/auth/*`)
- `POST /api/auth/register` — Public normal-user signup (always `role: "user"`, rejects `role` injection)
- `POST /api/auth/login` — Argon2id login + JWT access token + `HttpOnly` refresh cookie
- `POST /api/auth/refresh` — Single-use rotated refresh cookie with family reuse revocation
- `POST /api/auth/logout` — Revokes refresh token family & clears cookie
- `GET /api/auth/me` — Live user profile verification (`token_version` & `status` checked)
- `POST /api/auth/change-password` — Argon2id password change + revokes all user sessions

### User & Admin Prediction History Routes
- `GET /api/predictions/stats` — Scoped stats (`user`: own records; `admin`: global or `?user_id=`)
- `GET /api/predictions/history` — Paginated, sorted, searched, filtered history (`user`: forced `user_id`; `admin`: global + `?owner_type=`)
- `GET /api/predictions/history/{prediction_id}` & `DELETE /api/predictions/history/{prediction_id}` — Owner-verified / Admin delete & detail lookup

### Admin-Only Routes
- `GET /api/admin/users` (`GET /admin/users`) — Search/filter/paginate platform users
- `PATCH /api/admin/users/:id/role` — Promote/demote `"user"` <-> `"admin"` (self-demotion blocked; bumps `token_version`)
- `PATCH /api/admin/users/:id/status` — Enable/disable user accounts (self-disable blocked; revokes active sessions)
- `GET /api/database/status` — Admin-only History MongoDB status & `?reconnect=true`

---

## 4. Authentication & RBAC Implementation

- **Roles:** `admin`, `user`, `guest` (unauthenticated runtime state).
- **Password Hashing:** Native Node 24 OpenSSL 3.5.8 **Argon2id** (`m=65536, t=3, p=1`, 16B random salt, 32B tag, constant-time `timingSafeEqual`).
- **Tokens:** 15-minute HS256 JWT Access Tokens (`sub`, `role`, `ver`, `jti`, `iss`, `aud`, `exp`) stored strictly in React memory (`AuthContext`); 14-day cryptographically random Refresh Tokens stored SHA-256 hashed in MongoDB `refresh_tokens` and delivered in `HttpOnly; SameSite=Lax; Path=/` cookies with reuse-family revocation and `Origin` checks.
- **Admin Bootstrap:** Exclusively via `services/auth/scripts/seed-admin.js` CLI (`ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`).
- **Trust Boundary:** External requests cannot inject `x-internal-service-token`, `x-actor-id`, or `x-actor-role` (stripped at Gateway). Downstream Auth, ML, and History services require `x-internal-service-token`.

---

## 5. MongoDB Collections & Ownership

| Collection | Owning Service | Key Indexes | Privacy / Migration Rule |
|---|---|---|---|
| `users` | Auth Service | `ux_user_id`, `ux_email`, `ix_role`, `ix_status` | Never exposes `password_hash` |
| `refresh_tokens` | Auth Service | `ux_token_id`, `ux_token_hash`, `ix_family_id`, `ix_token_user_id`, `ttl_expires_at` | Stores SHA-256 hash only |
| `prediction_history` | Prediction History Service | `ux_prediction_id`, `ix_user_created_at_desc`, `ix_user_mode_created_at`, `ix_owner_type`, `ix_mode`, `ix_model_name`, `ix_predicted_class` | Pre-auth docs tagged `owner_type: "legacy_unassigned"` via `backfill-legacy.js`; never assigned to new users |
| `dataset_metadata` | ML Service (metadata sync only) | `ux_dataset_name_hash`, `ix_imported_at_desc` | Stores CSV fingerprint & counts only |

---

## 6. Frontend Integration

- Updated [api.js](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/services/api.js), [AuthContext.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/context/AuthContext.jsx), [ProtectedRoute.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/components/ProtectedRoute.jsx), and [App.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/App.jsx) using JavaScript/JSX only and `pnpm`.
- Added [LoginPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/LoginPage.jsx), [RegisterPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/RegisterPage.jsx), and [AdminUsersPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/AdminUsersPage.jsx).
- Updated [Layout.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/components/Layout.jsx), [DashboardPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/DashboardPage.jsx), [PredictionPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/PredictionPage.jsx), and [PredictionHistoryPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/PredictionHistoryPage.jsx) for role-aware navigation, session reload persistence (`sessionStorage` hint -> silent `/api/auth/refresh` without triggering guest 401 noise), explicit Guest non-persistence banners, User personal history, and Admin management.

---

## 7. Environment Setup & Running on Windows (PowerShell)

1. Copy `.env.example` -> `.env` and set matching `INTERNAL_SERVICE_SECRET`, `JWT_ACCESS_SECRET` (same across `services/auth` & `services/gateway`), and your MongoDB Atlas `MONGODB_URI` in:
   - `student_success_ml_app/.env` (`ML_PURE_INFERENCE=true`, `INTERNAL_SERVICE_SECRET=...`)
   - `services/auth/.env` (`MONGODB_URI`, `JWT_ACCESS_SECRET`, `INTERNAL_SERVICE_SECRET`)
   - `services/history/.env` (`MONGODB_URI`, `INTERNAL_SERVICE_SECRET`)
   - `services/gateway/.env` (`JWT_ACCESS_SECRET`, `INTERNAL_SERVICE_SECRET`)
2. (One-time with MongoDB connected) Bootstrap Admin & tag any legacy records:
   ```powershell
   # From services/auth:
   $env:ADMIN_BOOTSTRAP_EMAIL="admin@school.edu"; $env:ADMIN_BOOTSTRAP_PASSWORD="YourStrongPassword123!"; pnpm run seed:admin
   # From services/history (only if upgrading pre-auth prediction records):
   pnpm run migrate:legacy
   ```
3. Start the 5 processes in separate PowerShell terminals:
   ```powershell
   # Terminal 1 — ML Service (port 8000, from student_success_ml_app/)
   $env:ML_PURE_INFERENCE="true"; $env:INTERNAL_SERVICE_SECRET="your-shared-secret"; .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000

   # Terminal 2 — Auth Service (port 4001, from services/auth/)
   pnpm start

   # Terminal 3 — History Service (port 4002, from services/history/)
   pnpm start

   # Terminal 4 — API Gateway (port 8080, from services/gateway/)
   # Note: On Windows machines where Oracle TNSLSNR occupies 8080, override with $env:GATEWAY_PORT="4000" and $env:VITE_API_URL="http://127.0.0.1:4000"
   pnpm start

   # Terminal 5 — React Frontend (port 5173, from frontend/)
   pnpm dev --host 127.0.0.1 --port 5173
   ```

---

## 8. Executed Tests & Verification Results (Post-Final Edit)

| Suite / Check | Command | Exact Result |
|---|---|---|
| Auth Service | `services/auth`: `pnpm test` | **3 passed, 0 failed** (`1313.34ms` — Argon2id PHC, registration/role-escalation guard, rotation/reuse-revocation/logout, Admin CLI seed & instant user disable revocation) |
| History Service | `services/history`: `pnpm test` | **2 passed, 0 failed** (`361.21ms` — user_id scoping, IDOR 404 prevention, `legacy_unassigned` backfill, search/filter/pagination, duplicate ID 409, NoSQL guards, offline 503) |
| Gateway Integration | `services/gateway`: `pnpm test` | **1 passed, 0 failed** (`1168.17ms` — spoofed internal header stripping, Guest non-persistence, User/Admin RBAC, User B IDOR block, History outage returning exact ML `200` with `persisted: false`) |
| Python Backend + ML Suite | `$env:MPLBACKEND="Agg"; .\.venv\Scripts\python.exe -m pytest -v` | **25 passed, 0 failed** (`19.38s` — includes `test_ml_service_decoupled.py`, `test_backend_api.py`, `test_mongodb_integration.py`, `test_phase8.py`, `test_pipeline.py`, `test_audit.py`, `test_ui_app.py`) |
| Frontend Build | `frontend`: `pnpm build` | **Succeeded in `2.32s`** (`2023` modules transformed) |
| Live 4-Service Browser QA | Live Vite `5173` -> Gateway `4000` -> Auth `4001`, History `4002`, ML `8000` | **All workflows PASSED**, `0` console errors, `0` uncaught page errors, `0` unexpected HTTP `>= 400`; verified Guest/User/Admin nav & redirects, registration (`Alice Student`), Early & Mid-Term (`G1=19`) saving, reload cookie refresh, detail/delete, Admin enable/disable & global history, and `390x844` mobile header/layout (`0` horizontal overflow after `Layout.jsx` fix) |

---

## 9. Remaining Limitations / Blockers Discovered

- **MongoDB Atlas Credentials Not Configured Yet:** Real Atlas `mongodb+srv://` connectivity awaits `MONGODB_URI` in local `.env` files; Node & QA runs verified MongoDB logic against isolated in-memory collections matching PyMongo/MongoDB semantics cleanly.
- **Host Port `8080` Conflict Observed on This Windows Machine:** `TNSLSNR` (`PID 5824`) binds `127.0.0.1:8080` on this specific workstation (`EACCES`). Config/env defaults remain `8080` per spec, and `GATEWAY_PORT=4000` + `VITE_API_URL=http://127.0.0.1:4000` cleanly overrides it during local QA.

---

## 10. Protected ML Files & Git Status Confirmation

- **`git diff --stat -- src/ student_data_original.csv models/midterm_pipeline.joblib models/midterm_metadata.json`:** **Empty** — all protected ML files, CSVs, trained artifacts, thresholds, and evaluation results remain completely unchanged.
- **Git Status (`git status --short`):**
  - Modified: `.env.example`, `backend/main.py`, `backend/service.py`, `frontend/src/App.jsx`, `frontend/src/components/Layout.jsx`, `frontend/src/pages/DashboardPage.jsx`, `frontend/src/pages/PredictionHistoryPage.jsx`, `frontend/src/pages/PredictionPage.jsx`, `frontend/src/services/api.js`
  - Untracked (New): `MICROSERVICES_ARCHITECTURE_PLAN.md`, `MICROSERVICES_IMPLEMENTATION_REPORT.md`, `frontend/.env.example`, `frontend/src/components/ProtectedRoute.jsx`, `frontend/src/context/AuthContext.jsx`, `frontend/src/pages/AdminUsersPage.jsx`, `frontend/src/pages/LoginPage.jsx`, `frontend/src/pages/RegisterPage.jsx`, `services/` (`auth`, `history`, `gateway`), `tests/test_ml_service_decoupled.py`
  - Deleted: None. Neither committed nor pushed to GitHub.
