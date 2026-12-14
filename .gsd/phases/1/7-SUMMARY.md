---
phase: 1
plan: 7
status: complete
completed_at: 2026-12-14T16:45:00+05:30
---

# Summary: Plan 1.7 — NestJS Bootstrap, Envelopes/OpenAPI, `pg-boss` Outbox & Mailpit Worker (`apps/api`)

## Results
- 3/3 tasks completed in `@workspace/api`.
- Configured NestJS `/api/v1` bootstrap with Zod env validation (`env.config.ts`), uniform `{ success, data, meta }` / `{ success: false, error }` envelopes (`ResponseEnvelopeInterceptor`, `AllExceptionsFilter`), Swagger `/api/docs` (`cleanupOpenApiDoc`), rate limiting (`ThrottlerModule`), and `GET /api/v1/health`.
- Implemented `MailModule` (Nodemailer → Mailpit), `JobsModule` (`pg-boss` v12 with `migrate: false` under `app_runtime` and explicit `createQueue`), and `OutboxModule` (`OutboxService` + `OutboxWorker` using `FOR UPDATE SKIP LOCKED` and `singletonKey` idempotency).
- Verified `tsc --noEmit`, `nest build`, `eslint src`, and `outbox-mail.spec.ts` (`3/3` tests passed against real PostgreSQL + `pg-boss` + Mailpit).

## Tasks Completed
| Task | Description | Status |
|---|---|---|
| 1 | Configure NestJS bootstrap, env validation, global envelopes/exception filter, OpenAPI, and health endpoint | ✅ Verified |
| 2 | Implement MailModule (Nodemailer -> Mailpit) and JobsModule (pg-boss migrate: false) | ✅ Verified |
| 3 | Implement OutboxModule (enqueue + dispatcher + email worker) and integration tests with PostgreSQL & Mailpit | ✅ Verified |

## Files Changed
- `apps/api/src/main.ts`, `apps/api/src/app.module.ts`
- `apps/api/src/common/config/env.config.ts`
- `apps/api/src/common/filters/all-exceptions.filter.ts`
- `apps/api/src/common/interceptors/response-envelope.interceptor.ts`
- `apps/api/src/modules/health/health.controller.ts`
- `apps/api/src/infrastructure/mail/{mail.module.ts,mail.service.ts}`
- `apps/api/src/infrastructure/jobs/{jobs.module.ts,jobs.service.ts}`
- `apps/api/src/infrastructure/outbox/{outbox.module.ts,outbox.service.ts,outbox.worker.ts}`
- `apps/api/src/test/helpers/test-db.ts`
- `apps/api/src/test/integration/outbox-mail.spec.ts`

## Verification
- `pnpm --filter @workspace/api typecheck` → Exit code `0`.
- `pnpm --filter @workspace/api build` → Exit code `0` (`nest build`).
- `pnpm --filter @workspace/api lint` → Exit code `0`.
- `pnpm --filter @workspace/api test src/test/integration/outbox-mail.spec.ts` → `1` test file passed, `3` tests passed.

## Wave 5 Snapshot
- **Objective:** Stand up NestJS API shell, uniform envelopes/OpenAPI, `pg-boss` (`migrate: false`), Mailpit mailer, and transactional Outbox worker.
- **Verification:** Typecheck, Nest build, ESLint, and PostgreSQL + Mailpit integration tests (`3/3`) all passed.
- **Next Wave TODO:** Execute Wave 6 (`8-PLAN.md` Auth with Argon2id, strict email verification, 15m JWT, atomic rotating refresh cookies, CSRF Origin check, Users self-service, and AuditLogsService).
