---
updated: 2026-12-19T19:27:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v1.0
**Phase:** 2 - BusinessFlow Core Operations
**Status:** in_progress (Wave 5 complete — `9/14` plans complete; Wave 6 next)
**Plan:** Wave 6 (`10-PLAN.md` Web API client `idempotencyKey`, typed `businessflow-api.ts`, 8-page collapsible `navigation.ts`)

## Last Action

Completed Phase 2 Wave 5 (`9-PLAN.md`): created `BusinessFlowModule`, wired `IdempotencyModule` + `BusinessFlowModule` into `AppModule`, and added/verified Supertest cross-company isolation, RBAC matrix, OpenAPI, default-variant race, stock over-reservation, and `Idempotency-Key` concurrency/mismatch suites.

## Next Steps

1. Commit Wave 5 (`apps/api/src/modules/businessflow/businessflow.module.ts`, `apps/api/src/app.module.ts`, `businessflow-isolation.spec.ts`, `businessflow-concurrency.spec.ts`, `9-SUMMARY.md`, `STATE.md`, `ROADMAP.md`).
2. Execute Wave 6 (`10-PLAN.md` Web API client, `businessflow-api.ts`, 8-page collapsible sidebar navigation).

## Active Decisions

| Decision | Choice | Made | Affects |
|---|---|---|---|
| Architecture | Modular Monolith (`pnpm` workspace) | 2026-12-11 | All phases |
| Backend & ORM | NestJS + Drizzle ORM + PostgreSQL 16 | 2026-12-11 | All phases |
| Frontend & UI | Next.js (App Router) + Tailwind + shadcn/ui | 2026-12-11 | All phases |
| Tenant Key | `company_id` + Composite FKs + PostgreSQL RLS | 2026-12-11 | All phases |
| Async & Storage | `pg-boss` (transactional outbox) + S3/MinIO | 2026-12-11 | Phases 1–4 |
| Workflow | GSD (`PROJECT_RULES.md`, `.gsd/SPEC.md` finalized) | 2026-12-11 | All phases |
| Phase 1 Choices | Strict email verify, `X-Company-Id` + session fallback, inline Drizzle SQL, `nestjs-zod`, `NOBYPASSRLS` role | 2026-12-13 | Phase 1+ |
| Phase 2 Choices | SO `warehouse_id` + PO `default_warehouse_id`/receipt override, `/api/v1/businessflow/...`, RLS `idempotency_keys`, `NUMERIC(12,2)` decimal money + `INTEGER` stock, sorted UUID `FOR UPDATE`, 8 BusinessFlow pages (`DECISION-008`) | 2026-12-15 | Phase 2+ |

## Blockers

None.

## Concerns

- Ensure Drizzle migrations include raw SQL for PostgreSQL RLS policies, composite FKs `(company_id, id)`, and partial unique indexes (`is_default`, soft-deleted `sku`).

## Session Context

All core docs in `docs/01` through `docs/07` are synchronized and conflict-free. `.gsd/SPEC.md` is `FINALIZED`, so planning and implementation can begin immediately.
 