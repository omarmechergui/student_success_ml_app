# UX Role Simplification Report — Normal User vs. Admin

**Project:** `C:\Users\USER\Desktop\ml_miadmin\student_success_ml_app`  
**Date:** 2026-11-27  
**Architecture Preserved:** 4-Service Hybrid Microservices (`API Gateway :8080`, `Auth Service :4001`, `ML Service :8000`, `Prediction History Service :4002`) + React JSX (`5173`)

---

## 1. Role-Specific Navigation & Pages Shown

| Role | Visible Sidebar Links | Accessible Routes | Hidden from Navigation & Blocked by Route/API |
|---|---|---|---|
| **Guest** | `Dashboard`, `New Prediction` (plus header `Sign In` / `Register`) | `/`, `/predict`, `/login`, `/register` | `My Prediction History`, `My Profile`, `User Management`, `System Monitoring`, `Dataset Explorer`, `Model Comparison`, `Model Evaluation`, `Feature Importance`, `ML Learning Center` |
| **Normal User** | `Dashboard`, `New Prediction`, `My Prediction History`, `My Profile`, `Logout` | `/`, `/predict`, `/history`, `/profile` | `User Management`, `System Monitoring`, `Dataset Explorer`, `Model Comparison`, `Model Evaluation`, `Feature Importance`, `ML Learning Center`, infrastructure DB/CSV header pills |
| **Admin** | **Overview:** `Dashboard`, `New Prediction`, `My Profile`<br>**Users & History:** `User Management`, `Global Prediction History`<br>**Models & Dataset:** `Dataset Explorer`, `Model Comparison`, `Model Evaluation`, `Feature Importance`, `ML Learning Center`<br>**System:** `System Monitoring` | All routes including `/admin/users`, `/admin/system`, `/dataset`, `/models`, `/evaluation`, `/feature-importance`, `/learn`, `/history`, `/profile` | None — complete advanced workspace retained |

---

## 2. Simplified UX Changes by Page

- **Dashboard ([DashboardPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/DashboardPage.jsx)):**
  - **Normal User:** Personalized welcome message, simple purpose summary, prominent **"Make a Prediction"** CTA, 3 personal KPI cards (`My Saved Predictions`, `Likely to Pass`, `Needs Extra Support`), and clean `Recent Prediction History` table (`Date`, `Check Type`, `Result`, `Pass Chance`) — no technical ML comparison charts or metrics.
  - **Guest:** Clean welcome message, `"How It Works"`, student cohort context (`395 students — 67.1% pass rate`), `"Make a Prediction"` CTA, and `"Save Your Progress"` sign-in/register prompt.
  - **Admin:** Retains all 395-student KPIs, 4 analytics charts, `Verified Model Performance Overview`, and `Global Admin View` history charts.
- **Prediction ([PredictionPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/PredictionPage.jsx)):**
  - **Guest & Normal User:** Uses plain student language (`Check Student Academic Outlook`, `Start of Term (No Grades Yet)`, `Mid-Term (With 1st Grade)`), adds friendly field examples (`0 to 20 (e.g. 14)`), hides algorithm selector (`Logistic Regression / Decision Tree / KNN`) and internal thresholds (`0.30 / 0.50`), and displays plain-English `"What this means:"` interpretation alongside key factors and persistence notice (`Saved to My Prediction History` vs `Guest Prediction Complete (Not Saved)`).
  - **Admin:** Keeps full model comparison selector and threshold diagnostics.
- **Prediction History ([PredictionHistoryPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/PredictionHistoryPage.jsx)):**
  - **Normal User:** Simplified to `My Prediction History` showing `Date`, `Check Type`, `Result`, `Pass Chance`, `Inspect` (`Prediction Details` without `Model Version`, `Threshold`, or internal hash ID), and inline `Delete -> Confirm/Cancel`, with simple search and type/result filters (no `Model` filter dropdown or `prediction_id` clutter).
  - **Admin:** Shows `Global Prediction History`, `Model` filter, `Timestamp / ID`, `Model`, `Pass / Fail` + threshold, and MongoDB connection badge.
- **My Profile ([ProfilePage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/ProfilePage.jsx)):** Displays live user details from `GET /api/auth/me` and a password update form wired to `POST /api/auth/change-password`.
- **Admin System Monitoring ([AdminSystemPage.jsx](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/frontend/src/pages/AdminSystemPage.jsx)):** Admin-only view of all 4 microservices (`GET /api/admin/system-health`), Auth & History MongoDB connectivity + DB reconnect, and locked read-only ML governance settings.

---

## 3. Backend Authorization Enforcement ([services/gateway/src/app.js](file:///c:/Users/USER/Desktop/ml_miadmin/student_success_ml_app/services/gateway/src/app.js))

Hiding UI links is backed by strict server-side Gateway + downstream enforcement:
- **Admin-Only (`requireAdmin` -> `401` Guest, `403` Normal User):**
  - `GET /api/admin/users`, `PATCH /api/admin/users/:id/role`, `PATCH /api/admin/users/:id/status`
  - `GET /api/admin/system-health`, `GET /api/database/status`
  - `GET /api/dataset/overview`, `GET /api/dataset/preview`
  - `GET /api/models/metrics`, `GET /api/models/comparison`, `GET /api/models/:modelName/evaluation`
  - `GET /api/feature-importance/:modelName`, `GET /api/concepts`
- **Role-Filtered Endpoints:**
  - `GET /api/health` returns only public sanitized dataset metadata (`status`, `dataset`, `rows`, `columns`) — omits internal microservice list and MongoDB connection details.
  - `GET /api/dashboard` returns simplified public summary (`guest`) or simplified personal summary (`user`) with `model_comparison_overview` omitted unless `role === "admin"`.
  - `POST /api/predict` ignores custom comparison `model_name` for non-admins (always enforcing approved Early/Mid-Term behavior), persists only for authenticated roles, and never persists Guest predictions.
- **User History & IDOR:** All `/api/predictions/*` routes enforce `requireAuth` (`401` Guest) and server-side `user_id` scoping inside `services/history`.

---

## 4. Verification Results (Post-Final Edit)

| Check | Exact Result |
|---|---|
| `services/auth` (`pnpm test`) | **3 passed, 0 failed** (`1328.11ms`) |
| `services/history` (`pnpm test`) | **2 passed, 0 failed** (`361.33ms`) |
| `services/gateway` (`pnpm test`) | **1 passed, 0 failed** (`1179.83ms` — verified Guest `401` & User `403` across `/api/dataset/*`, `/api/models/*`, `/api/feature-importance/*`, `/api/concepts`, `/api/admin/*`, `/api/database/status`, stripped non-admin `/api/dashboard`, and Admin `200`) |
| `frontend` (`pnpm build`) | **Succeeded in `2.29s`** (`2025` modules transformed) |
| Python `pytest -v` | **25 passed, 0 failed** (`19.66s`) |
| Live 4-Service Browser QA | Passed all Guest, Normal Student User (`Alice Student`), Admin (`Chief Admin`), direct-URL RBAC blocking (`/dataset`, `/models`, `/evaluation`, `/feature-importance`, `/admin/users`, `/admin/system`), `/profile`, `/admin/system`, and `390x844` mobile drawer/overflow checks with **0 console errors, 0 uncaught page errors, and 0 unexpected HTTP `>= 400` requests** |
| Protected ML & Data Diff | Empty `git diff` across `src/`, `student_data_original.csv`, `models/midterm_pipeline.joblib`, `models/midterm_metadata.json`; zero commits or pushes made |
