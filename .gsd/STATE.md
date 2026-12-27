---
updated: 2026-12-27T19:06:00+05:30
---

# Project State

## Current Position

**Milestone:** MVP v2.0
**Phase:** 9 - SaaS Billing & Subscriptions (Implemented — run `db:migrate`, `db:migrate:test`, `db:seed` on host)
**Status:** ✅ All planned MVP v2.0 modules implemented (Phases 1–9)
**Plan:** SaaS Billing (`billing_plans`, `company_subscriptions`, migrations `0014`/`0015`, `BillingModule`, `/billing`)

## Last Action

Implemented Phase 9 (**SaaS Billing & Subscriptions**):
- Shared contracts & RBAC: `SubscriptionStatusSchema`, `BillingCycleSchema`, `billing.subscription.{view,manage}` (`manage` Owner-only), `billing.schema.ts`, and `billing-contracts.test.ts`
- Database & RLS: global `billing_plans` catalog (seeded with `starter`, `growth`, `enterprise`) + RLS-protected `company_subscriptions`, migrations `0014_billing_schema.sql` & `0015_billing_rls_grants.sql`, and `resetTestDb()` sync
- Backend: `BillingModule` (`/api/v1/billing`) with `GET /plans`, `GET /subscription` (with live usage counts & lazy 14-day trial creation), `POST /subscription/change-plan`, `/cancel`, `/resume` + audit logs
- Web UI: `billing-api.ts`, `Billing & Plans` nav link & breadcrumbs, `StatusBadge` tones (`TRIALING`, `PAST_DUE`), `/billing` page with quota bars & plan comparison cards

## Next Steps

1. Run `pnpm --filter @workspace/api db:migrate`, `pnpm --filter @workspace/api db:migrate:test`, and `pnpm --filter @workspace/api db:seed` on the host to apply Phases 8 & 9 migrations (`0012`–`0015`).
2. Run live integration/E2E suites and commit Phases 8 & 9.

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
 