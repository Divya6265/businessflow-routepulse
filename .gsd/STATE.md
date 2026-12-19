---
updated: 2026-12-19T20:59:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v1.0
**Phase:** 2 - BusinessFlow Core Operations
**Status:** ready_for_verification (All `14/14` Phase 2 plans complete!)
**Plan:** `/verify 2` (independent verification of Phase 2 must-haves)

## Last Action

Completed Phase 2 Wave 8 (`14-PLAN.md`): added `businessflow-pages.test.tsx` (15/15 web RTL tests passing) and `tests/e2e/phase2/businessflow.spec.ts` (Playwright Phase 2 E2E passing 1/1 in 1.8m). Fixed 4 real bugs caught during testing (Inventory tab init, ProductFormDialog hidden simple fields, deleteVariant empty body, optional blank partner/order inputs).

## Next Steps

1. Commit Wave 8 (`apps/web/src/test/businessflow-pages.test.tsx`, `tests/e2e/phase2/businessflow.spec.ts`, bug fixes in `inventory/page.tsx`, `product-form-dialog.tsx`, `businessflow-api.ts`, `partner-dialog.tsx`, `purchase-order-form-dialog.tsx`, `sales-order-form-dialog.tsx`, `14-SUMMARY.md`, `STATE.md`, `ROADMAP.md`).
2. Run `pnpm --filter @workspace/api test`, `pnpm -r build`, and `/verify 2`.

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
 