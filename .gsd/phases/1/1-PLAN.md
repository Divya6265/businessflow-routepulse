---
phase: 1
plan: 1
wave: 1
depends_on: []
files_modified:
  - .gitignore
  - .env.example
  - .env
  - .prettierrc.json
  - eslint.config.mjs
  - package.json
  - pnpm-workspace.yaml
  - tsconfig.base.json
  - docker-compose.yml
  - postgres/init/01-roles.sql
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Git repository is initialized on main branch with .env excluded by .gitignore"
    - "pnpm is enabled on the host and workspace root configuration enforces TypeScript strict mode and linting"
    - "PostgreSQL 16 (with NOBYPASSRLS role app_runtime and dev/test databases), MinIO, and Mailpit are running and pass health checks"
  artifacts:
    - "pnpm-workspace.yaml and package.json define workspace globs and root scripts"
    - "tsconfig.base.json configures strict: true"
    - "docker-compose.yml defines postgres, minio, minio-init, and mailpit services"
    - "postgres/init/01-roles.sql creates NOBYPASSRLS app_runtime role and pre-creates pgboss schema grants"
  key_links:
    - "postgres/init/01-roles.sql executes on initial PostgreSQL container boot via /docker-entrypoint-initdb.d"
    - ".env separates MIGRATION_DATABASE_URL (owner) from DATABASE_URL (app_runtime NOBYPASSRLS)"
---

# Plan 1.1: Git, Root Workspace & Docker Infrastructure Bootstrap

## Objective
Initialize Git, enable `pnpm` on Windows, configure root workspace tooling (`pnpm-workspace.yaml`, `tsconfig.base.json` with `strict: true`, ESLint/Prettier, `.env.example`/`.env`), and start Docker Compose (PostgreSQL 16 with `NOBYPASSRLS` runtime role `app_runtime`, MinIO, and Mailpit) so downstream plans have verified local infrastructure.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-001`, `DECISION-002`, `DECISION-003`, `DECISION-007`)
- `.gsd/phases/1/RESEARCH.md` (§1, §3)
- `docs/04-development/SETUP.md`

## Tasks

<task type="auto">
  <name>Initialize Git, enable pnpm, and create root workspace config and .env files</name>
  <files>
    .gitignore
    .env.example
    .env
    .prettierrc.json
    eslint.config.mjs
    package.json
    pnpm-workspace.yaml
    tsconfig.base.json
  </files>
  <action>
    Initialize version control, enable `pnpm`, and write root workspace configuration files.

    Steps:
    1. Run `git init -b main` (if `.git` does not yet exist).
    2. Enable `pnpm` via `corepack enable` and `corepack prepare pnpm@10.6.5 --activate` (fallback to `npm install -g pnpm@10` if Corepack shims fail on Windows), and verify `pnpm -v`.
    3. Create `.gitignore` excluding `node_modules/`, `.env`, `.env.local`, `.env.*.local`, `dist/`, `.next/`, `coverage/`, `playwright-report/`, `test-results/`, `*.tsbuildinfo`, and local Docker volume data.
    4. Create `pnpm-workspace.yaml` with `apps/*` and `packages/*`.
    5. Create root `package.json` (`"private": true`, `"packageManager": "pnpm@10.6.5"`) with scripts: `typecheck`, `lint`, `format:check`, `test`, `test:e2e`, `build`, `db:generate`, `db:migrate`, `db:migrate:test`, `db:seed`.
    6. Create `tsconfig.base.json` (`strict: true`, `target: "ES2022"`, `esModuleInterop: true`, `skipLibCheck: true`, `forceConsistentCasingInFileNames: true`, `resolveJsonModule: true`, `isolatedModules: true`).
    7. Create `.prettierrc.json` and root `eslint.config.mjs` (flat config with `@eslint/js`, `typescript-eslint`, `eslint-config-prettier`).
    8. Create `.env.example` and copy to `.env` (untracked) defining `MIGRATION_DATABASE_URL`, `DATABASE_URL` (`app_runtime`), `TEST_MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL` (`app_runtime`), `JWT_ACCESS_SECRET`, `COOKIE_SECRET`, `APP_URL=http://localhost:3000`, `API_URL=http://localhost:4000`, `CORS_ORIGIN=http://localhost:3000`, `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_FROM=no-reply@businessflow.local`, `S3_ENDPOINT=http://localhost:9000`, `S3_BUCKET=businessflow-dev`, `S3_ACCESS_KEY=minioadmin`, `S3_SECRET_KEY=minioadmin`.

    AVOID: Tracking `.env` in Git or creating npm/yarn lockfiles (`SETUP.md` §4–5).
    USE: Distinct owner (`MIGRATION_DATABASE_URL`) and `NOBYPASSRLS` (`DATABASE_URL`) connection strings (`DECISION-007`).
  </action>
  <verify>
    git status
    pnpm -v
    Test-Path .env.example
    Test-Path tsconfig.base.json
  </verify>
  <done>Git initialized on `main`, `pnpm` works, `.env` is ignored, and root workspace configs are created.</done>
</task>

<task type="auto">
  <name>Create Docker Compose stack, PostgreSQL NOBYPASSRLS init SQL, and verify running services</name>
  <files>
    docker-compose.yml
    postgres/init/01-roles.sql
  </files>
  <action>
    Set up local PostgreSQL 16 (with `app_runtime` `NOBYPASSRLS` role), MinIO, and Mailpit containers and verify connectivity.

    Steps:
    1. Create `postgres/init/01-roles.sql`:
       - Create `app_runtime` role (`LOGIN PASSWORD 'app_runtime_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`).
       - Create `businessflow_routepulse_test` database owned by `postgres`.
       - In both `businessflow_routepulse` and `businessflow_routepulse_test`, grant `CONNECT` on DB and `USAGE` on schema `public` to `app_runtime`, and pre-create `pgboss` schema owned by `postgres` with `USAGE` granted to `app_runtime`.
    2. Create `docker-compose.yml` with:
       - `postgres` (`postgres:16-alpine`, port `5432`, `POSTGRES_USER=postgres`, `POSTGRES_PASSWORD=postgres`, `POSTGRES_DB=businessflow_routepulse`, mounting `./postgres/init:/docker-entrypoint-initdb.d:ro`, `pg_isready` healthcheck).
       - `minio` (`minio/minio:latest`, ports `9000`/`9001`, `minioadmin`/`minioadmin`) + `minio-init` (`minio/mc`) creating bucket `businessflow-dev`.
       - `mailpit` (`axllent/mailpit:latest`, ports `1025` SMTP and `8025` Web/REST API).
    3. Verify `docker info` and start services with `docker compose up -d`. Poll `docker compose ps`, PostgreSQL connectivity for `app_runtime` (`SELECT current_user, rolbypassrls FROM pg_roles WHERE rolname = 'app_runtime'`), Mailpit (`http://localhost:8025/api/v1/messages`), and MinIO (`http://localhost:9000/minio/health/live`).
    4. If `docker` is missing or Docker Desktop is stopped (and local PostgreSQL 16 + Mailpit + MinIO are unavailable), STOP cleanly and emit a `checkpoint:human-action` blocker instructing the user to start Docker Desktop or local services before resuming.

    AVOID: Giving `app_runtime` `SUPERUSER` or `BYPASSRLS` privileges (`DECISION-007`, `TESTING_STRATEGY.md` §2.4).
    USE: Docker init SQL provisioning separate owner and `NOBYPASSRLS` runtime roles (`RESEARCH.md` §3).
  </action>
  <verify>
    docker compose ps
    Invoke-RestMethod -Uri "http://localhost:8025/api/v1/messages" -Method Get
    Invoke-WebRequest -Uri "http://localhost:9000/minio/health/live" -UseBasicParsing
  </verify>
  <done>PostgreSQL 16 (with `app_runtime` `NOBYPASSRLS` + dev/test DBs), MinIO, and Mailpit are running and pass health checks.</done>
</task>

## Must-Haves
- [ ] Git repo initialized on `main` with `.env` ignored
- [ ] `pnpm` enabled and root workspace config + ESLint/Prettier + `tsconfig.base.json` (`strict: true`) created
- [ ] PostgreSQL 16 (`app_runtime` `NOBYPASSRLS`), MinIO, and Mailpit are running and verified

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
