---
milestone: MVP v2.0
version: 0.2.0
updated: 2026-12-26T23:25:00+05:30
---

# Roadmap

> **Current Phase:** Phase 5 — Finance & Accounting (MVP v2.0)
> **Status:** ✅ Complete and verified (`13/13` plans, `48/48` artifacts, Playwright E2E `5/5` passed in `3.5m`)

## Must-Haves (from SPEC)

- [x] `pnpm` monorepo (`apps/api`, `apps/web`, `packages/ui`, `packages/shared`) + Docker Compose (PostgreSQL 16, MinIO, Mailpit)
- [x] Core Platform: Auth (Argon2id + JWT + rotating refresh cookie), Companies, Memberships, Company Switching, RBAC (`module.resource.action`), `company_id` + RLS isolation
- [x] BusinessFlow MVP: Categories, Products & Variants, Warehouses, Inventory & Transfers, Customers, Suppliers, Purchase Orders, Sales Orders
- [x] RoutePulse MVP & Integration: Drivers, Vehicles, Deliveries (multi-delivery allocation), Assignments, POD + S3/MinIO files, `pg-boss` outbox sync
- [x] Automated Unit, Integration, Cross-Company Security, and Playwright E2E test suites

---

## Phases

### Phase 1: Workspace Foundation, Database & Core Platform
**Status:** ✅ Complete and Verified (`13/13` must-haves)
**Objective:** Bootstrap the `pnpm` monorepo, Docker Compose, NestJS + Drizzle + PostgreSQL RLS foundation, authentication, company management/switching, RBAC, audit logs, and shared UI shell (`packages/ui`).
**Plans:**
- [x] `1-PLAN.md` (Wave 1): Git init, pnpm enablement, root workspace config, and Docker Compose
- [x] `2-PLAN.md` (Wave 2): Workspace package manifests, strict TS configs, and `pnpm-lock.yaml`
- [x] `3-PLAN.md` (Wave 3): Zod-first shared contracts, error envelopes, and RBAC catalog in `packages/shared`
- [x] `4-PLAN.md` (Wave 3): Light/dark design tokens, ThemeProvider, and Radix primitives in `packages/ui`
- [x] `5-PLAN.md` (Wave 4): Shared UI operational composites, shell layouts, and RTL tests in `packages/ui`
- [x] `6-PLAN.md` (Wave 4): Drizzle 13-table Core schema, inline RLS/trigger/`pg-boss` migrations, seed, and RLS tests
- [x] `7-PLAN.md` (Wave 5): NestJS bootstrap, `nestjs-zod`/OpenAPI, `pg-boss` (`migrate: false`), Mailpit, Outbox worker
- [x] `8-PLAN.md` (Wave 6): Auth (Argon2id, strict email verification, 15m JWT, rotating refresh), Users, AuditLogsService
- [x] `9-PLAN.md` (Wave 7): `TenantContextGuard`, `PermissionsGuard`, `CompaniesModule`, `AuditLogsController`, isolation tests
- [x] `10-PLAN.md` (Wave 8): `MembershipsModule`, Outbox invitations, Roles/Permissions API, RBAC security tests
- [x] `11-PLAN.md` (Wave 8): Next.js `@workspace/ui` wiring, single-flight refresh API client, `AuthProvider`, Auth pages
- [x] `12-PLAN.md` (Wave 9): Authenticated Core App Shell, onboarding, Dashboard, Company/Team/Roles/Audit Logs/Settings
- [x] `13-PLAN.md` (Wave 10): Playwright Phase 1 E2E suite, `SETUP.md` sync, and full workspace CI verification gate
- [x] `14-PLAN.md` (Gap Closure): Fix Vitest `testTimeout` in `apps/api/vitest.config.ts` for `memberships-rbac.spec.ts`
- [x] `15-PLAN.md` (Gap Closure): Isolate Playwright `webServer` / `.next` build output so `pnpm test:e2e` does not fail on stale reused `next dev` assets

---

### Phase 2: BusinessFlow Core Operations
**Status:** ✅ Complete and Verified (`15/15` plans, API 46/46, Web 15/15, Playwright Phase 1 & 2 E2E passed)
**Objective:** Implement Categories, Products & Variants (internal default + atomic replacement), Warehouses, Stock Movements & Transfers, Customers, Suppliers, Purchase Orders (partial receipts), and Sales Orders (stock reservation).
**Depends on:** Phase 1
**Plans:**
- [x] `1-PLAN.md` (Wave 1): Update RBAC catalog (`purchases.order.cancel`, `Sales Staff` warehouse view), exact `bigint` money math, and BusinessFlow Zod schemas in `packages/shared`
- [x] `2-PLAN.md` (Wave 1): Add expandable `Sidebar` sections, `DatePicker`, `Textarea`, and RTL tests in `packages/ui`
- [x] `3-PLAN.md` (Wave 2): Define 15-table Phase 2 Drizzle schema, inline RLS/append-only grants migrations, `resetTestDb()` sync, and `app_runtime` RLS tests
- [x] `4-PLAN.md` (Wave 3): Implement shared `IdempotencyModule`, Warehouses, Inventory balances/movements/transfers with sorted-UUID locking, and concurrency tests
- [x] `5-PLAN.md` (Wave 3): Implement Categories, Products & Variants (internal simple default + `FOR UPDATE` default replacement), and concurrency tests
- [x] `6-PLAN.md` (Wave 3): Implement Customers and Suppliers CRUD, soft-delete preservation, and integration tests
- [x] `7-PLAN.md` (Wave 4): Implement Purchase Orders with exact `bigint` totals, snapshots, partial receiving, and `Idempotency-Key` tests
- [x] `8-PLAN.md` (Wave 4): Implement Sales Orders with required `warehouse_id`, exact `bigint` totals, stock reservation/release, and `Idempotency-Key` tests
- [x] `9-PLAN.md` (Wave 5): Wire `BusinessFlowModule` into `AppModule` and run Supertest cross-company isolation, RBAC, concurrency, and idempotency suites
- [x] `10-PLAN.md` (Wave 6): Add `idempotencyKey` to `api-client.ts`, typed `businessflow-api.ts`, 8-page expandable `navigation.ts`, and updated `core-shell.test.tsx`
- [x] `11-PLAN.md` (Wave 7): Build Catalog & Partners web pages (`/businessflow/categories`, `/products`, `/products/[id]`, `/customers`, `/suppliers`) with default replacement UI
- [x] `12-PLAN.md` (Wave 7): Build Warehouses, Inventory & Transfers web pages (`/businessflow/inventory`, `/transfers`) with adjustments and movement ledger
- [x] `13-PLAN.md` (Wave 7): Build Purchase Orders & Sales Orders list/detail web pages with exact decimal previews and stable `Idempotency-Key` dialogs
- [x] `14-PLAN.md` (Wave 8): Add BusinessFlow RTL page tests, Playwright Phase 2 multi-tenant E2E suite, `API.md` sync, and full workspace CI verification gate
- [x] `15-PLAN.md` (Gap Closure): Fix `Warehouses` tab guard in `inventory/page.tsx`, clean up 5 minor warnings, add regression tests, and pass live API/E2E gates

---

### Phase 3: RoutePulse & Sales-to-Delivery Integration
**Status:** ✅ Complete and Verified (`11/11` plans, RBAC follow-up `6fc5ae2`, live API & E2E passed)
**Objective:** Implement Drivers, Vehicles, Deliveries from eligible Sales Orders, conflict-checked assignments, POD uploads (MinIO/S3), failed-delivery handling, and `pg-boss` transactional outbox sync back to BusinessFlow.
**Depends on:** Phase 2
**Plans:**
- [x] `1-PLAN.md` (Wave 1): RoutePulse enums, Zod contracts, and unit tests in `packages/shared`
- [x] `2-PLAN.md` (Wave 1): Phase 3 Drizzle schemas (`files`, `processed_events`, `routepulse`, `sales_order_items` composite unique), inline SQL migrations (`0004`, `0005`), `resetTestDb()` sync, and `app_runtime` RLS tests
- [x] `3-PLAN.md` (Wave 1): S3/MinIO storage adapter (`@aws-sdk/client-s3`), env config, `FilesModule`, and decoupled `OutboxWorker` (`routepulse.events` queue)
- [x] `4-PLAN.md` (Wave 2): BusinessFlow `SalesFulfillmentService`, `InventoryService` dispatch/return helpers, and idempotent `processed_events` outbox consumer
- [x] `5-PLAN.md` (Wave 2): RoutePulse Fleet module (`Drivers` & `Vehicles` CRUD, soft deactivation, unique constraints) and integration tests
- [x] `6-PLAN.md` (Wave 3): RoutePulse Deliveries module (multi-delivery allocation, `Idempotency-Key`, conflict-checked lifecycle, POD/presign uploads, outbox events, `AppModule` & `SalesOrders` wiring)
- [x] `7-PLAN.md` (Wave 4): RoutePulse Supertest integration, cross-company isolation, driver RBAC, concurrent `IN_TRANSIT` assignment, and outbox-sync test suites
- [x] `8-PLAN.md` (Wave 5): Typed `routepulse-api.ts`, enable RoutePulse navigation, update `core-shell.test.tsx`, and wire Sales Order detail linked deliveries
- [x] `9-PLAN.md` (Wave 6): Fleet web page (`/routepulse/fleet` — Drivers & Vehicles tabs, CRUD dialogs, status toggles)
- [x] `10-PLAN.md` (Wave 6): Deliveries list (`/routepulse/deliveries`), Create Delivery dialog (`Idempotency-Key`), and Delivery detail page (`/routepulse/deliveries/[id]`)
- [x] `11-PLAN.md` (Wave 7): RoutePulse RTL tests, Playwright Phase 3 E2E suite, `API.md`/`SETUP.md` sync, and full workspace CI verification gate

---

### Phase 4: Dashboards, Hardening & E2E Verification
**Status:** ✅ Complete and Verified (`7/7` must-haves, `8/8` plans, API `20/20` / `83/83` passed, E2E `4/4` passed in `5.4m`)
**Objective:** Build BusinessFlow/RoutePulse KPI dashboards, complete cross-company security & concurrency test coverage, run Playwright E2E smoke suite, and verify production build & docs.
**Depends on:** Phase 3
**Plans:**
- [x] `1-PLAN.md` (Wave 1): Dashboard Zod contracts, aggregate money validators, and unit tests in `packages/shared`
- [x] `2-PLAN.md` (Wave 1): API security headers, production env guards (`SWAGGER_ENABLED`, no wildcard `CORS_ORIGIN`), shutdown hooks, and hardening tests
- [x] `3-PLAN.md` (Wave 2): BusinessFlow KPI dashboard endpoint (`GET /api/v1/businessflow/dashboard`) with tenant-scoped SQL aggregations
- [x] `4-PLAN.md` (Wave 2): RoutePulse KPI dashboard endpoint (`GET /api/v1/routepulse/dashboard`) with tenant-scoped SQL aggregations
- [x] `5-PLAN.md` (Wave 3): Unified operational dashboard UI (`/dashboard`), typed API helper, RBAC gating, and RTL tests
- [x] `6-PLAN.md` (Wave 3): Dashboard isolation/RBAC/OpenAPI suite and cross-module security audit tests
- [x] `7-PLAN.md` (Wave 4): Full MVP Playwright E2E smoke suite, `API.md`/`SETUP.md`/`README.md` sync, and full workspace release gate
- [x] `8-PLAN.md` (Wave 5, Gap Closure): Host 20/20 API suite pass, `/register` hydration stabilization, clean `4/4` E2E run, and state sync

---

### Phase 5: Finance & Accounting (MVP v2.0)
**Status:** ✅ Executed (`13/13` plans across `7` waves — ready for final E2E & `/verify 5`)
**Objective:** Implement the dedicated `FinanceModule` with `Accountant` system role & `finance.*` RBAC permissions, Customer Invoices (AR, standalone and Sales Order-linked with partial invoicing), Invoice Payments (`Idempotency-Key`), Expenses with tenant-scoped categories and optional S3/MinIO receipts, and Finance KPI / P&L summary dashboard.
**Depends on:** Phase 4 (MVP v1.0)
**Plans:**
- [x] `1-PLAN.md` (Wave 1): Shared Finance enums, positive/signed `bigint` money helpers, 15 `finance.*` permissions, `Accountant`/`Manager` grants, Zod schemas & unit tests (`0528ce2`)
- [x] `2-PLAN.md` (Wave 1): Finance Drizzle schemas (5 tables), migrations `0006` & `0007` + `_journal.json`, `resetTestDb()` sync & `app_runtime` RLS/FK/CHECK tests (`4a4a50d`)
- [x] `3-PLAN.md` (Wave 1): Generalize `FilesService` scoped uploads (preserving delivery proof API) & add Finance `StatusBadge` tones with tests (`99cc5da`)
- [x] `4-PLAN.md` (Wave 2): Backend `InvoicesModule` (standalone + SO partial allocation, `bigint` math, `Idempotency-Key`, computed `OVERDUE`, void guard, `SalesOrdersService` reader hook) & tests (`9383079`)
- [x] `5-PLAN.md` (Wave 2): Backend `ExpensesModule` (tenant-scoped categories CRUD, `DRAFT→RECORDED→VOIDED` lifecycle, scoped receipt presign/attach) & tests (`505ad41`)
- [x] `6-PLAN.md` (Wave 3): Backend `PaymentsModule` (`Idempotency-Key`, `FOR UPDATE` overpayment protection, `PARTIALLY_PAID`/`PAID` transitions, active-sum void reversal) & concurrency tests (`9e8998a`)
- [x] `7-PLAN.md` (Wave 3): Backend `FinanceDashboard` (accrual/cash P&L, AR outstanding, overdue, 5 aging buckets, recent payments/expenses) & aggregation tests (`ce4d444`)
- [x] `8-PLAN.md` (Wave 4): Wire `FinanceModule` into `AppModule`, run dev `db:seed`, Supertest isolation/RBAC/concurrency/idempotency/OpenAPI suite & full API test gate (`e261384`)
- [x] `9-PLAN.md` (Wave 5): Web `finance-api.ts`, collapsible `Finance` nav group + breadcrumbs, `core-shell.test.tsx` & Sales Order detail linked invoices card (`d16b915`)
- [x] `10-PLAN.md` (Wave 6): Web `/finance` Overview & P&L dashboard view with accrual/cash labels, AR aging, overdue invoices, date filter & RBAC gating (`6dbd5f2`)
- [x] `11-PLAN.md` (Wave 6): Web `/finance/invoices` list, standalone & from-SO dialogs (stable `Idempotency-Key`), `RecordPaymentDialog` & `/finance/invoices/[id]` detail page (`c412c4a`)
- [x] `12-PLAN.md` (Wave 6): Web `/finance/expenses` page (`Expenses` & `Categories` tabs, receipt presign/PUT/attach/download, record/void, RBAC gating) (`d33edde`)
- [x] `13-PLAN.md` (Wave 7): Finance RTL page tests, Playwright Phase 5 E2E suite, `API.md`/`RBAC_AND_PERMISSIONS.md` sync & full workspace CI verification gate

---

### Phase 6: RoutePulse Route Planning & Stops (MVP v2.0)
**Status:** ✅ Implemented & API-tested (`routepulse-routes.spec.ts` 2/2, `typecheck` 4/4, `lint` 4/4, `shared` 50/50, `ui` 20/20, `web` 38/38)
**Objective:** Add delivery route planning (`routes`, `route_stops`), ordered stop management & atomic reordering, active driver/vehicle conflict protection, RBAC (`routepulse.route.*` with Driver own-route scoping), `/routepulse/routes` web UI, and Phase 6 RLS/API/E2E suites.
**Depends on:** Phase 3 (RoutePulse MVP)

---

### Phase 7: Customer RMA Returns & Refunds (MVP v2.0)
**Status:** ✅ Implemented (`typecheck` 4/4, `lint` 4/4, `shared` 54/54, `ui` 20/20, `web` 38/38 — run migrations `0010`/`0011` & `db:seed` on host)
**Objective:** Add customer return authorizations (`sales_returns`, `sales_return_items`), approval/rejection/cancel/receive/refund lifecycle, `SALE_RETURN` inventory restocking via `InventoryService.returnStockInTx`, RBAC (`sales.return.*`), and `/businessflow/returns` web UI.
**Depends on:** Phase 2 (BusinessFlow MVP) & Phase 5 (Finance)

---

### Phase 8: Live GPS Tracking & Driver Updates (MVP v2.0)
**Status:** ✅ Implemented (`typecheck` 4/4, `lint` 4/4 — run migrations `0012`/`0013` & `db:seed` on host)
**Objective:** Add append-only `location_pings` tracking, live active driver locations, paginated ping history, `Driver` own-profile scoping, RBAC (`routepulse.tracking.*`), and `/routepulse/tracking` live polling dashboard.
**Depends on:** Phase 6 (RoutePulse Route Planning)

---

### Phase 9: SaaS Billing & Subscriptions (MVP v2.0)
**Status:** ✅ Complete & Verified (`billing-rls` 3/3, `billing` 3/3, quota enforcement active, `billing_plans` read-only hardened)
**Objective:** Add global `billing_plans` catalog, RLS-isolated `company_subscriptions`, live resource quota tracking (`users`, `warehouses`, `drivers`), enforced quota guards, Owner-only plan change/cancel/resume API (`/api/v1/billing`), and `/billing` UI.
**Depends on:** Phase 1 (Core Platform)

---

## Progress Summary

| Phase | Status | Plans | Complete |
|-------|--------|-------|----------|
| 1 | ✅ | 15 | 100% |
| 2 | ✅ | 15 | 100% |
| 3 | ✅ | 11 | 100% |
| 4 | ✅ | 8 | 100% |
| 5 | ✅ | 13 | 100% |
| 6 | ✅ | 1 | 100% |
| 7 | ✅ | 1 | 100% |
| 8 | ✅ | 1 | 100% |
| 9 | ✅ | 1 | 100% |
