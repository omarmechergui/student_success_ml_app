# Production Deployment Guide — Student Success Predictor

This guide describes how to build, deploy, secure, monitor, back up, update, and roll back the containerized **Student Success Predictor** Release Candidate.

---

## 1. Required Infrastructure

- **Container Runtime:** Linux host or VM with Docker Engine (`>= 24`) and Docker Compose v2 (`docker compose`).
- **Database:** MongoDB Atlas cluster (recommended) **or** a dedicated self-hosted MongoDB 7.0+ instance (`--profile local-db` in `docker-compose.yml` for single-node/testing).
- **TLS / Domain Termination:** Reverse proxy / load balancer (Nginx using [deploy/nginx/nginx.tls.conf.example](deploy/nginx/nginx.tls.conf.example), Caddy, Traefik, or cloud ALB/Ingress) terminating HTTPS (`TLS 1.2+`) in front of the `frontend` container.
- **Tooling Parity (for local/CI builds):** Node.js `>= 24.0.0`, `pnpm@12.6.0`, Python `3.12`.

---

## 2. Network Exposure Model

Only the `frontend` (Nginx reverse proxy) port (`APP_PORT`, default `8080`, behind your TLS terminator on `80`/`443`) is exposed on the host:

- `edge_net`: Connects `frontend` (Nginx) -> `gateway:8080`.
- `internal_net` (`internal: true`): Connects `gateway` -> `auth:4001`, `history:4002`, `ml:8000` (and optional `mongodb:27017`). None of `auth`, `history`, `ml`, or `mongodb` publish host ports.

> **Single-Replica Rate-Limiting Note:** `gateway` (`authRateLimiter`: 40 req/15 min, `predictRateLimiter`: 90 req/1 min) and `auth` (`authLimiter`: 25 req/15 min) use `express-rate-limit` with in-memory per-process stores. This architecture assumes a **single instance** of `gateway` and `auth` as defined in `docker-compose.yml`. Do **not** horizontally scale `gateway` or `auth` to multiple replicas without configuring a shared rate-limit store (e.g., Redis).

---

## 3. Configure Environment & Secrets

1. Copy `.env.production.example` to `.env.production` (excluded by `.gitignore`):
   ```powershell
   Copy-Item .env.production.example .env.production
   ```
2. Populate `.env.production` with:
   - `PUBLIC_APP_ORIGIN=https://your-domain.example`
   - `MONGODB_URI=mongodb+srv://...`
   - Independent strong random secrets for `JWT_ACCESS_SECRET` (`>= 32` chars) and `INTERNAL_SERVICE_SECRET` (`>= 16` chars).
   - `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`, `TRUST_PROXY=1`.
3. See [PRODUCTION_ENVIRONMENT.md](PRODUCTION_ENVIRONMENT.md) for full variable requirements.

---

## 4. Build Images

```bash
docker compose --env-file .env.production build
```

All services run as non-root users (`node` on Node 24 Alpine, `appuser` on Python 3.12 Slim, `nginx` UID 101 on `nginx-unprivileged:1.27-alpine`).

---

## 5. Start Services & Bootstrap Initial Admin

### With MongoDB Atlas
```bash
docker compose --env-file .env.production up -d
```

### With Self-Hosted Disposable/Local Docker MongoDB (`--profile local-db`)
Set `MONGODB_URI=mongodb://mongodb:27017/student_success_predictor` in `.env.production`, then:
```bash
docker compose --profile local-db --env-file .env.production up -d
```

### One-Time Admin Bootstrap (never exposed over HTTP)
```bash
docker compose --env-file .env.production exec \
  -e ADMIN_BOOTSTRAP_EMAIL="admin@your-domain.example" \
  -e ADMIN_BOOTSTRAP_PASSWORD="ReplaceWithStrongAdminPassword123!" \
  -e ADMIN_BOOTSTRAP_NAME="Platform Administrator" \
  auth node scripts/seed-admin.js
```

### Idempotent Original Dataset Import into MongoDB (`student_dataset_records` & `dataset_metadata`)
```powershell
# Dry-run validation without writing to MongoDB
.\.venv\Scripts\python.exe scripts\import_dataset_to_mongodb.py --dry-run

# Live idempotent import using MONGODB_URI from environment or .env
.\.venv\Scripts\python.exe scripts\import_dataset_to_mongodb.py
```

*(Note on Windows Docker Desktop: Docker Desktop Linux containers require WSL2 (`wsl.exe --install` + reboot) or Hyper-V enabled and Docker Desktop running before `docker compose build --no-cache` or `docker compose up` can execute.)*

---

## 6. Configure HTTPS & Domain

1. Provision TLS certificates (e.g. Let's Encrypt / ACM / enterprise CA).
2. Configure your edge Nginx / load balancer following `deploy/nginx/nginx.tls.conf.example`:
   - Redirect HTTP (`:80`) -> HTTPS (`:443`).
   - Enable `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
   - Forward `X-Forwarded-For`, `X-Forwarded-Proto: https`, and `Host` headers.
3. Ensure `PUBLIC_APP_ORIGIN` matches the exact `https://` origin users visit in the browser, and `COOKIE_SECURE=true`.

---

## 7. Verify Health & Readiness

```bash
# Public Nginx static edge health
curl -fsS http://127.0.0.1:${APP_PORT:-8080}/nginx-health

# Gateway aggregated liveness (returns 503 if ml, auth, or history is down)
curl -fsS http://127.0.0.1:${APP_PORT:-8080}/api/health

# Gateway readiness (returns 200 only when ml, auth DB, and history DB are all ready)
curl -fsS http://127.0.0.1:${APP_PORT:-8080}/api/ready
```

Check container status:
```bash
docker compose ps
```

After signing in as Admin, open `/admin/system` in the UI (or query `GET /api/admin/system-health` with the admin Bearer token) to confirm all services and MongoDB connections show `ok` / `connected`.

---

## 8. Inspect Logs Safely

All Node services emit structured JSON logs with `correlation_id`, `service`, `method`, `path`, `status`, and `duration_ms`. Passwords, JWTs, refresh cookies, internal tokens, and `MONGODB_URI` are never logged.

```bash
docker compose logs -f --tail=100 gateway auth history ml frontend
```

---

## 9. Backup, Restore & Data Retention

- **MongoDB Atlas:** Enable automated continuous cloud backups / scheduled snapshots for `student_success_predictor`. Test snapshot restoration into a staging cluster quarterly.
- **Self-Hosted / Logical Backup (`mongodump`):**
  ```bash
  # Backup (never commit backups to Git)
  mongodump --uri="$MONGODB_URI" --archive="backup-$(date +%Y%m%d-%H%M%S).gz" --gzip

  # Restore to staging/target DB
  mongorestore --uri="$MONGODB_URI" --archive="backup-YYYYMMDD-HHMMSS.gz" --gzip --drop
  ```
- **Retention:**
  - `refresh_tokens` automatically expire via MongoDB TTL index `ttl_expires_at` (`expires_at`).
  - `users` and `prediction_history` persist indefinitely until deleted by user/admin or retention policy.
  - `student_data_original.csv` and `models/midterm_pipeline.joblib` are immutable versioned artifacts in Git.

---

## 10. Safe Updates & Rollback

### Safe Update Procedure
1. Back up MongoDB (`mongodump` or Atlas snapshot).
2. Tag current images for instant rollback:
   ```bash
   docker compose images -q
   ```
3. Pull the new release commit/tag and verify tests in CI.
4. Rebuild and apply updates:
   ```bash
   docker compose --env-file .env.production build
   docker compose --env-file .env.production up -d
   ```
5. Verify `/api/ready`, `/api/health`, login/refresh flow, and guest/authenticated predictions.

### Rollback Procedure
1. Check out the previous known-good Git tag/commit (`git checkout <previous-tag>`).
2. Rebuild/restart containers from the previous release:
   ```bash
   docker compose --env-file .env.production up -d --build
   ```
3. Verify `curl -fsS http://127.0.0.1:${APP_PORT:-8080}/api/ready` returns `200`.
4. Only restore MongoDB from the pre-update snapshot if a breaking schema/data migration occurred (standard releases preserve backward-compatible `users`, `refresh_tokens`, and `prediction_history` schemas).

---

## 11. Concise Release Checklist

- [ ] `.env.production` created from `.env.production.example` with unique `JWT_ACCESS_SECRET` (>=32 chars) and `INTERNAL_SERVICE_SECRET` (>=16 chars).
- [ ] `MONGODB_URI` points to production MongoDB Atlas with IP allowlist and TLS enabled.
- [ ] `COOKIE_SECURE=true`, `PUBLIC_APP_ORIGIN=https://...`, `TRUST_PROXY=1`.
- [ ] `docker compose --env-file .env.production build` and `up -d` succeed; all containers report `(healthy)`.
- [ ] `GET /api/ready` returns `200 {"status":"ready"}`.
- [ ] Admin bootstrapped via `seed-admin.js` (no default/dev admin credentials).
- [ ] Guest, Normal User, and Admin smoke tests pass over HTTPS.
- [ ] Pre-release MongoDB backup verified.
