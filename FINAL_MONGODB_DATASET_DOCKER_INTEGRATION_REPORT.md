# Final MongoDB Atlas, Dataset & Docker Integration Report

**Project:** Student Success Predictor (`omarmechergui/student_success_ml_app`)  
**Assessment Date:** 2026-11-28  
**Final Verdict:** **CONDITIONAL GO**

---

## Executive Status Matrix

| Gate | Status | Evidence / Reason |
| --- | --- | --- |
| MongoDB Atlas Live Connection & Safe CRUD | **VERIFIED** | Connected via `DATABASE_URL` (`mongodb+srv://...` on `.mongodb.net`, TLS + auth) to `student_success_predictor`. Insert, read, `$set` update, delete, and cleanup verified (`prediction_history` test doc removed cleanly). |
| Original Dataset Audit (`student_data_original.csv`) | **VERIFIED** | `395` rows, `33` columns, valid UTF-8, `0` missing values, `0` domain violations, SHA-256 `659f3984643c2def53ba5e49f551c6ce3657039f9c25306cacb8f43b818a5190`. |
| Dataset Import to Real MongoDB Atlas (`scripts/import_dataset_to_mongodb.py`) | **VERIFIED** | `--dry-run` validated `395` rows; Run 1 imported `395` rows into `student_dataset_records` + `1` doc in `dataset_metadata`; Run 2 confirmed idempotency (`status: "already_imported"`, `records_inserted: 0`, `database_row_count: 395`). |
| Database Indexes & Outage/Recovery | **VERIFIED** | Verified all indexes on `users`, `refresh_tokens`, `prediction_history`, `dataset_metadata`, `student_dataset_records`; verified real Atlas outage (`503`) -> automatic recovery (`200`) in `atlas_e2e_test.mjs`. |
| Atlas-Backed Full E2E (`atlas_e2e_test.mjs`) | **VERIFIED** | Passed (`ATLAS_FULL_E2E_ALL_PASSED`): Guest, Student (register, early/midterm persistence, IDOR `404`, expired JWT refresh, concurrent refresh race `[200, 401]`, logout), Admin (`system-health`, user filter, disable user, spoof block), disposable test records cleaned up. |
| Atlas-Backed Browser E2E (`browser` subagent) | **VERIFIED (with bug found & fixed)** | Verified Guest, Student (register, Early + Mid-Term prediction, `/history` + reload restore, `/profile`, Sign Out), Admin (`/admin/users` filter, `/admin/system`, `/models`, `375x812` mobile). Found transient `503` on post-register `/api/dashboard` caused by 3s `session-state` timeout cap -> fixed and re-verified. |
| Python, Auth, Gateway, History & Frontend Regression | **VERIFIED** | `29` pytest + `pip check` + `6` auth + `4` gateway + `4` history + `3` frontend tests passed; `vite build` passed; `0` npm/pnpm vulnerabilities; `0` secrets in `frontend/dist/`. |
| Docker Compose YAML Validation | **VERIFIED** | `docker compose --profile local-db config --quiet` exited `0` (`Docker v29.8.2`, `Compose v5.5.1`). |
| Docker Image Builds & Container Runtime | **BLOCKED** | Windows WSL2 is not installed (`wsl --status` -> not installed) and Docker Desktop Linux Engine pipe (`//./pipe/dockerDesktopLinuxEngine`) is not running. |
| Remote GitHub Actions CI | **NOT VERIFIED** | `.github/workflows/ci.yml` validated locally; no `git push` authorized or executed. |

---

## 1. Bugs Discovered & Fixes Applied During Atlas Integration

1. **`DATABASE_URL` vs `MONGODB_URI` & Production Fail-Closed Guards:**
   - **Finding:** `.env.production` configured `DATABASE_URL` without `MONGODB_URI`, and `.env` previously contained `DATABASE_URL=<atlas-srv>` alongside a stale `MONGODB_URI=mongodb://localhost:27017`.
   - **Fix:** Added `DATABASE_URL` fallback when `MONGODB_URI` is unset in `backend/database.py`, `backend/main.py`, `services/auth/src/config.js`, `services/history/src/config.js`, and `docker-compose.yml` (`${MONGODB_URI:-${DATABASE_URL:-...}}`), updated local `.env` so `MONGODB_URI` matches `DATABASE_URL`, and added fail-closed production guards rejecting `localhost`/`127.0.0.1`/`[::1]` MongoDB URIs when `ENV=production` / `NODE_ENV=production` (verified in unit tests, Atlas live check, and `scripts/import_dataset_to_mongodb.py` returning `already_imported` with `395` rows).
2. **Atlas Reconnect Race & Probe Timeout (`2500ms`):**
   - **Finding:** During real Atlas outage-to-recovery testing, Gateway's `2500ms` `/api/ready` probe timed out while Auth Service was completing an Atlas SRV+TLS handshake and re-creating indexes, and concurrent `connect()` calls could close each other's client mid-handshake.
   - **Fix:** Added single-flight `_connectPromise` in `AuthDatabaseManager` and `HistoryDatabaseManager`, skipped redundant `ensureIndexes()` when `_indexesReady` is true, raised default `MONGODB_SERVER_SELECTION_TIMEOUT_MS` to `8000`ms, and raised Gateway `probeService` timeout to `Math.max(config.downstreamTimeoutMs || 5000, 5000)`.
3. **Gateway `session-state` Timeout Cap (`3000ms`) During Browser E2E:**
   - **Finding:** During the browser test immediately after registration on `/`, Gateway's `resolveActorMiddleware` timed out at `Math.min(config.downstreamTimeoutMs || 3000, 3000)` calling `/internal/users/:userId/session-state`, returning `503`.
   - **Fix:** Updated `services/gateway/src/middleware.js` to honor `config.downstreamTimeoutMs || 5000` and added `ensureConnected()` to `/internal/users/:userId/session-state` in `services/auth/src/app.js`. Re-verified via full `atlas_e2e_test.mjs` and all unit/integration suites.

---

## 2. MongoDB Atlas Integration & Dataset Results

- **Database:** `student_success_predictor` (`provider: mongodb_atlas`).
- **Collections & Observed Indexes (Post-Verification):**
  - `dataset_metadata` (`1` document): `_id_`, `ix_imported_at_desc`, `ux_dataset_name_hash`.
  - `student_dataset_records` (`395` documents): `_id_`, `ix_dataset_version_result`, `ux_dataset_hash_row_index`, `ux_dataset_record_id`.
  - `prediction_history` (`0` documents after disposable test cleanup): `_id_`, `ix_created_at_desc`, `ix_created_at_mode`, `ix_mode`, `ix_model_name`, `ix_predicted_class`, `ux_prediction_id` (+ History service indexes on `user_id`, `owner_type`).
  - `users` (`3` pre-existing accounts preserved; disposable smoke/E2E users removed) and `refresh_tokens` (disposable tokens removed; TTL `ttl_expires_at` active).
- **Dataset Integrity (`student_data_original.csv`):**
  - Unmodified original file, UTF-8 valid, `395` rows, `33` columns, `0` missing values, `0` domain violations, `0` exact/feature-only duplicate rows, target `{1: 265, 0: 130}`.
  - SHA-256: `659f3984643c2def53ba5e49f551c6ce3657039f9c25306cacb8f43b818a5190`.
  - Imported version `1.0.0` (`2026-11-28T14:02:40Z`), verified idempotency on second run (`status: "already_imported"`, `records_inserted: 0`, `database_row_count: 395`).

---

## 3. Regression, Build, Audit & Docker Status

| Command | Result |
| --- | --- |
| `node .../scratch/atlas_e2e_test.mjs` | **PASS** (`ATLAS_FULL_E2E_ALL_PASSED`) |
| `.\.venv\Scripts\python.exe -m pytest -v` (`MPLBACKEND=Agg`) | **29 passed, 0 failed** |
| `.\.venv\Scripts\python.exe -m pip check` | **PASS** (`No broken requirements found`) |
| `pnpm --dir services/auth test` & `audit` | **6 passed, 0 failed** / **0 vulns** |
| `pnpm --dir services/gateway test` & `audit` | **4 passed, 0 failed** / **0 vulns** |
| `pnpm --dir services/history test` & `audit` | **4 passed, 0 failed** / **0 vulns** |
| `pnpm --dir frontend install --frozen-lockfile`, `test`, `build`, `audit` | **PASS** / **3 passed** / Vite **PASS** / **0 vulns** |
| `frontend/dist` secret scan | **PASS** (`0` URIs/secrets/tokens; only JSX label `"MONGODB_URI"`) |
| `docker compose --profile local-db config --quiet` | **PASS** (`exit 0`) |
| `docker compose build --no-cache` / container runtime | **BLOCKED** (WSL2 not installed; `dockerDesktopLinuxEngine` offline) |

---

## 4. Remaining Actions Before Production Cutover

1. **Docker Engine on Windows / Target Host:** Enable WSL2 (`wsl.exe --install` in Admin PowerShell + reboot) and start Docker Desktop (or run on a Linux Docker host), then execute `docker compose --env-file .env.production build --no-cache` and `docker compose --env-file .env.production up -d`.
2. **Production Secrets in `.env.production`:** Replace placeholder `JWT_ACCESS_SECRET`, `INTERNAL_SERVICE_SECRET`, and `PUBLIC_APP_ORIGIN=https://your-domain.example` before starting production containers (fail-closed startup validation will block placeholders).
3. **Local `.env` Resolved:** `student_success_ml_app/.env` has been updated so `MONGODB_URI` matches `DATABASE_URL` (MongoDB Atlas SRV); all Python/Node services and `scripts/import_dataset_to_mongodb.py` connect directly to Atlas.
4. **Remote CI:** Push to GitHub when ready to verify all 6 `.github/workflows/ci.yml` jobs on GitHub runners.
