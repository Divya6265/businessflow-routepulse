---
updated: 2026-12-15T22:30:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v1.0
**Phase:** 2 - BusinessFlow Core Operations
**Status:** in_progress (Wave 1 complete — `2/14` plans complete; Wave 2 next)
**Plan:** Ready for Wave 2 (`3-PLAN.md` Drizzle schema, RLS migration, `resetTestDb()`)

## Last Action

Completed Phase 2 Wave 1 (`1-PLAN.md` & `2-PLAN.md`): added `purchases.order.cancel`, `Sales Staff` `inventory.warehouse.view`, exact `bigint` minor-unit math, BusinessFlow Zod schemas (`@workspace/shared` `15/15` tests + build passed), and `DatePicker`, `Textarea`, collapsible `Sidebar` (`@workspace/ui` `10/10` RTL tests passed).

## Next Steps

1. Commit Wave 1 (`packages/shared`, `packages/ui`, `.gsd/STATE.md`, `.gsd/ROADMAP.md`, `.gsd/phases/2/1-SUMMARY.md`, `.gsd/phases/2/2-SUMMARY.md`).
2. Execute Wave 2 (`3-PLAN.md`: 15-table BusinessFlow Drizzle schema, inline RLS + `idempotency_keys` + append-only `stock_movements` migrations, `resetTestDb()` sync, and `app_runtime` RLS tests).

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
 