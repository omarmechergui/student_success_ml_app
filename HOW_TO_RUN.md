# How to Run Student Success Predictor (`HOW_TO_RUN.md`)

This guide explains every way to run **Student Success Predictor** locally on Windows (PowerShell) or with Docker Compose.

---

## 1. Prerequisites

- **Node.js:** `>= 24.0.0` (verified on `v24.21.0`)
- **pnpm:** `12.6.0` (`npm install -g pnpm@12.6.0`)
- **Python:** `3.12` (with `.venv` virtual environment)
- **MongoDB:** MongoDB Atlas cluster URI (`mongodb+srv://...`) or local MongoDB `7.0+`
- **Docker Desktop** *(optional, only needed for containerized run)*

All commands below assume your working directory is:

```powershell
cd C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app
```

---

## 2. Option A — Local Development (Recommended for Dev & Testing)

The full application consists of **5 processes**:

| # | Service | Port | Purpose |
|---|---|---|---|
| 1 | **ML FastAPI Service** (`backend/main.py`) | `8000` | ML predictions, dataset & model analytics |
| 2 | **Auth Service** (`services/auth`) | `4001` | Login, registration, JWT & refresh-token rotation |
| 3 | **History Service** (`services/history`) | `4002` | User-scoped MongoDB prediction history |
| 4 | **API Gateway** (`services/gateway`) | `8080` | Single public API entry point (`CORS`, rate limits, RBAC) |
| 5 | **React Frontend** (`frontend`) | `5173` | Web UI (Vite dev server) |

### Step 1: Install Dependencies (First Time Only)

```powershell
# Python virtual environment & packages
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r backend\requirements.txt

# Node.js services & frontend
pnpm --dir services/auth install --frozen-lockfile
pnpm --dir services/history install --frozen-lockfile
pnpm --dir services/gateway install --frozen-lockfile
pnpm --dir frontend install --frozen-lockfile
```

### Step 2: Configure Environment Files

Copy each `.env.example` to `.env` if you haven't already:

```powershell
Copy-Item .env.example .env
Copy-Item services\auth\.env.example services\auth\.env
Copy-Item services\history\.env.example services\history\.env
Copy-Item services\gateway\.env.example services\gateway\.env
Copy-Item frontend\.env.example frontend\.env
```

Verify these critical values match across `.env` files:
1. **`MONGODB_URI`** & **`MONGODB_DATABASE=student_success_predictor`** in `services/auth/.env` and `services/history/.env`.
2. **`INTERNAL_SERVICE_SECRET`** must be **identical** across `.env`, `services/auth/.env`, `services/history/.env`, and `services/gateway/.env` (use a non-empty secret).
3. **`JWT_ACCESS_SECRET`**, **`JWT_ISSUER`**, and **`JWT_AUDIENCE`** must be **identical** between `services/auth/.env` and `services/gateway/.env`.
4. In root `.env`, set `ML_PURE_INFERENCE=true` when running behind the API Gateway.
5. In `frontend/.env`, keep `VITE_API_URL=http://127.0.0.1:8080`.

### Step 3: (Optional) Seed an Admin Account

Public registration (`POST /api/auth/register`) always creates a standard `user` account. To create an Admin account:

```powershell
$env:ADMIN_BOOTSTRAP_EMAIL="admin@school.edu"
$env:ADMIN_BOOTSTRAP_PASSWORD="StrongAdminPassword123!"
$env:ADMIN_BOOTSTRAP_NAME="Platform Admin"
pnpm --dir services/auth run seed:admin
```

### Step 4: Start All 5 Processes (5 Separate PowerShell Terminals)

**Terminal 1 — ML FastAPI Service (`http://127.0.0.1:8000`):**
```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Auth Service (`http://127.0.0.1:4001`):**
```powershell
pnpm --dir services/auth start
```

**Terminal 3 — Prediction History Service (`http://127.0.0.1:4002`):**
```powershell
pnpm --dir services/history start
```

**Terminal 4 — API Gateway (`http://127.0.0.1:8080`):**
```powershell
pnpm --dir services/gateway start
```

**Terminal 5 — React + Vite Frontend (`http://127.0.0.1:5173`):**
```powershell
pnpm --dir frontend dev -- --host 127.0.0.1 --port 5173
```

### Step 5: Open the App

- **Web App:** `http://127.0.0.1:5173/`
- **Gateway Health Check:** `http://127.0.0.1:8080/api/health`
- **Gateway Readiness Check:** `http://127.0.0.1:8080/api/ready`

---

## 3. Option B — Docker Compose (Production-Like Stack)

Make sure **Docker Desktop** is running first.

1. Create `.env.production` from the template:
   ```powershell
   Copy-Item .env.production.example .env.production
   ```
   Fill in `MONGODB_URI`, strong random `JWT_ACCESS_SECRET` (>= 32 chars), `INTERNAL_SERVICE_SECRET` (>= 16 chars), and `PUBLIC_APP_ORIGIN`.

2. Build and start with **MongoDB Atlas**:
   ```powershell
   docker compose --env-file .env.production build
   docker compose --env-file .env.production up -d
   ```
   *(Or, if using the built-in local disposable MongoDB container instead of Atlas, set `MONGODB_URI=mongodb://mongodb:27017/student_success_predictor` and add `--profile local-db`:)*
   ```powershell
   docker compose --profile local-db --env-file .env.production up -d
   ```

3. Seed an Admin inside the running `auth` container (first time only):
   ```powershell
   docker compose --env-file .env.production exec `
     -e ADMIN_BOOTSTRAP_EMAIL="admin@school.edu" `
     -e ADMIN_BOOTSTRAP_PASSWORD="StrongAdminPassword123!" `
     -e ADMIN_BOOTSTRAP_NAME="Platform Admin" `
     auth node scripts/seed-admin.js
   ```

4. Access the app at `http://127.0.0.1:8080/` (or the configured `APP_PORT`).

5. Stop containers:
   ```powershell
   docker compose --env-file .env.production down
   ```

---

## 4. Option C — Legacy Standalone Streamlit App (`app.py`)

If you only want to run the original standalone Python ML UI without Node.js services:

```powershell
.\.venv\Scripts\python.exe -m streamlit run app.py
```

---

## 5. Running Tests & Verification

```powershell
# Python / ML / FastAPI tests
$env:MPLBACKEND="Agg"
.\.venv\Scripts\python.exe -m pytest -v

# Node.js microservices & frontend tests
pnpm --dir services/auth test
pnpm --dir services/history test
pnpm --dir services/gateway test
pnpm --dir frontend test
pnpm --dir frontend build
```
