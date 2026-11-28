# Production Environment & Secrets Configuration Guide

This document defines every environment variable used across the **Student Success Predictor** services, cross-service consistency rules, fail-closed startup guards, and MongoDB Atlas verification steps.

> **Security Rule:** Never commit `.env`, `.env.production`, or real credentials to Git. Only commit `.env.example` and `.env.production.example` templates.

---

## 1. Secret Generation

Generate independent, high-entropy secrets on the target deployment host or secrets manager before starting production containers:

```powershell
# Windows PowerShell — generate two independent 64-hex-character (256-bit) secrets
$jwtSecret = -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Minimum 0 -Maximum 256) })
$internalSecret = -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Minimum 0 -Maximum 256) })
```

```bash
# Linux / macOS
openssl rand -hex 32   # JWT_ACCESS_SECRET
openssl rand -hex 32   # INTERNAL_SERVICE_SECRET
```

Placeholder strings containing `change-me`, `dev-insecure`, `dev-only`, or `placeholder` are **rejected at startup** when `NODE_ENV=production` or `ENV=production`.

---

## 2. Cross-Service Consistency Matrix

| Variable | Must Match Across | Requirement in Production |
| --- | --- | --- |
| `JWT_ACCESS_SECRET` | Auth, Gateway | Min 32 chars; non-placeholder; never stored in Frontend |
| `JWT_ISSUER` | Auth, Gateway | Default `student-success-auth` |
| `JWT_AUDIENCE` | Auth, Gateway | Default `student-success-api` |
| `INTERNAL_SERVICE_SECRET` | Gateway, Auth, History, ML | Min 16 chars; non-placeholder; distinct from `JWT_ACCESS_SECRET` |
| `MONGODB_URI` | Auth, History (and ML if not pure-inference) | Required `mongodb://` or `mongodb+srv://` URI; fail-closed if missing |
| `MONGODB_DATABASE` | Auth, History | `^[A-Za-z0-9_-]{1,64}$` (default `student_success_predictor`) |
| `CORS_ORIGINS` / `CORS_ALLOWED_ORIGINS` | Gateway, Auth, ML | Explicit `http(s)://` origin(s); wildcard `*` rejected in production |

---

## 3. Per-Service Environment Variables

### API Gateway (`services/gateway`, port `8080`)
- `NODE_ENV=production`
- `GATEWAY_HOST=0.0.0.0`, `GATEWAY_PORT=8080`
- `CORS_ORIGINS` — Comma-separated allowed browser origins (e.g. `https://app.example.com`).
- `AUTH_SERVICE_URL`, `ML_SERVICE_URL`, `HISTORY_SERVICE_URL` — Valid internal `http://` or `https://` URLs (in Docker Compose: `http://auth:4001`, `http://ml:8000`, `http://history:4002`).
- `JWT_ACCESS_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`
- `INTERNAL_SERVICE_SECRET`
- `TRUST_PROXY=1` (when behind Nginx / reverse proxy so `express-rate-limit` uses client IP from `X-Forwarded-For`).
- `DOWNSTREAM_TIMEOUT_MS=5000`, `HISTORY_SAVE_TIMEOUT_MS=2500`

### Authentication Service (`services/auth`, port `4001`)
- `NODE_ENV=production`
- `AUTH_HOST=0.0.0.0`, `AUTH_PORT=4001`
- `MONGODB_URI`, `MONGODB_DATABASE`, `MONGODB_SERVER_SELECTION_TIMEOUT_MS=3000`
- `JWT_ACCESS_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `ACCESS_TOKEN_TTL_SECONDS=900`, `REFRESH_TOKEN_TTL_DAYS=14`
- `INTERNAL_SERVICE_SECRET`
- `COOKIE_SECURE=true` (startup **aborts** if `false` in production)
- `COOKIE_SAMESITE=lax` (use `none` only if Frontend and Gateway are on different HTTPS origins; `none` requires `COOKIE_SECURE=true`)
- `CORS_ALLOWED_ORIGINS` — Must include exact Frontend origin(s) for CSRF validation
- `TRUST_PROXY=1`
- One-time CLI bootstrap only (`scripts/seed-admin.js`): `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, `ADMIN_BOOTSTRAP_NAME`

### Prediction History Service (`services/history`, port `4002`)
- `NODE_ENV=production`
- `HISTORY_HOST=0.0.0.0`, `HISTORY_PORT=4002`
- `MONGODB_URI`, `MONGODB_DATABASE`, `MONGODB_SERVER_SELECTION_TIMEOUT_MS=3000`
- `INTERNAL_SERVICE_SECRET`

### ML FastAPI Service (`backend/`, port `8000`)
- `ENV=production` (disables `/docs`, `/redoc`, `/openapi.json`; enforces `INTERNAL_SERVICE_SECRET`)
- `ML_PURE_INFERENCE=true` (delegates persistence exclusively to History Service via Gateway)
- `INTERNAL_SERVICE_SECRET`
- `MPLBACKEND=Agg`
- `CORS_ORIGINS` (internal fallback; browser traffic goes through Gateway)
- **Dev Binding Note:** If running `uvicorn backend.main:app` directly in local development without `ENV=production` or `INTERNAL_SERVICE_SECRET`, always bind to `127.0.0.1` only (never `0.0.0.0`).

### Frontend (`frontend/`)
- `VITE_API_URL=/` (build-time variable in `frontend/Dockerfile`; routes `/api/*` and `/auth/*` same-origin through Nginx reverse proxy to Gateway, or set to `https://api.example.com` for split-origin deployment).
- **Zero backend secrets or MongoDB URIs** may ever be placed in `frontend/.env` or `VITE_*` variables.

---

## 4. Fail-Closed Production Guarantees

1. **Config Validation:** Auth, Gateway, History, and ML all validate required secrets/URIs at startup and throw/exit non-zero if missing, short, wildcarded, or placeholder.
2. **No In-Memory Database Fallback:** `AuthDatabaseManager` and `HistoryDatabaseManager` explicitly throw if an in-memory database is supplied when `NODE_ENV=production`, and `server.js` aborts startup (`exit(1)`) if MongoDB cannot be reached in production.
3. **Internal Service Authentication:** Auth, History, and ML reject missing/invalid `x-internal-service-token` with `403`/`503`.

---

## 5. MongoDB Atlas Verification Procedure (When Atlas Credentials Are Provided)

1. Provision a MongoDB Atlas cluster (M0+ or dedicated), enable TLS, and create a database user with `readWrite` permissions scoped strictly to `student_success_predictor`.
2. Restrict **Network Access** in Atlas to the egress IP(s) of your deployment host (avoid `0.0.0.0/0` in production).
3. Configure `MONGODB_URI` in `.env.production` (using `mongodb+srv://...&retryWrites=true&w=majority`).
4. Start the stack (`docker compose --env-file .env.production up -d --build`) and verify:
   - `GET /api/ready` returns `200 {"status":"ready"}`.
   - `docker compose exec auth node scripts/seed-admin.js` creates the initial admin user and verifies indexes (`ux_user_id`, `ux_email`, `ux_token_id`, `ux_token_hash`, `ttl_expires_at`).
   - Sign in as Admin and verify `GET /api/admin/system-health` shows `databases.auth.connected: true` and `databases.history.connected: true`.
