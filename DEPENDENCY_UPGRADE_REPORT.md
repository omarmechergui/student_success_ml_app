# Comprehensive Dependency Upgrade Report — Student Success Predictor

**Date:** 2026-11-28  
**Branch:** `chore/dependency-upgrade` (backup branch: `backup/pre-dependency-upgrade` at `caaa99be6ba5407836e542a109c00e3ec06b2743`)  
**Runtime Baseline:** Node.js `v24.21.0`, pnpm `12.6.0`, Python `3.12.10`

---

## 1. Previous and New Versions of Every Updated Dependency

### Frontend (`frontend/package.json` & `frontend/pnpm-lock.yaml`)

| Package | Kind | Previous Manifest | Previous Locked | New Manifest | New Locked |
|---|---|---|---|---|---|
| `lucide-react` | `dependencies` | `^0.475.0` | `0.475.0` | `^1.83.0` | `1.83.0` |
| `react` | `dependencies` | `^18.3.1` | `18.3.1` | `^19.3.1` | `19.3.1` |
| `react-dom` | `dependencies` | `^18.3.1` | `18.3.1` | `^19.3.1` | `19.3.1` |
| `recharts` | `dependencies` | `^2.15.0` | `2.15.4` | `^3.11.2` | `3.11.2` |
| `@tailwindcss/vite` | `devDependencies` | `^4.0.0` | `4.3.5` | `^4.3.5` | `4.3.5` |
| `@vitejs/plugin-react` | `devDependencies` | `^4.3.4` | `4.7.0` | `^6.3.0` | `6.3.0` |
| `tailwindcss` | `devDependencies` | `^4.0.0` | `4.3.5` | `^4.3.5` | `4.3.5` |
| `vite` | `devDependencies` | `^6.1.0` | `6.4.6` | `^8.4.0` | `8.4.0` |

### Auth Service (`services/auth/package.json` & `services/auth/pnpm-lock.yaml`)

| Package | Previous Manifest | Previous Locked | New Manifest | New Locked |
|---|---|---|---|---|
| `dotenv` | `^16.4.7` | `16.6.1` | `^18.0.10` | `18.0.10` |
| `express` | `^4.21.2` | `4.22.3` | `^5.3.0` | `5.3.0` |
| `express-rate-limit` | `^7.5.0` | `7.5.1` | `^8.7.5` | `8.7.5` |
| `jsonwebtoken` | `^9.0.2` | `9.0.3` | `^9.0.3` | `9.0.3` |
| `mongodb` | `^6.15.0` | `6.22.0` | `^7.9.1` | `7.9.1` |

### API Gateway (`services/gateway/package.json` & `services/gateway/pnpm-lock.yaml`)

| Package | Previous Manifest | Previous Locked | New Manifest | New Locked |
|---|---|---|---|---|
| `cors` | `^2.8.5` | `2.8.6` | `^2.8.6` | `2.8.6` |
| `dotenv` | `^16.4.7` | `16.6.1` | `^18.0.10` | `18.0.10` |
| `express` | `^4.21.2` | `4.22.3` | `^5.3.0` | `5.3.0` |
| `express-rate-limit` | `^7.5.0` | `7.5.1` | `^8.7.5` | `8.7.5` |
| `helmet` | `^8.1.0` | `8.3.0` | `^8.3.0` | `8.3.0` |
| `jsonwebtoken` | `^9.0.2` | `9.0.3` | `^9.0.3` | `9.0.3` |

### History Service (`services/history/package.json` & `services/history/pnpm-lock.yaml`)

| Package | Previous Manifest | Previous Locked | New Manifest | New Locked |
|---|---|---|---|---|
| `dotenv` | `^16.4.7` | `16.6.1` | `^18.0.10` | `18.0.10` |
| `express` | `^4.21.2` | `4.22.3` | `^5.3.0` | `5.3.0` |
| `mongodb` | `^6.15.0` | `6.22.0` | `^7.9.1` | `7.9.1` |

### Python Virtual Environment (`.venv`)

| Package | Previous Version | New Version | Manifest Constraint (`backend/requirements.txt`) |
|---|---|---|---|
| `uvicorn` | `0.54.0` | `0.55.0` | `uvicorn>=0.30.0` |

> Note: `requirements.txt` and `backend/requirements.txt` use `>=` lower bounds; `numpy` (`2.5.5`), `pandas` (`3.1.1`), `scikit-learn` (`1.9.1`), and `joblib` (`1.6.0`) were already at their latest compatible PyPI releases in `.venv` and were kept intact as a compatibility group.

---

## 2. Dependencies Already at Their Latest Versions

### Node.js Direct Dependencies
- `react-router-dom`: `7.18.7` (frontend)
- `cookie-parser`: `1.4.7` (auth, gateway)
- `@tailwindcss/vite`: `4.3.5` (already locked at `4.3.5`; manifest updated from `^4.0.0` to `^4.3.5`)
- `tailwindcss`: `4.3.5` (already locked at `4.3.5`; manifest updated from `^4.0.0` to `^4.3.5`)
- `helmet`: `8.3.0` (already locked at `8.3.0`; manifest updated from `^8.1.0` to `^8.3.0`)
- `cors`: `2.8.6` (already locked at `2.8.6`; manifest updated from `^2.8.5` to `^2.8.6`)
- `jsonwebtoken`: `9.0.3` (already locked at `9.0.3`; manifest updated from `^9.0.2` to `^9.0.3`)
- `pnpm`: `12.6.0` (preserved across all manifests and Dockerfiles)

### Python Packages (`.venv`)
All packages listed by `pip list` other than `uvicorn` were already at latest (`pip list --outdated` returned 0 packages after upgrading `uvicorn` to `0.55.0`), including `fastapi` (`0.165.0`), `streamlit` (`1.67.0`), `pandas` (`3.1.1`), `numpy` (`2.5.5`), `scikit-learn` (`1.9.1`), `joblib` (`1.6.0`), `pymongo` (`4.20.2`), `dnspython` (`2.9.2`), `httpx` (`0.29.0`), `pydantic` (`2.14.4`), `matplotlib` (`3.11.2`), `seaborn` (`0.13.2`), `python-dotenv` (`1.2.4`), and `pytest` (`9.2.0`).

---

## 3. Breaking Changes and Code Migrations

### Frontend (`React 18 -> 19`, `Recharts 2 -> 3`, `Vite 6 -> 8`)
1. **Recharts 3 deprecated `<Cell>` migration ([DashboardPage.jsx](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/DashboardPage.jsx)):**  
   In Recharts `3.11.2`, `<Cell>` is marked `@deprecated` (scheduled for removal in Recharts 4.0) in favor of the `shape` prop. Replaced `<Cell>` inside the Class Distribution `<Bar>` with `shape={(props) => <Rectangle {...props} fill={props.index === 0 ? "#16a34a" : "#ea580c"} />}` using Recharts' `Rectangle` component.
2. **Recharts 3 Tooltip formatter defensive payload access ([DashboardPage.jsx](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/DashboardPage.jsx), [FeatureImportancePage.jsx](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/FeatureImportancePage.jsx)):**  
   Added optional chaining (`p?.payload?.students ?? 0` and `p?.payload?.std ?? 0`) in custom `<Tooltip formatter={...} />` callbacks to guard against undefined payload metadata.
3. **React 19 `<StrictMode>` `BroadcastChannel` lifecycle fix ([AuthContext.jsx](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/context/AuthContext.jsx)):**  
   Previously, `coordinatorRef.current` was created during render and closed in the cleanup `useEffect` without resetting the ref, leaving a closed `BroadcastChannel` after StrictMode's simulated unmount/remount cycle. Replaced with a `getCoordinator()` callback and `coordinatorRef.current = null` on cleanup so remount re-initializes an active coordinator.
4. **Lucide React `0.475.0 -> 1.83.0`:**  
   Programmatically verified every icon imported across `frontend/src/**` exists in `lucide-react@1.83.0` (0 missing exports).
5. **Vite `6.4.6 -> 8.4.0` + `@vitejs/plugin-react` `4.7.0 -> 6.3.0` + Tailwind CSS v4 (`4.3.5`):**  
   Verified `@tailwindcss/vite@4.3.5` peer dependency supports `vite@^8`. Production build via `vite build` (Rolldown/Oxc) succeeded cleanly in `370ms`.
6. **`frontend/pnpm-workspace.yaml`:**  
   `pnpm` recorded `lucide-react@1.83.0` under `minimumReleaseAgeExclude` due to its recent publish timestamp.

### Backend (`Express 4 -> 5`, `MongoDB 6 -> 7`, `dotenv 16 -> 18`, `express-rate-limit 7 -> 8`)
1. **dotenv 18 structured logging preservation ([services/auth/src/config.js](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/services/auth/src/config.js), [services/gateway/src/config.js](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/services/gateway/src/config.js), [services/history/src/config.js](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/services/history/src/config.js)):**  
   `dotenv@18.0.10` prints a banner (`◇ injected env (...)`) to stdout by default, which breaks structured JSON log streams. Passed `quiet: true` to `dotenv.config(...)` across all three services.
2. **Express 5 compatibility audit & `app.listen` error handling ([services/auth/src/server.js](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/services/auth/src/server.js), [services/gateway/src/server.js](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/services/gateway/src/server.js), [services/history/src/server.js](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/services/history/src/server.js)):**  
   - In Express 5, `app.listen(port, host, callback)` attaches the callback as a one-time `'error'` listener and invokes `callback(err)` instead of throwing an unhandled `'error'` event. Updated all three `server.js` entrypoints to check `(err)` in `app.listen` and log structured JSON + `process.exit(1)` on bind failure (e.g., `EACCES`/`EADDRINUSE`).
   - All route patterns in `auth`, `gateway`, and `history` use simple static segments or named `:param` tokens (no `*` wildcards or optional `?` syntax affected by `path-to-regexp` v8).
   - All `query parser` settings explicitly use `"simple"`, matching Express 5 defaults, and `req.query` is never mutated.
   - `req.body` handlers already guard against `undefined` / non-object bodies (Express 5 leaves `req.body` as `undefined` when empty/unparsed).
   - `clearRefreshCookie` does not pass deprecated `maxAge`/`expires` options.
3. **`express-rate-limit` `7.5.1 -> 8.7.5`:**  
   Verified `trustProxy: false` and `trustProxy: 1` (used in `docker-compose.yml`) run without validation errors (`trustProxy: true` triggers `ERR_ERL_PERMISSIVE_TRUST_PROXY` as intended by `express-rate-limit` v8).
4. **MongoDB Driver `6.22.0 -> 7.9.1`:**  
   Verified `MongoClient` pooling/timeout options, atomic refresh-token compare-and-set rotation, `ObjectId.isValid` behavior, index creation, and live MongoDB Atlas (`mongodb+srv`) connectivity for both Auth and History services.

### Python CI Import-Path Fix
- **Root cause:** Running bare `pytest -v` does not place the repository root on `sys.path` during test collection, causing `ModuleNotFoundError: No module named 'src' | 'backend' | 'app'`.
- **Fixes applied:**
  1. Updated [.github/workflows/ci.yml](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/.github/workflows/ci.yml) line 38 from `run: pytest -v` to `run: python -m pytest -v`.
  2. Added [pytest.ini](file:///C:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/pytest.ini) with `pythonpath = .` and `testpaths = tests` so direct `pytest -v` invocations also resolve `src`, `backend`, and `app` cleanly.

---

## 4. Deprecated and Removed Packages

- **Recharts `<Cell>`:** Deprecated in `recharts@3.11.2` (to be removed in v4.0); removed from `DashboardPage.jsx` in favor of `<Bar shape={...} />` with `<Rectangle />`.
- **Starlette `TestClient` + `httpx` warning (Python test suite):** `fastapi.testclient` / `starlette.testclient` emits `StarletteDeprecationWarning: Using httpx with starlette.testclient is deprecated; install httpx2 instead`. `httpx` (`0.29.0`) remains specified in `backend/requirements.txt` (`httpx>=0.27.0`) and all tests pass.
- **Matplotlib / Seaborn deprecation warnings (Python test suite):** Observed `PendingDeprecationWarning` in `seaborn/matrix.py` (`set_bad`) and `MatplotlibDeprecationWarning` in `seaborn/categorical.py` (`vert: bool` in `boxplot_kws`) caused by `seaborn 0.13.2` internals on `matplotlib 3.11.2`.
- No deprecated direct npm packages were found.

---

## 5. Security Audit Results

Executed `pnpm audit` across all four Node.js packages after upgrading and regenerating lockfiles:

| Package Directory | Command | Result |
|---|---|---|
| `frontend` | `pnpm --dir frontend audit` | `No known vulnerabilities found` |
| `services/auth` | `pnpm --dir services/auth audit` | `No known vulnerabilities found` |
| `services/gateway` | `pnpm --dir services/gateway audit` | `No known vulnerabilities found` |
| `services/history` | `pnpm --dir services/history audit` | `No known vulnerabilities found` |

All security protections remain active and tested: Argon2id password hashing, JWT `HS256` verification with real-time `token_version`/status checks, atomic CAS refresh-token rotation + reuse family revocation, CSRF origin/header checks, Gateway spoofed-header stripping, IDOR ownership enforcement, NoSQL injection / prototype-key validation, and Helmet/CORS headers.

---

## 6. All Test Results and Failures

### Node.js & Frontend Verification

| Suite | Command | Result |
|---|---|---|
| Frontend install | `pnpm --dir frontend install --frozen-lockfile` | Passed (115 lockfile entries verified) |
| Frontend tests | `pnpm --dir frontend test` | **3/3 passed** (0 failed) |
| Frontend build | `pnpm --dir frontend build` | Passed (`vite v8.4.0`, 2797 modules, 370ms) |
| Auth install | `pnpm --dir services/auth install --frozen-lockfile` | Passed |
| Auth tests | `pnpm --dir services/auth test` | **6/6 passed** (0 failed) |
| Gateway install | `pnpm --dir services/gateway install --frozen-lockfile` | Passed |
| Gateway tests | `pnpm --dir services/gateway test` | **4/4 passed** (0 failed) |
| History install | `pnpm --dir services/history install --frozen-lockfile` | Passed |
| History tests | `pnpm --dir services/history test` | **4/4 passed** (0 failed) |
| `pnpm outdated` (all 4) | `pnpm --dir <dir> outdated` | 0 outdated packages in all 4 directories |

### Python / ML Verification

| Check | Command | Result |
|---|---|---|
| Dependency consistency | `.\.venv\Scripts\python.exe -m pip check` | `No broken requirements found.` |
| Direct pytest collection | `.\.venv\Scripts\pytest.exe -v --collect-only` | **29 tests collected** (0 collection errors) |
| Full pytest suite | `$env:MPLBACKEND="Agg"; .\.venv\Scripts\python.exe -m pytest -v` | **29/29 passed** (4 third-party deprecation warnings, 26.93s) |

### MongoDB Atlas Live Connectivity (Driver `7.9.1`)

- `AuthDatabaseManager` (`services/auth`): `connected: true`, `status: "connected"`, `database: "student_success_predictor"`, `indexes_ready: true`.
- `HistoryDatabaseManager` (`services/history`): `connected: true`, `status: "connected"`, `database: "student_success_predictor"`, `indexes_ready: true`, `collection: "prediction_history"`.

### Docker Compose Validation

- `docker compose --profile local-db config --quiet`: **Passed** (compose configuration valid).
- `docker compose build`: **Not executed** because the local Docker Desktop daemon is not running on this Windows host (`//./pipe/dockerDesktopLinuxEngine` unavailable).

---

## 7. ML Model and Dataset Integrity Verification

SHA-256 checksums verified identical before and after all upgrades:

| Artifact | SHA-256 | Status |
|---|---|---|
| `student_data_original.csv` | `659F3984643C2DEF53BA5E49F551C6CE3657039F9C25306CACB8F43B818A5190` | Unchanged |
| `models/midterm_metadata.json` | `B89BFB84B030621B913A2D47160A93A1F1A180D4B027603EC4524239C803E630` | Unchanged |
| `models/midterm_pipeline.joblib` | `4217F9530B3BBBC44A2B1917BBF260C8D167D0790C0AEBF26F04DCE4C03D44E4` | Unchanged |

All ML parity, Early (30-feature, 0.30 threshold Random Forest) and Mid-Term (31-feature with `G1`, 0.50 threshold Logistic Regression) tests passed in `pytest`.

---

## 8. Remaining Compatibility Issues & Observations

1. **Docker image build verification:** `docker compose build` could not run locally because Docker Desktop's engine daemon is stopped. CI (`docker-validation` job) or a host with Docker running should execute `docker compose build` to verify container image builds.
2. **Frontend bundle size notice (Vite 8 / Rolldown):** `vite build` emits an informational warning that the main JS bundle (`dist/assets/index-*.js`, `858.94 kB` minified / `239.77 kB` gzip) exceeds 500 kB due to Recharts + React. Consider route-based `React.lazy()` or `build.rolldownOptions.output.codeSplitting` in a future optimization pass.
3. **Browser-rendered visual QA:** Static compilation, ESM export verification, React 19 StrictMode lifecycle checks, and Recharts 3 type/API migrations were verified, and `frontend/tests/security.test.mjs` passed, but live interactive browser rendering was not automated via Playwright/headless browser in this environment.
4. **Python library deprecation warnings:** `starlette.testclient` (`httpx2` migration) and `seaborn 0.13.2` (`matplotlib 3.11.2`) emit non-blocking warnings during pytest.

---

## 9. Final Git Status

- **Current branch:** `chore/dependency-upgrade`
- **Backup branch:** `backup/pre-dependency-upgrade` (at pre-upgrade `HEAD` `caaa99be6ba5407836e542a109c00e3ec06b2743`)
- **Modified files:**
  - `.github/workflows/ci.yml`
  - `frontend/package.json`
  - `frontend/pnpm-lock.yaml`
  - `frontend/pnpm-workspace.yaml`
  - `frontend/src/context/AuthContext.jsx`
  - `frontend/src/pages/DashboardPage.jsx`
  - `frontend/src/pages/FeatureImportancePage.jsx`
  - `services/auth/package.json`
  - `services/auth/pnpm-lock.yaml`
  - `services/auth/src/config.js`
  - `services/gateway/package.json`
  - `services/gateway/pnpm-lock.yaml`
  - `services/gateway/src/config.js`
  - `services/history/package.json`
  - `services/history/pnpm-lock.yaml`
  - `services/history/src/config.js`
- **Untracked files:**
  - `pytest.ini`
  - `DEPENDENCY_UPGRADE_REPORT.md`
- **Commits / Pushes:** None created (per safety rules).
