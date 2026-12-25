---
phase: 4
plan: 2
wave: 1
gap_closure: false
depends_on: []
files_modified:
  - apps/api/src/common/config/env.config.ts
  - apps/api/src/common/config/app-security.ts
  - apps/api/src/main.ts
  - apps/api/src/test/helpers/create-test-app.ts
  - apps/api/src/test/security/api-hardening.spec.ts
autonomous: true

must_haves:
  truths:
    - "API responses emit hardening headers (nosniff, DENY frame options, no-referrer, same-site CORP, Permissions-Policy, prod-only HSTS) and omit X-Powered-By"
    - "Graceful shutdown hooks are enabled in bootstrap so pg-boss and PostgreSQL pool drain cleanly"
    - "Swagger UI (/api/docs) is disabled by default when NODE_ENV=production unless SWAGGER_ENABLED=true"
    - "Wildcard CORS_ORIGIN=* is rejected when NODE_ENV=production"
    - "Auth login rate limiting returns HTTP 429 with error.code=RATE_LIMITED"
    - "Unhandled/500 errors redact stack traces and internal database details"
  artifacts:
    - "apps/api/src/common/config/app-security.ts"
    - "apps/api/src/test/security/api-hardening.spec.ts"
---

# Plan 4.2: API Security Headers, Production Env Guards & Graceful Shutdown

## Objective
Harden the NestJS API runtime without adding unnecessary external dependencies: enforce baseline HTTP security headers, disable `X-Powered-By`, gate Swagger UI behind an explicit production toggle, reject wildcard CORS origins in production, enable graceful shutdown hooks, and verify error redaction and auth throttling via automated tests.

## Context
Load these files for context:
- `apps/api/src/common/config/env.config.ts`
- `apps/api/src/main.ts`
- `apps/api/src/test/helpers/create-test-app.ts`
- `apps/api/src/common/filters/all-exceptions.filter.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/modules/health/health.controller.ts`

## Tasks

<task type="auto">
  <name>Add production env validation, security headers helper, and wire into bootstrap/test app</name>
  <files>
    apps/api/src/common/config/env.config.ts
    apps/api/src/common/config/app-security.ts
    apps/api/src/main.ts
    apps/api/src/test/helpers/create-test-app.ts
  </files>
  <action>
    Implement lightweight, zero-dependency HTTP hardening matching repository conventions.

    Steps:
    1. Update `apps/api/src/common/config/env.config.ts`:
       - Add optional `SWAGGER_ENABLED: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true'))`.
       - Export helper `isSwaggerEnabled(env: AppEnv): boolean` returning `env.SWAGGER_ENABLED ?? env.NODE_ENV !== 'production'`.
       - Add `.superRefine(...)` on `EnvSchema` rejecting wildcard `CORS_ORIGIN` (any comma-separated entry equal to `*`) when `NODE_ENV === 'production'`, because `credentials: true` is enabled.
       - Export `parseEnv(raw: NodeJS.ProcessEnv): AppEnv` (pure function reused by `getEnv()` and unit tests without mutating global cache).
    2. Create `apps/api/src/common/config/app-security.ts` exporting `configureAppSecurity(app: INestApplication, env: AppEnv): void`:
       - Safely disable `x-powered-by` on the underlying Express adapter (`const httpAdapter = app.getHttpAdapter(); const instance = httpAdapter.getInstance?.(); if (typeof instance?.disable === 'function') instance.disable('x-powered-by');`).
       - Register Express middleware setting:
         - `X-Content-Type-Options: nosniff`
         - `X-Frame-Options: DENY`
         - `Referrer-Policy: no-referrer`
         - `Cross-Origin-Resource-Policy: same-site`
         - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
         - `Strict-Transport-Security: max-age=31536000; includeSubDomains` only when `env.NODE_ENV === 'production'`.
       - Enable CORS with parsed `env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)` and `credentials: true`.
       - Keep `cookieParser(env.COOKIE_SECRET)` applied in `configureAppSecurity` or preserve single call in `main.ts` / `create-test-app.ts` (avoid double registration!).
    3. Update `apps/api/src/main.ts`:
       - Call `app.enableShutdownHooks()` so `SIGTERM`/`SIGINT` trigger `OnModuleDestroy` (PostgreSQL pool & `pg-boss` shutdown).
       - Call `configureAppSecurity(app, env)` and keep `app.setGlobalPrefix('api/v1')`.
       - Mount Swagger `/api/docs` only when `isSwaggerEnabled(env)` is `true`.
    4. Update `apps/api/src/test/helpers/create-test-app.ts` to call `configureAppSecurity(app, env)` (removing duplicate `cookieParser` if moved into `configureAppSecurity`) so Supertest suites test the exact production header and CORS pipeline.

    AVOID: Adding `helmet` or other new npm packages when a 20-line zero-dependency middleware covers all required headers cleanly (per `AGENTS.md` §10 "Avoid unnecessary dependencies").
    AVOID: Setting a restrictive `Content-Security-Policy` that breaks Swagger UI in local development; keep CSP out of JSON API responses or only apply `default-src 'none'; frame-ancestors 'none'` for non-`/api/docs` paths if desired.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api lint
    pnpm --filter @workspace/api build
  </verify>
  <done>
    API compiles and builds cleanly with `configureAppSecurity`, `parseEnv`, `isSwaggerEnabled`, conditional Swagger, and `enableShutdownHooks()`.
  </done>
</task>

<task type="auto">
  <name>Add API hardening security test suite (headers, env guards, error redaction, rate limit)</name>
  <files>
    apps/api/src/test/security/api-hardening.spec.ts
  </files>
  <action>
    Create `apps/api/src/test/security/api-hardening.spec.ts` using Vitest + Supertest following `apps/api/src/test/security/` conventions.

    Steps:
    1. Pure config tests (do not leak mutations to `process.env`):
       - `parseEnv` rejects `CORS_ORIGIN: '*'` and `'https://app.example.com, *'` when `NODE_ENV: 'production'`.
       - `parseEnv` accepts explicit origins `'https://app.example.com'` when `NODE_ENV: 'production'`.
       - `isSwaggerEnabled` returns `true` in `development`/`test` by default, `false` in `production` by default, and respects explicit `SWAGGER_ENABLED: 'true'` / `'false'` overrides.
    2. `AllExceptionsFilter` redaction unit test:
       - Invoke `filter.catch(new Error('postgres://secret:pw@host SQL syntax error'), mockHost)` and verify HTTP `500`, `code: 'INTERNAL_ERROR'`, message `'An unexpected internal error occurred.'`, `details: []`, and zero leakage of `'secret'`, `'postgres://'`, or stack trace.
       - Invoke `filter.catch(new InternalServerErrorException('leaky internal detail'), mockHost)` and verify message is redacted.
    3. Supertest HTTP tests against `createTestApp()`:
       - `GET /api/v1/health` returns `200`, `{ success: true, data: { status: 'ok', database: 'connected' } }`, includes `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: no-referrer`, `cross-origin-resource-policy: same-site`, `permissions-policy`, and omits `x-powered-by`.
       - At the end of the file (isolated in its own Vitest worker app instance so in-memory throttle counters never affect other specs), send 13 rapid `POST /api/v1/auth/login` requests with invalid payloads and assert at least the 13th returns `429` with `{ success: false, error: { code: 'RATE_LIMITED' } }`.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/security/api-hardening.spec.ts
  </verify>
  <done>
    All assertions in `api-hardening.spec.ts` pass (note: run against live PostgreSQL on host; pure tests pass inside any env).
  </done>
</task>

## Must-Haves
- [ ] `configureAppSecurity` applied consistently in both `main.ts` and `create-test-app.ts`
- [ ] `X-Powered-By` disabled and baseline security headers verified on HTTP responses
- [ ] `NODE_ENV=production` rejects wildcard `CORS_ORIGIN` and disables Swagger unless `SWAGGER_ENABLED=true`
- [ ] `AllExceptionsFilter` 500 redaction and auth `429 RATE_LIMITED` throttling verified empirically

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in existing API tests or CORS behavior for local web app (`http://localhost:3000` / `3100`)
