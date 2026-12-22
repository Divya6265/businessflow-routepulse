---
updated: 2026-12-22T16:14:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v1.0
**Phase:** 2 - BusinessFlow Core Operations
**Status:** gap_closure_in_progress (15-PLAN.md fixes applied; API 13/13 & Web 15/15 passing; Playwright E2E pending Docker DB restart)
**Plan:** Finish Playwright Phase 2/1 E2E once PostgreSQL (`5433`) is running, then re-run `/verify 2`

## Last Action

Completed `/verify 2` (`.gsd/phases/2/VERIFICATION.md`, `.gsd/phases/2/15-PLAN.md`). Fixed the `Warehouses` tab click guard in `inventory/page.tsx` and 5 minor UI/doc warnings (`categories/page.tsx`, `product-form-dialog.tsx`, `variant-dialogs.tsx`, `receive-po-dialog.tsx`, `API.md`). Verified: `pnpm -r typecheck` (4/4), `pnpm -r lint` (4/4), `pnpm --filter @workspace/web test` (3/3 files, 15/15 tests), and `pnpm --filter @workspace/api test` (13/13 files, 46/46 tests against live PostgreSQL `app_runtime`).

## Next Steps

1. Start Docker Compose (`docker compose up -d`) so PostgreSQL (`5433`) and Mailpit are running.
2. Run `pnpm exec playwright test tests/e2e/phase2/businessflow.spec.ts --timeout=180000` and `pnpm exec playwright test tests/e2e/phase1/core-platform.spec.ts`.
3. Re-run `/verify 2` to mark Phase 2 `passed`, then begin Phase 3 (`/plan 3`).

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
 