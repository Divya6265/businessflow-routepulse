---
updated: 2026-12-27T19:06:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v2.0
**Phase:** 8 - Live GPS Tracking & Driver Updates (Implemented — run `db:migrate`, `db:migrate:test`, `db:seed` on host)
**Status:** ✅ Build, typecheck, lint green (`typecheck` 4/4, `lint` 4/4, `shared` 57/57, `ui` 20/20, `web` 38/38)
**Plan:** Live GPS Tracking (`location_pings`, migrations `0012`/`0013`, `TrackingModule`, `/routepulse/tracking`)

## Last Action

Implemented Phase 8 (**Live GPS Tracking & Driver Updates**):
- Shared contracts & RBAC: `routepulse.tracking.{view,submit}` permissions & role grants, `tracking.schema.ts`, and `tracking-contracts.test.ts` (3/3)
- Database & RLS: append-only `location_pings` table in `routepulse.schema.ts`, migrations `0012_tracking_schema.sql` & `0013_tracking_rls_grants.sql` with composite FKs, coordinate/metric CHECK constraints, `ENABLE`/`FORCE ROW LEVEL SECURITY`, append-only `app_runtime` grants (`SELECT, INSERT`), and `resetTestDb()` sync
- Backend: `TrackingModule` (`/api/v1/routepulse/tracking`) with `POST /pings`, `GET /live`, `GET /history` (`{ data, meta }` envelope) and strict `Driver` own-profile scoping
- Web UI: `routepulse-api.ts` tracking helpers, `Live Tracking` nav link & breadcrumbs, `/routepulse/tracking` live polling dashboard with OpenStreetMap links and `Record GPS Ping` dialog
- Docs synced: `docs/02-architecture/API.md` (§6.8) and `docs/02-architecture/RBAC_AND_PERMISSIONS.md`

## Next Steps

1. Run `pnpm --filter @workspace/api db:migrate`, `pnpm --filter @workspace/api db:migrate:test`, and `pnpm --filter @workspace/api db:seed` on the host.
2. Add live GPS tracking RLS/API/E2E tests or move to the next MVP v2.0 module (SaaS Billing & Subscriptions).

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
| Phase 5 Choices (Finance) | Dedicated `FinanceModule` (`/api/v1/finance`), AR Invoices (standalone + SO-linked/partial) + Payments + Expenses (`expense_categories`, S3 receipt) + P&L summary, no GL/AP yet, `DRAFT→ISSUED→PARTIALLY_PAID→PAID`/`VOID`/computed `OVERDUE`, `Accountant` role + `Owner`/`Admin` full + `Manager` read-only, single currency `NUMERIC(12,2)` bigint math | 2026-12-26 | Phase 5 |

## Blockers

None.

## Concerns

- Ensure Drizzle migrations include raw SQL for PostgreSQL RLS policies, composite FKs `(company_id, id)`, and partial unique indexes (`is_default`, soft-deleted `sku`).

## Session Context

All core docs in `docs/01` through `docs/07` are synchronized and conflict-free. `.gsd/SPEC.md` is `FINALIZED`, so planning and implementation can begin immediately.
 