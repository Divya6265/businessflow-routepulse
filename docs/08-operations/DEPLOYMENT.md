# Production Deployment Runbook

Deployment guide for **BusinessFlow + RoutePulse (`v1.0.0`)**.

## 1. Architecture Components

- **PostgreSQL 16** — Shared database/schema with Row-Level Security (`company_id`) and `pg-boss` job queues.
- **`apps/api` (NestJS)** — Built with `apps/api/Dockerfile`, listens on `PORT` (default `4000`), exposes `GET /api/v1/health`.
- **`apps/web` (Next.js App Router)** — Built with `apps/web/Dockerfile` (`NEXT_STANDALONE=true`), listens on `PORT` (default `3000`).
- **S3-Compatible Object Storage** — AWS S3, Cloudflare R2, or private MinIO bucket for Proof of Delivery (POD) and attachments.
- **SMTP Provider** — Resend, Postmark, Amazon SES, or Mailgun (replacing local Mailpit).

## 2. Database Role Setup (Critical for RLS)

Always separate the migration/owner role from the API runtime role so PostgreSQL RLS policies are enforced:

1. Provision a dedicated runtime role with `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, and **`NOBYPASSRLS`** (see `postgres/init/01-roles.sql` for the exact template; use a strong generated password in production).
2. Run migrations using the owner/migration URL (`MIGRATION_DATABASE_URL`):
   ```bash
   MIGRATION_DATABASE_URL="postgresql://owner:PASSWORD@db-host:5432/businessflow_routepulse" \
     pnpm --filter @workspace/api db:migrate
   ```
3. Configure `apps/api` to connect using the **`NOBYPASSRLS`** runtime role (`DATABASE_URL`).
4. Enable automated daily backups and point-in-time recovery (PITR) on PostgreSQL.

## 3. Environment Variables

### `apps/api`

| Variable | Required | Production Value / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `PORT` | No | `4000` (or platform-assigned port) |
| `APP_URL` | Yes | Public web URL (e.g. `https://app.example.com`) |
| `API_URL` | Recommended | Public API URL (e.g. `https://api.example.com`) |
| `CORS_ORIGIN` | Yes | Exact allowed origin(s), comma-separated. **Wildcard `*` is rejected in production.** |
| `SWAGGER_ENABLED` | No | Defaults to `false` when `NODE_ENV=production` |
| `DATABASE_URL` | Yes | `NOBYPASSRLS` runtime role connection string |
| `JWT_ACCESS_SECRET` | Yes | Random secret, ≥ 32 chars |
| `COOKIE_SECRET` | Yes | Random secret, ≥ 32 chars |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_FROM` | Yes | Production SMTP server and verified sender |
| `SMTP_USER` / `SMTP_PASS` | Usually | SMTP credentials if required by provider |
| `JOBS_POLLING_ENABLED` | No | `true` (default) to run `pg-boss` outbox workers |
| `S3_ENDPOINT` | Yes | S3/R2 endpoint URL |
| `S3_BUCKET` | Yes | Private bucket name |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | Yes | Bucket-scoped credentials |
| `S3_REGION` | No | Default `us-east-1` (use `auto` for Cloudflare R2) |
| `S3_FORCE_PATH_STYLE` | No | `true` for MinIO, `false` for AWS S3 / R2 virtual-host URLs |

### `apps/web`

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Yes (build-time) | Public API base URL ending in `/api/v1` (e.g. `https://api.example.com/api/v1`) |

## 4. Building Production Images

From the repository root:

```bash
docker build -f apps/api/Dockerfile -t businessflow-api:v1.0.0 .
docker build -f apps/web/Dockerfile \
  --build-arg NEXT_PUBLIC_API_URL=https://api.example.com/api/v1 \
  -t businessflow-web:v1.0.0 .
```

## 5. Pre-Launch Checklist

- [ ] TLS/HTTPS enabled for both web and API domains (`HttpOnly` + `Secure` refresh cookies).
- [ ] `MIGRATION_DATABASE_URL` migrations executed before starting new API containers.
- [ ] API uses a `NOBYPASSRLS` PostgreSQL role (verify `rolbypassrls = false`).
- [ ] `SWAGGER_ENABLED` is unset or `false`.
- [ ] `CORS_ORIGIN` contains only trusted app origin(s), no `*`.
- [ ] Fresh random `JWT_ACCESS_SECRET` and `COOKIE_SECRET` configured (≥ 32 chars each).
- [ ] S3/R2 bucket is private (no public read access); POD files served via presigned URLs.
- [ ] SMTP verified end-to-end (account verification + team invitation emails).
- [ ] `GET /api/v1/health` returns `200 OK` after deployment.
