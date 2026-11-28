# Final Security Hardening & Verification Report

**Project:** Student Success Predictor (`omarmechergui/student_success_ml_app`)  
**Verdict:** **CONDITIONAL PASS**  
*(All P0 issues are resolved and verified by automated regression and live local integration tests. Verdict is `CONDITIONAL PASS` rather than unconditional `PASS` because live MongoDB Atlas cluster connectivity, GitHub Actions runner execution, and Strix scanning could not be executed in this offline local environment, and two upstream `react-router` moderate advisories require a v7+ major upgrade `>=7.18.0` prohibited by project constraints.)*

---

## 1. Baseline Git Commit & Working-Tree Status

- **Branch:** `main`
- **Baseline `HEAD` Commit:** `8638d0327bb009f8fe72ce4ed1ea3504d5195f2c`
- **Baseline `git status --short`:** Clean working tree (no uncommitted modifications or untracked files prior to edits).
- **Recoverable Baseline Snapshot:** Created outside the repository at `C:\Users\USER\.gemini\antigravity\brain\a5f1ce93-3ab0-4c5b-bb9c-79e7c5dacad7\scratch\snapshot_baseline` excluding `.git`, `.env`, `.env.*` (preserving `.env.example`), `node_modules`, `.venv`, `dist`, and caches.
- **Git Operations:** No `git commit`, `git push`, `git reset --hard`, or `git clean -fd` was executed.

---

## 2. Architecture Reviewed

Five-process runtime architecture (Frontend + 4 backend services):

1. **React + Vite Frontend (`frontend/`, port `5173`)**: JavaScript/JSX SPA using `BrowserRouter` (React Router v6), in-memory JWT storage (`AuthContext`), and `VITE_API_URL` targeting the API Gateway.
2. **API Gateway (`services/gateway/`, port `8080`)**: Express gateway enforcing CORS, Helmet headers (`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`), JSON parsing (`128kb`), rate limiting, spoofed internal-header stripping, JWT verification, live Auth session-state verification, RBAC (`guest`, `user`, `admin`), and downstream orchestration.
3. **Authentication Service (`services/auth/`, port `4001`)**: Express + MongoDB (`users`, `refresh_tokens`), Argon2id (`crypto.argon2`), JWT access tokens (`HS256`), HttpOnly refresh cookies (`ss_refresh_token`), CSRF origin/header validation, and admin user management.
4. **ML FastAPI Service (`backend/`, `src/`, `models/`, port `8000`)**: Python FastAPI + Scikit-learn inference and analytics over `student_data_original.csv` (`395 x 33`) and `models/midterm_pipeline.joblib`.
5. **Prediction History Service (`services/history/`, port `4002`)**: Express + MongoDB (`prediction_history`), strict server-side `user_id` ownership / IDOR defense, filtering, pagination, and stats aggregation.

---

## 3. Exact Files Changed

### Modified
- `frontend/src/services/api.js` — Added `{ omitAuthHeader }` option (never forwarded to `fetch()`), optional chaining on `import.meta.env?.VITE_API_URL`, and `omitAuthHeader: true` + `skipAutoRefresh: true` on `register`, `login`, `refreshSession`, and `logout`.
- `frontend/src/pages/LoginPage.jsx` — Replaced inline `sanitizeRedirectPath` with hardened `sanitizeRedirectPath` imported from `frontend/src/utils/redirect.js`.
- `frontend/package.json` — Bumped `react-router-dom` specifier from `^6.28.0` to `^6.30.6` and added `"test": "node --test tests/*.test.mjs"`.
- `frontend/pnpm-lock.yaml` — Updated lockfile specifier to `^6.30.6` (`react-router-dom@6.30.6`, `react-router@6.30.6`).
- `services/gateway/src/middleware.js` — Exempted `POST` `/api/auth/refresh`, `/auth/refresh`, `/api/auth/logout`, and `/auth/logout` from global Bearer JWT rejection while keeping `req.actor` as unauthenticated guest for those routes.
- `services/gateway/src/app.js` — Added `forwardAuthHeader` option to `buildInternalHeaders` / `proxySimple` and disabled forwarding stale `Authorization` headers on `/register`, `/login`, `/refresh`, and `/logout`, while preserving forwarding of `cookie`, `origin`, `referer`, `sec-fetch-site`, `x-requested-with`, `x-client-content-type`, and `x-internal-service-token`.
- `services/auth/src/app.js` — Replaced read-then-write refresh rotation with atomic compare-and-set (`updateOne`) consumption, added `tokenIdOverride` support in `issueSessionTokens`, added reuse-detection family revocation on CAS loss, and added fail-closed error handling if successor creation fails after consumption.
- `services/auth/tests/auth.test.js` — Enhanced in-memory test collection (`$gt`, `$gte`, `$lte`, `$ne`, `$and`) and added deterministic concurrency, expiration, disabled-account, password-change, and DB-failure tests.
- `services/gateway/tests/gateway.test.js` — Enhanced in-memory test collection (`$gt`, `$ne`, `modifiedCount`) and added Gateway refresh/logout with expired Bearer token, CSRF/form-encoded rejection, CORS restriction, and rate-limit tests.
- `README.md` — Rewritten to document the four-service + Frontend architecture, Windows PowerShell startup/test commands, `.env.example` mapping, security/role model, and ML integrity guarantees.

### Added
- `frontend/src/utils/redirect.js` — Hardened `sanitizeRedirectPath()` rejecting external URLs, protocol-relative paths, backslashes, control characters, malformed encodings, and encoded slash/backslash bypasses (`%2f`, `%5c`, `%252f`, etc.).
- `frontend/tests/security.test.mjs` — Automated unit tests for `sanitizeRedirectPath()` and `api.js` (`omitAuthHeader`, no option leak to `fetch`, single-flight 401 retry, no recursive refresh).
- `.github/workflows/ci.yml` — Automated GitHub Actions CI workflow covering `python-ml`, `auth-service`, `gateway-service`, `history-service`, and `frontend`.

---

## 4. Refresh-Token Root Cause & Remediation (P0)

### Root Cause
1. In `frontend/src/services/api.js`, `rawFetch()` unconditionally retrieved the current access token from `tokenProvider()` and attached `Authorization: Bearer <token>`, including during `api.refreshSession()` and `api.logout()`.
2. In `services/gateway/src/middleware.js`, `resolveActorMiddleware()` ran globally before all routes and rejected any request carrying an expired Bearer JWT with HTTP `401` before the request could reach Auth Service.
3. Consequently, once an access token expired, the frontend's automatic `401 -> refreshSession()` recovery attached the expired Bearer token to `POST /api/auth/refresh`, Gateway rejected it with `401`, and `AuthContext.refresh()` cleared the user's session instead of rotating the HttpOnly refresh cookie.

### Remediation
- **Frontend (`frontend/src/services/api.js`)**: `rawFetch()` and `request()` accept `{ omitAuthHeader = false }` outside the `fetch()` options object. When `omitAuthHeader` is `true`, `tokenProvider()` is not consulted and `Authorization` headers are stripped. `refreshSession()`, `logout()`, `login()`, and `register()` all pass `{ skipAutoRefresh: true, omitAuthHeader: true }`. Single-flight locking in `frontend/src/context/AuthContext.jsx` (`refreshInFlightRef`) is preserved.
- **API Gateway (`services/gateway/src/middleware.js` & `src/app.js`)**: `resolveActorMiddleware()` skips Bearer verification only for `POST` requests to normalized paths `/api/auth/refresh`, `/auth/refresh`, `/api/auth/logout`, and `/auth/logout` (setting `req.actor` to guest), and `proxySimple` sets `forwardAuthHeader: false` on auth cookie endpoints. Protected routes (`/api/auth/me`, `/api/auth/change-password`, `/api/predictions/*`, `/api/admin/*`, etc.), JSON content-type enforcement (`415`), rate limiting, and Auth Service CSRF + `x-internal-service-token` checks remain fully active.

---

## 5. Refresh-Token Concurrency Strategy (P0)

### Strategy & Implementation
- Rather than relying on a preceding `findOne()` check or MongoDB multi-document transactions (which fail on standalone local MongoDB instances lacking a replica set), `POST /auth/refresh` in `services/auth/src/app.js` uses an **atomic compare-and-set (CAS)** `updateOne` conditional update:
  ```js
  dbManager.refreshTokens().updateOne(
    {
      token_id: tokenDoc.token_id,
      token_hash: tokenHash,
      revoked_at: null,
      expires_at: { $gt: now },
    },
    {
      $set: {
        revoked_at: now,
        replaced_by_token_id: replacementTokenId,
      },
    }
  )
  ```
- **Single-Winner Guarantee:** Only a request receiving `matchedCount === 1 && modifiedCount === 1` may invoke `issueSessionTokens()` and create a successor token (`replacementTokenId`).
- **Concurrency & Reuse Policy:** If a simultaneous or replayed request fails the CAS (`matchedCount !== 1 || modifiedCount !== 1`) and the token record now has `revoked_at` set, Auth Service treats this as token reuse/concurrent replay, revokes all unrevoked tokens in `family_id`, clears the refresh cookie, and returns `401` (`"Refresh token reuse detected. Session family revoked."`). Any affected user must re-authenticate via `/login`.
- **Failure Handling:** Because `revoked_at` is committed before `issueSessionTokens()` inserts the successor, a database failure during successor creation never reactivates the old token; Auth Service clears the cookie and returns a safe `500` (`"Token refresh failed."`) without exposing internal database errors.

---

## 6. React Router Resolved Versions & Audit Results (P1)

- **`frontend/package.json`:** Updated `"react-router-dom": "^6.30.6"` (staying strictly on v6; no v7/v8 migration).
- **Resolved Versions (`frontend/pnpm-lock.yaml`):**
  - `react-router-dom`: `6.30.6`
  - `react-router`: `6.30.6`
  - `@remix-run/router`: `1.23.4`
- **`pnpm --dir frontend audit` Result:** 2 moderate vulnerabilities remain reported on `react-router@6.30.6`:
  1. `GHSA-wrjc-x8rr-h8h6` — Open redirect via backslash in `<Link>` and `useNavigate` (`>=6.0.0 <7.18.0`, patched in `>=7.18.0`). Mitigated at the application layer in `sanitizeRedirectPath()` (`frontend/src/utils/redirect.js`) and verified by unit tests against external URLs, `//evil.example`, `/\evil.example`, `%2f`, `%5c`, `%252f`, and malformed inputs.
  2. `GHSA-337j-9hxr-rhxg` — Arbitrary Constructor Injection via `deserializeErrors()` in React Router SSR Hydration (`>=6.4.0 <7.18.0`, patched in `>=7.18.0`). Not applicable to this client-only `BrowserRouter` SPA (no SSR hydration / `deserializeErrors()` usage).
- **Node Services Audits (`pnpm --dir services/{auth,gateway,history} audit`):** `No known vulnerabilities found` in all three services.

---

## 7. README & CI Changes (P1)

- **`README.md`:** Updated to document all five runtime components, MongoDB collection ownership, internal service authentication, exact Windows PowerShell startup/test/build commands matching `package.json` scripts, `.env.example` mapping, cross-service shared secrets (`JWT_ACCESS_SECRET`, `INTERNAL_SERVICE_SECRET`), production cookie/HTTPS settings, RBAC, token lifecycle/concurrency policy, and ML anti-leakage rules.
- **`.github/workflows/ci.yml`:** Added 5 independent jobs:
  - `python-ml`: Python 3.12, `MPLBACKEND=Agg`, `MONGODB_URI=""`, `pytest -v`.
  - `auth-service`: Node 24, pnpm 9, `--frozen-lockfile`, `test`, `audit`.
  - `gateway-service`: Node 24, pnpm 9, installs `auth`, `history`, `gateway` frozen lockfiles (needed for Gateway integration imports), `test`, `audit`.
  - `history-service`: Node 24, pnpm 9, `--frozen-lockfile`, `test`, `audit`.
  - `frontend`: Node 24, pnpm 9, `--frozen-lockfile`, `test`, `build`, `audit --audit-level=high`.

---

## 8. Security Tests & Actual Results

All implemented security regression tests passed after the final edit:

- **Refresh Flow via Gateway (`services/gateway/tests/gateway.test.js`):**
  - Refresh succeeds with valid HttpOnly cookie even when expired Bearer JWT is attached (`200`), returns new access token (`200` on `/api/auth/me`), rotates HttpOnly cookie, revokes old refresh token (`401` on replay), rejects old expired JWT on protected endpoints (`401`), rejects missing/invalid refresh cookies (`401`), rejects `sec-fetch-site: cross-site` + untrusted origin (`403`), rejects `application/x-www-form-urlencoded` (`415`), and supports `/api/auth/logout` and `/auth/logout` without valid access tokens (`200`).
- **Concurrency & Rotation (`services/auth/tests/auth.test.js`):**
  - Deterministic barrier forcing two simultaneous `POST /auth/refresh` requests to read the unrevoked token simultaneously yielded `[200, 401]`, verified atomic CAS filter (`token_id`, `token_hash`, `revoked_at: null`, `expires_at: { $gt }`), created exactly 1 replacement token, revoked the family on concurrent replay, and verified expired tokens (`401`), disabled accounts (`403`), password-change session invalidation (`401`), and successor DB insert failures (`500` without reactivating old token).
- **E2E AuthZ, CORS, Rate Limiting (`services/gateway/tests/gateway.test.js` & `services/history/tests/history.test.js`):**
  - Verified public registration hardcodes `role: "user"` and blocks `role: "admin"` (`400`), spoofed internal headers stripped, IDOR blocked (`404`), password change / admin demotion / account disable immediately invalidate active JWTs (`401`/`403`), internal services fail closed without `x-internal-service-token` (`403`/`503`), malformed JSON returns safe JSON `400`, CORS omits `Access-Control-Allow-Origin` for unconfigured origins, and Gateway auth rate limiter triggers HTTP `429`.
- **Frontend Security (`frontend/tests/security.test.mjs`):**
  - Verified `omitAuthHeader: true` prevents sending `Authorization` on `refreshSession()`/`logout()`, `omitAuthHeader`/`skipAutoRefresh` are never forwarded to `fetch()`, 401 triggers single-flight refresh and retries once with the fresh token, 401 on `refreshSession()` does not recurse, and `sanitizeRedirectPath()` blocks all malicious redirect vectors.
- **Live Local Integration Harness (`live_integration.mjs` against real `uvicorn` ML FastAPI on port `18099` + live Auth, History, Gateway HTTP servers):**
  - Verified Guest, Normal User, Admin, and Offline MongoDB flows end-to-end (`LIVE_INTEGRATION_ALL_PASSED`).

---

## 9. Python Test Results & ML / Dataset Integrity Verification

- **Pytest Command:** `$env:MPLBACKEND="Agg"; .\.venv\Scripts\python.exe -m pytest -v`
- **Result:** **25 passed, 4 warnings in 35.65s** (`test_audit.py`, `test_backend_api.py`, `test_ml_service_decoupled.py`, `test_mongodb_integration.py`, `test_phase8.py`, `test_pipeline.py`, `test_ui_app.py`).
- **Observed Dataset & Artifact Integrity (Unmodified):**
  - `student_data_original.csv`: `(395, 33)`, SHA-256 `659f3984643c2def53ba5e49f551c6ce3657039f9c25306cacb8f43b818a5190`.
  - Target `result = 1 if G3 >= 10 else 0`: `{1: 265, 0: 130}` (67.1% pass / 32.9% failure).
  - `models/midterm_pipeline.joblib`: SHA-256 `4217f9530b3bbbc44a2b1917bbf260c8d167d0790c0aebf26f04dce4c03d44e4`.
  - `models/midterm_metadata.json`: SHA-256 `b89bfb84b030621b913a2d47160a93a1f1a180d4b027603ec4524239c803e630`.
  - Early feature schema: `30` features (`G1`, `G2`, `G3` excluded).
  - Mid-Term feature schema: `31` features (`G1` included; `G2`, `G3` excluded).
- **Observed Evaluation Metrics & Minority-Class (`Failure = 0`) Performance:**
  - *Early Held-Out Split (80/20 stratified, `n_test = 79`, threshold `0.50`):*
    - **Decision Tree:** Acc `0.6709`, ROC-AUC `0.623`, Failure Recall `0.2692`, Failure Precision `0.50`, Failure F1 `0.35`, CM `[[7, 19], [7, 46]]`.
    - **Random Forest (`0.50`):** Acc `0.6329`, ROC-AUC `0.6372`, Failure Recall `0.1154`, Failure Precision `0.3333`, Failure F1 `0.1714`, CM `[[3, 23], [6, 47]]`.
    - **Logistic Regression:** Acc `0.6582`, ROC-AUC `0.5885`, Failure Recall `0.3462`, Failure Precision `0.4737`, Failure F1 `0.40`, CM `[[9, 17], [10, 43]]`.
    - **KNN:** Acc `0.6329`, ROC-AUC `0.5657`, Failure Recall `0.1923`, Failure Precision `0.3846`, Failure F1 `0.2564`, CM `[[5, 21], [8, 45]]`.
  - *Early Production Model (`Random Forest @ threshold 0.30`):*
    - Acc `0.5949`, ROC-AUC `0.6372`, Failure Recall `0.5385`, Failure Precision `0.4118`, Failure F1 `0.4667`, CM `[[14, 12], [20, 33]]`. *(Note: lowering threshold to `0.30` improves minority-class recall from `0.1154` to `0.5385` at the cost of 20 false alarms out of 53 passing test students.)*
  - *Mid-Term Production Model (`LogReg_L2_C0.3_Bal @ threshold 0.50`, Strict Nested 5x5 CV `n = 395`):*
    - Acc `0.8304`, ROC-AUC `0.924`, Failure Recall `0.8385`, Failure Precision `0.7146`, Failure F1 `0.7649`, CM `[[109, 21], [46, 219]]`.
  - Rule-based `explain_student_inputs()` text remains descriptive guidance only and is not SHAP or causal inference.

---

## 10. Node Service Test Results

- **Auth Service (`pnpm --dir services/auth test`):** **5 passed, 0 failed** (`2291.5ms`).
- **API Gateway (`pnpm --dir services/gateway test`):** **3 passed, 0 failed** (`2062.6ms`).
- **Prediction History Service (`pnpm --dir services/history test`):** **3 passed, 0 failed** (`376.8ms`).
- **Frontend Security Tests (`pnpm --dir frontend test`):** **2 passed, 0 failed** (`82.9ms`).

---

## 11. Frontend Build Result

- **Command:** `pnpm --dir frontend build` (`vite build`, Vite `6.4.6`)
- **Result:** **PASS** (`2026 modules transformed`, `dist/index.html 0.47 kB`, `dist/assets/index-C1cA61gs.css 28.75 kB`, `dist/assets/index-BHr6QJla.js 717.91 kB`, built in `2.43s`).

---

## 12. MongoDB Verification Type

- **Verified:** **Isolated in-memory MongoDB store** (for Auth, History, Gateway, and live integration tests) and **offline/unconfigured MongoDB** (`MONGODB_URI=""` for Python ML/FastAPI & offline resilience tests).
- **Not Verified (Pending):** **Live MongoDB Atlas cluster** (`mongodb+srv://...`) and local standalone `mongod` on port `27017` were not available/configured in this environment (`MONGODB_URI` is empty in `.env`, and TCP `127.0.0.1:27017` is closed). Live Atlas connectivity and Atlas index/query execution remain pending until Atlas credentials are supplied.

---

## 13. Remaining Vulnerabilities & Limitations

1. **React Router v6 Moderate Advisories (`GHSA-wrjc-x8rr-h8h6`, `GHSA-337j-9hxr-rhxg`):** Upstream fixes require `react-router >= 7.18.0`, which is excluded by the v6 retention constraint. Client-side open-redirect risk is mitigated via `sanitizeRedirectPath()`, and SSR hydration injection is non-applicable to this `BrowserRouter` SPA.
2. **Local `pnpm@12.6.0` vs `pnpm@9` in CI:** Running `pnpm --dir frontend install --frozen-lockfile` under local `pnpm@12.6.0` exits `1` with `ERR_PNPM_IGNORED_BUILDS` on `esbuild@0.25.12` (despite `frontend/pnpm-workspace.yaml` containing `onlyBuiltDependencies`, because pnpm 12 prefers `allowBuilds`); CI is pinned to `pnpm@9` (`lockfileVersion: '9.0'`).
3. **MongoDB Atlas / Strix / CI Runner:** Live Atlas cluster testing, GitHub Actions workflow execution, and Strix DAST scanning were not executed in this environment.

---

## 14. Confirmation That Protected ML Files Were Not Modified

Confirmed via `git status --short`: `student_data_original.csv`, `src/`, `models/`, and `backend/` have **zero modifications**.

---

## 15. Exact Commands Used to Reproduce Verification

```powershell
# From student_success_ml_app/
$env:MPLBACKEND="Agg"
.\.venv\Scripts\python.exe -m pytest -v
pnpm --dir services/auth test
pnpm --dir services/gateway test
pnpm --dir services/history test
pnpm --dir frontend test
pnpm --dir frontend build
pnpm --dir frontend audit
pnpm --dir services/auth audit
pnpm --dir services/gateway audit
pnpm --dir services/history audit
git status --short
```
