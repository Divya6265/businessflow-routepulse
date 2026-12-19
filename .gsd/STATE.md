---
updated: 2026-12-19T19:31:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v1.0
**Phase:** 2 - BusinessFlow Core Operations
**Status:** in_progress (Wave 6 complete — `10/14` plans complete; Wave 7 next)
**Plan:** Wave 7 (`11-PLAN.md`, `12-PLAN.md`, `13-PLAN.md` — 8 BusinessFlow web pages & detail views)

## Last Action

Completed Phase 2 Wave 6 (`10-PLAN.md`): added `idempotencyKey` header support to `api-client.ts`, created typed `businessflow-api.ts`, added collapsible `SidebarNavGroup` support in `@workspace/ui`, expanded `navigation.ts` to 8 live BusinessFlow routes with detail breadcrumbs, updated Dashboard BusinessFlow card, and passed all `@workspace/ui` typecheck + `@workspace/web` typecheck, lint, and Vitest checks (`10/10` tests).

## Next Steps

1. Commit Wave 6 (`packages/ui/src/layouts/sidebar.tsx`, `apps/web/src/lib/api-client.ts`, `apps/web/src/lib/businessflow-api.ts`, `apps/web/src/modules/core/navigation.ts`, `apps/web/src/app/(app)/dashboard/page.tsx`, `apps/web/src/test/core-shell.test.tsx`, `10-SUMMARY.md`, `STATE.md`, `ROADMAP.md`).
2. Execute Wave 7 (`11-PLAN.md`, `12-PLAN.md`, `13-PLAN.md` — BusinessFlow web operational pages).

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
 