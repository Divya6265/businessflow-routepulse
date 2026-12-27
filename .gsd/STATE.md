---
updated: 2026-12-27T19:06:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v2.0
**Phase:** 6 - RoutePulse Route Planning & Stops (Implemented; `db:migrate`, `db:seed`, `db:migrate:test` applied; `routepulse-routes` API 2/2 passed)
**Status:** ✅ Build, typecheck, lint, unit/RTL tests green (`shared` 50/50, `ui` 20/20, `web` 38/38); Phase 5 minor warnings resolved
**Plan:** Complete for Phase 5 & Phase 6 (`routes`, `route_stops`, migrations `0008`/`0009`, `RoutesModule`, `/routepulse/routes` & `/routepulse/routes/[id]`, Phase 6 RLS/API/E2E suites)

## Last Action

- Fixed all 3 minor warnings from `.gsd/phases/5/VERIFICATION.md`:
  - Aligned `/finance/invoices` search placeholder to `"Search invoice # or customer..."`
  - Fixed controlled/uncontrolled `SelectInput` warning in `CreateInvoiceFromSoDialog` (`value={selectedSalesOrderId}`)
  - Decoupled `FilesService.createPresignedExpenseReceiptUpload` to use `ALLOWED_RECEIPT_MIME_TYPES` & `MAX_RECEIPT_FILE_BYTES`
- Completed Phase 6 (**RoutePulse Route Planning & Stops**):
  - Shared contracts/RBAC, migrations `0008`/`0009`, `RoutesModule`, `/routepulse/routes` & `/routepulse/routes/[id]`
  - Fixed `RoutesService.list()` response envelope (`{ data, meta }`)
  - Added Phase 6 RLS, API integration/security (`2/2` passed on host), and Playwright E2E suites

## Next Steps

1. Re-run `routepulse-routes-rls.spec.ts` (fixture seeding fixed) and `tests/e2e/phase6/routes.spec.ts` on the host.
2. Pick the next MVP v2.0 module: Phase 7 (Customer RMA Returns & Refunds, Live GPS Tracking, or SaaS Billing).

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
 