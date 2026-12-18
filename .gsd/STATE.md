---
updated: 2026-12-19T00:22:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v1.0
**Phase:** 2 - BusinessFlow Core Operations
**Status:** in_progress (Wave 2 complete — `3/14` plans complete; Wave 3 next)
**Plan:** Wave 3 (`4-PLAN.md`, `5-PLAN.md`, `6-PLAN.md`)

## Last Action

Completed Phase 2 Wave 2 (`3-PLAN.md`): authored 15-table BusinessFlow & Idempotency Drizzle schemas, generated `0002_businessflow_schema.sql` & `0003_businessflow_rls_grants.sql` (`FORCE ROW LEVEL SECURITY` + append-only revokes), updated `resetTestDb()`, and added `businessflow-rls.spec.ts`.

## Next Steps

1. Execute Wave 3 (`4-PLAN.md`: Idempotency, Warehouses, Inventory/Transfers; `5-PLAN.md`: Categories, Products & Variants; `6-PLAN.md`: Customers & Suppliers).
2. Re-run `businessflow-rls.spec.ts` / `pnpm --filter @workspace/api test` to verify `6/6` pass after CHECK assertion fix.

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
 