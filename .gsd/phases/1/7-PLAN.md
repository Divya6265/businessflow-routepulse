---
phase: 1
plan: 7
wave: 5
depends_on: ["06"]
files_modified:
  - apps/api/src/main.ts
  - apps/api/src/app.module.ts
  - apps/api/src/common/config/env.config.ts
  - apps/api/src/common/filters/all-exceptions.filter.ts
  - apps/api/src/common/interceptors/response-envelope.interceptor.ts
  - apps/api/src/modules/health/health.controller.ts
  - apps/api/src/infrastructure/mail/mail.module.ts
  - apps/api/src/infrastructure/mail/mail.service.ts
  - apps/api/src/infrastructure/jobs/jobs.module.ts
  - apps/api/src/infrastructure/jobs/jobs.service.ts
  - apps/api/src/infrastructure/outbox/outbox.module.ts
  - apps/api/src/infrastructure/outbox/outbox.service.ts
  - apps/api/src/infrastructure/outbox/outbox.worker.ts
  - apps/api/src/test/integration/outbox-mail.spec.ts
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "NestJS API serves /api/v1 with ZodValidationPipe, ZodSerializerInterceptor, standard success/error envelopes, and OpenAPI via cleanupOpenApiDoc"
    - "pg-boss runs with migrate: false under app_runtime, creates queues explicitly via createQueue, and handles jobs without DDL privileges"
    - "Transactional outbox commits event rows atomically with caller transactions and delivers verification/reset/invitation emails to Mailpit"
  artifacts:
    - "apps/api/src/main.ts configures /api/v1 prefix, cookie-parser, CORS, and OpenAPI docs at /api/docs"
    - "apps/api/src/common/filters/all-exceptions.filter.ts exports AppError and formats errors per API.md section 8.2"
    - "apps/api/src/infrastructure/outbox/outbox.service.ts and outbox.worker.ts handle enqueueing, FOR UPDATE SKIP LOCKED dispatch, retry backoff, and Mailpit delivery"
    - "apps/api/src/test/integration/outbox-mail.spec.ts passes against real PostgreSQL and Mailpit"
  key_links:
    - "JobsService instantiates PgBoss with migrate: false and schema: 'pgboss'"
    - "OutboxWorker polls outbox_events inside DatabaseService.runInWorkerTransaction and dispatches idempotent pg-boss email jobs"
---

# Plan 1.7: NestJS Bootstrap, Envelopes/OpenAPI, `pg-boss` Outbox & Mailpit Worker (`apps/api`)

## Objective
Stand up the NestJS modular monolith shell in `apps/api` with Zod-validated env config, `nestjs-zod` validation/serialization/OpenAPI (`cleanupOpenApiDoc`), consistent `{ success, data, meta }` / `{ success: false, error }` envelopes, rate limiting, `GET /api/v1/health`, and the durable `outbox_events` + `pg-boss` (`migrate: false`) + Nodemailer/Mailpit email pipeline.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `DECISIONS.md` (`DECISION-002`, `DECISION-005`, `DECISION-007`)
- `.gsd/phases/1/RESEARCH.md` (§2)
- `docs/02-architecture/API.md` (§8, §13)
- `docs/06-integrations/INTEGRATION_FLOWS.md` (§7–9)

## Tasks

<task type="auto">
  <name>Configure NestJS bootstrap, env validation, global envelopes/exception filter, OpenAPI, and health endpoint</name>
  <files>
    apps/api/src/common/config/env.config.ts
    apps/api/src/common/filters/all-exceptions.filter.ts
    apps/api/src/common/interceptors/response-envelope.interceptor.ts
    apps/api/src/modules/health/health.controller.ts
    apps/api/src/app.module.ts
    apps/api/src/main.ts
  </files>
  <action>
    Wire the core NestJS application infrastructure matching `API.md` and `DECISION-007`.

    Steps:
    1. Create `env.config.ts` using Zod to validate required runtime vars (`DATABASE_URL`, `JWT_ACCESS_SECRET`, `COOKIE_SECRET`, `APP_URL`, `CORS_ORIGIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `PORT`). Fail fast on invalid/missing config (`SETUP.md` §5).
    2. Create `all-exceptions.filter.ts` exporting `AppError` (`code: ErrorCode`, `statusCode`, `message`, `details?`) and mapping `AppError`, `ZodValidationException` (`422 VALIDATION_ERROR` + field details), `ThrottlerException` (`429 RATE_LIMITED`), NestJS `HttpException`, and unexpected errors (`500 INTERNAL_ERROR` masking internal stack/SQL details) to `{ success: false, error: { code, message, details } }`.
    3. Create `response-envelope.interceptor.ts` wrapping controller return values into `{ success: true, data }` (or `{ success: true, data, meta }`).
    4. Configure `app.module.ts` (`ThrottlerModule`, `APP_PIPE` `ZodValidationPipe`, `APP_INTERCEPTOR` `ZodSerializerInterceptor` + `ResponseEnvelopeInterceptor`, `APP_FILTER` `AllExceptionsFilter`, `DatabaseModule`, `HealthController`) and `main.ts` (`setGlobalPrefix('api/v1')`, `cookieParser()`, CORS with `credentials: true`, OpenAPI Swagger at `/api/docs` wrapped with `cleanupOpenApiDoc`).
    5. Implement `GET /api/v1/health` executing `SELECT 1` via `DatabaseService` and returning `{ status: 'ok', database: 'connected' }`.

    AVOID: Using deprecated `patchNestJsSwagger` or leaking PostgreSQL exception text to HTTP clients (`RESEARCH.md` §2, `TESTING_STRATEGY.md` §8).
    USE: `cleanupOpenApiDoc` from `nestjs-zod` v5 and canonical `ErrorCode` values.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api build
  </verify>
  <done>NestJS compiles cleanly with `/api/v1`, Zod pipes/OpenAPI cleanup, uniform envelopes, and `/api/v1/health`.</done>
</task>

<task type="auto">
  <name>Implement MailModule (Nodemailer -> Mailpit) and JobsModule (pg-boss migrate: false)</name>
  <files>
    apps/api/src/infrastructure/mail/mail.module.ts
    apps/api/src/infrastructure/mail/mail.service.ts
    apps/api/src/infrastructure/jobs/jobs.module.ts
    apps/api/src/infrastructure/jobs/jobs.service.ts
  </files>
  <action>
    Implement SMTP email delivery targeting Mailpit locally and `pg-boss` v12 queue orchestration compatible with `app_runtime`.

    Steps:
    1. Create `MailService` (`nodemailer.createTransport({ host, port, secure: false, auth? })`) with HTML + plain-text templates:
       - `sendVerificationEmail({ to, name, token })` (`${APP_URL}/verify-email?token=...`)
       - `sendPasswordResetEmail({ to, name, token })` (`${APP_URL}/reset-password?token=...`)
       - `sendCompanyInvitationEmail({ to, companyName, inviterName, roleName, token })` (`${APP_URL}/invitations/accept?token=...`)
    2. Create `JobsService` (`OnModuleInit`, `OnModuleDestroy`) configuring `new PgBoss({ connectionString: env.DATABASE_URL, schema: 'pgboss', migrate: false })`:
       - Calls `await boss.start()` on init and `await boss.stop({ graceful: true })` on destroy.
       - Calls `await boss.createQueue(name)` before any `send()` or `work()` (`pg-boss` v12 requirement).
       - Normalizes `work(name, handler)` over `pg-boss` v12's array-based job callback `([job]) => ...`.
       - Respects `JOBS_POLLING_ENABLED !== 'false'` for worker loops so test suites can invoke dispatch deterministically without background timer noise.

    AVOID: Enabling `migrate: true` on `PgBoss` under `app_runtime` or calling `send()` without prior `createQueue()` (`RESEARCH.md` Decision 2 & §2).
    USE: `pg-boss` `migrate: false` against pre-migrated `pgboss` schema.
  </action>
  <verify>
    pnpm --filter @workspace/api typecheck
  </verify>
  <done>`MailModule` and `JobsModule` compile cleanly and configure `pg-boss` v12 with `migrate: false`.</done>
</task>

<task type="auto">
  <name>Implement OutboxModule (enqueue + dispatcher + email worker) and integration tests with PostgreSQL & Mailpit</name>
  <files>
    apps/api/src/infrastructure/outbox/outbox.module.ts
    apps/api/src/infrastructure/outbox/outbox.service.ts
    apps/api/src/infrastructure/outbox/outbox.worker.ts
    apps/api/src/app.module.ts
    apps/api/src/test/integration/outbox-mail.spec.ts
  </files>
  <action>
    Implement the transactional outbox (`DECISION-005`) and prove durability and Mailpit delivery via real integration tests.

    Steps:
    1. Implement `OutboxService.enqueue(tx, { companyId?, eventType, aggregateType, aggregateId, payload })` writing into `outbox_events` inside caller's active Drizzle transaction.
    2. Implement `OutboxWorker` (`OutboxModule` registered in `AppModule`):
       - Registers `core.email.send` queue via `JobsService.registerQueue`.
       - `dispatchPendingEvents(limit = 50)`: runs inside `DatabaseService.runInWorkerTransaction`, locks pending rows (`FOR UPDATE SKIP LOCKED`), enqueues idempotent `pg-boss` job (`singletonKey: event.id`, `retryLimit: 5`, `retryBackoff: true`), stamps `processed_at = NOW()` (or increments `attempts`, schedules exponential `next_attempt_at`, and records `last_error` on failure).
       - `handleEmailJob(job)` routes `core.auth.verification_email.v1`, `core.auth.password_reset_email.v1`, and `core.company.invitation_email.v1` to `MailService`.
       - Runs an unreffed poll interval when `JOBS_POLLING_ENABLED !== 'false'`.
    3. Write `apps/api/src/test/integration/outbox-mail.spec.ts` using `TEST_DATABASE_URL` (`app_runtime`) and Mailpit HTTP API (`http://localhost:8025/api/v1/messages`) testing:
       - Rolled-back transaction with `OutboxService.enqueue` creates zero outbox rows and sends zero emails.
       - Committed transaction enqueues `core.auth.verification_email.v1`, `OutboxWorker` dispatches and executes email delivery, `processed_at` is stamped, and Mailpit receives the exact verification email & token URL.
       - Re-running dispatch on already-processed outbox events does not send duplicate mail.
       - Supertest `GET /api/v1/health` returns `200 { success: true, data: { status: 'ok', database: 'connected' } }`.

    AVOID: Firing `MailService.send*` directly before database transaction commit (`DECISION-005`).
    USE: Same-transaction `outbox_events` insert + `FOR UPDATE SKIP LOCKED` + Mailpit REST verification.
  </action>
  <verify>
    pnpm --filter @workspace/api test -- src/test/integration/outbox-mail.spec.ts
    pnpm --filter @workspace/api typecheck
    pnpm --filter @workspace/api lint
  </verify>
  <done>Transactional outbox rollback safety, Mailpit email delivery, and `/api/v1/health` integration tests pass.</done>
</task>

## Must-Haves
- [ ] NestJS serves `/api/v1` with `ZodValidationPipe`, `ZodSerializerInterceptor`, `cleanupOpenApiDoc`, and uniform envelopes/errors
- [ ] `pg-boss` runs under `app_runtime` (`NOBYPASSRLS`) with `migrate: false` and explicit `createQueue`
- [ ] Transactional outbox + Mailpit delivery works reliably and rolls back cleanly on failed DB transactions

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
