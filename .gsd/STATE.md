---
updated: 2026-12-19T13:43:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v1.0
**Phase:** 2 - BusinessFlow Core Operations
**Status:** in_progress (Wave 4 complete — `8/14` plans complete; Wave 5 next)
**Plan:** Wave 5 (`9-PLAN.md` Wire `BusinessFlowModule` & Supertest security/RBAC/concurrency suites)

## Last Action

Completed Phase 2 Wave 4 (`7-PLAN.md`, `8-PLAN.md`): implemented `PurchaseOrdersModule` (exact `bigint` totals, item snapshots, partial multi-warehouse receiving, `Idempotency-Key`) and `SalesOrdersModule` (required `warehouse_id`, atomic multi-line reservation/release, `CONFIRMED` edit locks, `Idempotency-Key`). All Wave 4 offline checks and PostgreSQL integration tests passed (`3/3` tests).

## Next Steps

1. Commit Wave 4 (`apps/api/src/modules/businessflow/orders`, `purchase-orders.spec.ts`, `sales-orders.spec.ts`, `7/8-SUMMARY.md`, `STATE.md`, `ROADMAP.md`).
2. Execute Wave 5 (`9-PLAN.md` wire `BusinessFlowModule` into `AppModule` & run Supertest suites).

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
 