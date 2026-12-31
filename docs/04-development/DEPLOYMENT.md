# Production Deployment Guide

This guide covers deploying **BusinessFlow + RoutePulse** (`apps/api`, `apps/web`, PostgreSQL 16, S3-compatible storage, SMTP, and Razorpay).

---

## 1. Recommended Stack

| Layer | Recommended Host | Notes |
|---|---|---|
| **Web (`apps/web`)** | **Vercel** | Build command: `pnpm --filter @workspace/shared build && pnpm --filter @workspace/web build`; Root dir: repo root or `apps/web` |
| **API (`apps/api`)** | **Railway** or **Render** | Uses `apps/api/Dockerfile` (exposes port `4000`, healthcheck `/api/v1/health`) |
| **Database** | **Managed PostgreSQL 16** (Neon / Supabase / Railway Postgres) | Requires two roles: owner (`MIGRATION_DATABASE_URL`) and `NOBYPASSRLS` runtime (`DATABASE_URL`) |
| **Object Storage** | **Cloudflare R2** / **AWS S3** / **MinIO** | Private bucket for POD proofs and expense receipts (presigned URLs) |
| **Email (SMTP)** | **Resend** / **Postmark** / **SES** | Used for email verification, password reset, and team invitations |

---

## 2. Environment Variables

### API (`apps/api`)

| Variable | Required | Example / Notes |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `PORT` | Yes | `4000` |
| `APP_URL` | Yes | `https://app.yourdomain.com` |
| `CORS_ORIGIN` | Yes | `https://app.yourdomain.com` (never `*` in production) |
| `SWAGGER_ENABLED` | Yes | `false` |
| `DATABASE_URL` | Yes | `postgresql://app_runtime:<pw>@<host>:5432/<db>` (`NOBYPASSRLS`) |
| `MIGRATION_DATABASE_URL` | Migrations | `postgresql://<owner>:<pw>@<host>:5432/<db>` |
| `JWT_ACCESS_SECRET` | Yes | Min 32 random chars (`openssl rand -hex 32`) |
| `COOKIE_SECRET` | Yes | Min 32 random chars (`openssl rand -hex 32`) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_FROM` | Yes | Provider SMTP settings (+ `SMTP_USER` / `SMTP_PASS`) |
| `S3_ENDPOINT` / `S3_REGION` / `S3_BUCKET` | Yes | R2 / S3 / MinIO endpoint & private bucket |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | Yes | Storage credentials |
| `S3_FORCE_PATH_STYLE` | Yes | `true` for MinIO, `false` for AWS S3 / R2 virtual-host |
| `RAZORPAY_KEY_ID` | Optional | Live/test Razorpay Key ID |
| `RAZORPAY_KEY_SECRET` | Optional | Live/test Razorpay Key Secret |
| `RAZORPAY_WEBHOOK_SECRET` | Optional | Webhook signing secret |
| `RAZORPAY_CURRENCY` | Optional | `INR` (default) |

### Web (`apps/web`)

| Variable | Required | Example |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Yes | `https://api.yourdomain.com/api/v1` (must be set at **build time**) |

---

## 3. First-Time Database Setup

1. Ensure the `app_runtime` role exists with `LOGIN NOBYPASSRLS` (see `postgres/init/`).
2. Run all Drizzle migrations (`0000` through `0019`):
   ```bash
   pnpm --filter @workspace/api db:migrate
   ```
3. Seed system RBAC roles and permissions:
   ```bash
   pnpm --filter @workspace/api db:seed
   ```
4. Verify API health:
   ```bash
   curl https://api.yourdomain.com/api/v1/health
   ```

---

## 4. Razorpay Webhook Setup

In **Razorpay Dashboard → Settings → Webhooks**:
1. **Webhook URL:** `https://api.yourdomain.com/api/v1/billing/razorpay/webhook`
2. **Secret:** generate a strong secret and set it as `RAZORPAY_WEBHOOK_SECRET` on the API service.
3. **Active Events:**
   - `payment.captured`
   - `order.paid`
   - `payment.failed`

The API verifies `x-razorpay-signature` using HMAC-SHA256 over the raw request body with `crypto.timingSafeEqual`.

---

## 5. Self-Hosted Docker Compose Option

```bash
cp .env.example .env.prod
# Fill in all production secrets & URLs in .env.prod
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

---

## 6. Pre-Launch Checklist

- [ ] `NODE_ENV=production` and `SWAGGER_ENABLED=false`
- [ ] `CORS_ORIGIN` set to exact HTTPS frontend origin (no `*`)
- [ ] Fresh `JWT_ACCESS_SECRET` and `COOKIE_SECRET` (≥ 32 chars each)
- [ ] `DATABASE_URL` uses `app_runtime` (`NOBYPASSRLS`)
- [ ] Private S3/R2 bucket configured with CORS allowing `PUT` from `APP_URL`
- [ ] GitHub Actions CI (`.github/workflows/ci.yml`) green on `main`
- [ ] Razorpay test-mode payment & webhook verified before switching to live keys
