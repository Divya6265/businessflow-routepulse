---
phase: 1
plan: 1
status: complete
completed_at: 2026-12-14T12:07:00+05:30
---

# Summary: Plan 1.1 — Git, Root Workspace & Docker Infrastructure Bootstrap

## Results
- 2/2 tasks completed (`e0bc685` + Task 2 Docker Compose & PostgreSQL `NOBYPASSRLS` init SQL).
- Docker Compose infrastructure (`postgres:16-alpine`, `cgr.dev/chainguard/minio:latest`, `axllent/mailpit:latest`) is started and healthy, `bf_rp_minio_init` exited `0` (`Bucket created successfully local/businessflow-dev`), and `app_runtime` (`rolsuper = f`, `rolbypassrls = f`, `pgboss_usage = t`) is verified on both `businessflow_routepulse` and `businessflow_routepulse_test`.

## Tasks Completed
| Task | Description | Commit | Status |
|---|---|---|---|
| 1 | Initialize Git, enable pnpm, and create root workspace config and .env files | `e0bc685` | ✅ Committed |
| 2 | Create Docker Compose stack, PostgreSQL NOBYPASSRLS init SQL, and verify running services | Pending commit | ✅ Verified |

## Deviations Applied
- **[Rule 3 - Blocking] PostgreSQL Host Port `5433` Override:** Native Windows service `postgresql-x64-19` is listening on port `5432`. To avoid a port conflict without altering host services, `docker-compose.yml` maps `${POSTGRES_PORT:-5432}:5432`, untracked `.env` sets `POSTGRES_PORT=5433` and updates `MIGRATION_DATABASE_URL`, `DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL`, and `TEST_DATABASE_URL` to `localhost:5433`, and `.env.example` remains at `5432`.
- **[Rule 3 - Blocking] MinIO Container Image Replacement (`cgr.dev/chainguard/minio:latest`):** Docker Hub repositories `minio/minio:latest` and `minio/mc:latest` returned `pull access denied for minio/mc, repository does not exist or may require 'docker login'` and `pull access denied for minio/minio, repository does not exist or may require 'docker login'`. Switched both `minio` and `minio-init` in `docker-compose.yml` to `cgr.dev/chainguard/minio:latest` (which contains `/usr/bin/minio`, `/usr/bin/mc`, and `/bin/sh`) and updated `minio` healthcheck to `mc alias set local http://127.0.0.1:9000 "$$MINIO_ROOT_USER" "$$MINIO_ROOT_PASSWORD" >/dev/null 2>&1 && mc ready local`.

## Files Changed

### Committed (`e0bc685`)
- `.gitignore`, `pnpm-workspace.yaml`, `package.json`, `tsconfig.base.json`, `.prettierrc.json`, `eslint.config.mjs`, `.env.example` (left at port `5432`).

### Local / Untracked Changes on Disk (Uncommitted Pending Final Verification)
- `.env` *(ignored by `.gitignore`)* — added `POSTGRES_PORT=5433` and updated `MIGRATION_DATABASE_URL`, `DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL`, and `TEST_DATABASE_URL` to port `5433`.
- `docker-compose.yml` — updated `postgres` port mapping to `${POSTGRES_PORT:-5432}:5432` (resolves to `5433:5432` via `.env`), switched `minio` and `minio-init` to `cgr.dev/chainguard/minio:latest`, and configured MinIO healthcheck with `mc alias set` + `mc ready local`.
- `postgres/init/01-roles.sql` — creates `app_runtime` (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`), creates `businessflow_routepulse_test`, and grants `CONNECT` + `USAGE` on `public` and pre-created `pgboss` schema in both databases.

## Verification

### Task 1 (`Passed` in commit `e0bc685`)
- `git log --oneline -5` → `e0bc685 chore(phase-1): initialize git and root pnpm workspace config`.

### Task 2 (`Passed`)
- `docker compose config` → Exit code `0`; `postgres` published port `"5433"` → target `5432`.
- `docker compose ps -a` → `bf_rp_mailpit` (`Up (healthy)`, `1025/8025`), `bf_rp_minio` (`Up (healthy)`, `9000-9001`), `bf_rp_minio_init` (`Exited (0)`), `bf_rp_postgres` (`Up (healthy)`, `5433->5432`).
- `docker logs bf_rp_minio_init` → `Added local successfully.`, `Bucket created successfully local/businessflow-dev.`, `MinIO bucket businessflow-dev ensured.`
- `Invoke-RestMethod -Uri "http://localhost:8025/api/v1/messages" -Method Get` → Exit code `0` (`total: 0, count: 0, messages_count: 0`).
- `Invoke-WebRequest -Uri "http://localhost:9000/minio/health/live" -UseBasicParsing` → Exit code `0` (`StatusCode: 200`, `StatusDescription: OK`).
- `docker exec -it bf_rp_postgres psql -U app_runtime -d businessflow_routepulse -c "SELECT current_user, current_database(), rolsuper, rolbypassrls, has_schema_privilege('app_runtime', 'pgboss', 'USAGE') AS pgboss_usage FROM pg_roles WHERE rolname = 'app_runtime';"` → `app_runtime | businessflow_routepulse | f | f | t`.
- `docker exec -it bf_rp_postgres psql -U app_runtime -d businessflow_routepulse_test -c "SELECT current_database(), has_schema_privilege('app_runtime', 'pgboss', 'USAGE') AS pgboss_usage;"` → `businessflow_routepulse_test | t`.

## Wave 1 Snapshot
- **Objective:** Bootstrap Git, `pnpm` workspace root configs, and local Docker infrastructure (PostgreSQL 16 `NOBYPASSRLS`, MinIO, Mailpit).
- **Verification:** All services healthy; `businessflow-dev` bucket created; `app_runtime` role verified non-superuser (`rolsuper = f`), `NOBYPASSRLS` (`rolbypassrls = f`), with `USAGE` on `pgboss` in both dev and test DBs.
- **Next Wave TODO:** Execute `2-PLAN.md` (Wave 2: workspace package manifests, strict TS configs, and `pnpm-lock.yaml`).
