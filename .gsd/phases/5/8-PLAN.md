---
phase: 5
plan: 8
wave: 4
depends_on:
  - 5
  - 6
  - 7
files_modified:
  - apps/api/src/modules/finance/finance.module.ts
  - apps/api/src/app.module.ts
  - apps/api/src/test/integration/finance-security.spec.ts
autonomous: true

must_haves:
  truths:
    - "FinanceModule is mounted cleanly in AppModule with zero circular dependencies and exposes all /api/v1/finance/* endpoints in OpenAPI"
    - "Dev database is re-seeded with all 15 finance.* permissions and updated Accountant & Manager system role grants"
    - "Supertest security suite proves unauthenticated 401, Company A vs B isolation (404/403), full RBAC matrix (Owner, Admin, Accountant, Manager, Sales Staff), concurrent payment safety, Idempotency-Key replay/mismatch, cross-tenant file attach denial, and Sales Order linked-invoice RBAC protection"
  artifacts:
    - "apps/api/src/modules/finance/finance.module.ts"
    - "apps/api/src/app.module.ts"
    - "apps/api/src/test/integration/finance-security.spec.ts"
---

# Plan 5.8: Wire FinanceModule into AppModule, Seed RBAC & Supertest Security Suite

## Objective
Create the top-level `FinanceModule`, register it in `AppModule`, sync system RBAC permissions/roles into the dev database via `db:seed`, and run a full HTTP Supertest security, cross-tenant isolation, RBAC (`Accountant`, `Manager`, `Sales Staff`, `Owner`, `Admin`), concurrency, and idempotency test suite against the live NestJS application and PostgreSQL `app_runtime`.

## Context
Load these files for context:
- apps/api/src/app.module.ts
- apps/api/src/modules/businessflow/businessflow.module.ts
- apps/api/src/modules/finance/invoices/invoices.module.ts
- apps/api/src/modules/finance/payments/payments.module.ts
- apps/api/src/modules/finance/expenses/expenses.module.ts
- apps/api/src/modules/finance/dashboard/finance-dashboard.controller.ts
- apps/api/src/modules/finance/dashboard/finance-dashboard.service.ts
- apps/api/src/infrastructure/database/seed.ts

## Tasks

<task type="auto">
  <name>Create FinanceModule, wire into AppModule, and sync dev RBAC seed</name>
  <files>
    apps/api/src/modules/finance/finance.module.ts
    apps/api/src/app.module.ts
  </files>
  <action>
    1. Create `apps/api/src/modules/finance/finance.module.ts`:
       - `imports: [InvoicesModule, PaymentsModule, ExpensesModule]`
       - `controllers: [FinanceDashboardController]`
       - `providers: [FinanceDashboardService]`
       - `exports: [InvoicesModule, PaymentsModule, ExpensesModule]`
    2. Import `FinanceModule` in `apps/api/src/app.module.ts` alongside `BusinessFlowModule` and `RoutePulseModule`.
    3. Run `pnpm --filter @workspace/api db:seed` to sync the 15 `finance.*` permissions and updated `Accountant` / `Manager` system roles into the dev PostgreSQL database.
    AVOID: Putting `FinanceModule` in `BusinessFlowModule` or adding `forwardRef` (the dependency graph must stay strictly one-way: `FinanceModule -> BusinessFlowModule`).
  </action>
  <verify>pnpm --filter @workspace/api build && pnpm --filter @workspace/api db:seed</verify>
  <done>`@workspace/api` builds cleanly with zero circular dependency errors and dev DB RBAC is seeded.</done>
</task>

<task type="auto">
  <name>Write Supertest Finance isolation, RBAC, concurrency, idempotency & OpenAPI suite</name>
  <files>
    apps/api/src/test/integration/finance-security.spec.ts
  </files>
  <action>
    Boot the full NestJS `AppModule` with `createTestRuntimeDatabaseService` (and stubbed `StorageService` / `MailService` if needed so no external MinIO/Mailpit is required for HTTP security tests), using `resetTestDb()` and real signup/verify/login or session JWTs matching existing Phase 2/3 Supertest security specs:
    1. **Unauthenticated (`401`):** `GET /api/v1/finance/invoices`, `GET /api/v1/finance/payments`, `GET /api/v1/finance/expenses`, `GET /api/v1/finance/expense-categories`, `GET /api/v1/finance/dashboard` all return `401`.
    2. **Company A vs Company B isolation:**
       - Company A creates customer, confirmed SO, SO-linked invoice, standalone invoice, payment, expense category, expense, and receipt file.
       - Company B attempting `GET`/`PATCH`/`POST issue`/`POST void` on Company A's invoice returns `404`.
       - Company B attempting `GET`/`POST void` on Company A's payment returns `404`.
       - Company B attempting `GET`/`PATCH`/`POST record`/`POST void`/`POST receipt/presign`/`POST receipt` on Company A's expense returns `404`.
       - Company B attempting to attach Company A's `fileId` to Company B's expense returns `404`.
       - Company B attempting to spoof `X-Company-Id: <companyAId>` returns `403 TENANT_ACCESS_DENIED`.
       - Company B `GET /finance/invoices`, `/payments`, `/expenses`, `/expense-categories`, `/dashboard` return zero Company A records.
    3. **RBAC matrix enforcement:**
       - `Owner` & `Admin`: succeed across invoice/payment/expense/category/dashboard operations.
       - `Accountant`: succeeds on `POST /finance/invoices`, `issue`, `POST /finance/payments`, `POST /finance/expense-categories`, `POST /finance/expenses`, `record`, `GET /finance/dashboard`, AND succeeds on read-only `GET /businessflow/sales-orders`, `GET /businessflow/sales-orders/:id/invoices`, `GET /businessflow/purchase-orders`, `GET /businessflow/customers`, `GET /businessflow/suppliers`, `GET /businessflow/dashboard`; denied `POST /businessflow/sales-orders` (`403`) and `POST /businessflow/purchase-orders` (`403`).
       - `Manager`: succeeds on `GET /finance/invoices`, `GET /finance/payments`, `GET /finance/expenses`, `GET /finance/expense-categories`, `GET /finance/dashboard`, `GET /businessflow/sales-orders/:id/invoices`; denied `POST /finance/invoices`, `POST /finance/payments`, `POST /finance/expenses`, `POST /finance/expense-categories` (`403`).
       - `Sales Staff`: denied `GET /finance/invoices`, `GET /finance/dashboard`, AND denied `GET /businessflow/sales-orders/:id/invoices` (`403 PERMISSION_DENIED`) even though they can read `GET /businessflow/sales-orders/:id` (`200`).
    4. **HTTP Concurrency & Idempotency-Key:**
       - Replay `POST /api/v1/finance/invoices/from-sales-order`, `POST /api/v1/finance/invoices/:id/issue`, and `POST /api/v1/finance/payments` with identical `Idempotency-Key` → returns identical resource ID; mismatched payload with same key → `409 DUPLICATE_IDEMPOTENCY_KEY`.
       - Simultaneous `Promise.all` of two `POST /api/v1/finance/payments` for `60.00` on a `100.00` invoice → exactly one `201`, one `409`.
    5. **OpenAPI check:** Verify Swagger document builder includes `/finance/invoices`, `/finance/invoices/from-sales-order`, `/finance/payments`, `/finance/expenses`, `/finance/expense-categories`, `/finance/dashboard`, and `/businessflow/sales-orders/{id}/invoices`.
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/finance-security.spec.ts</verify>
  <done>All Supertest isolation, RBAC, concurrency, idempotency, and OpenAPI checks pass.</done>
</task>

<task type="auto">
  <name>Run full API test & lint verification for Phase 5 backend</name>
  <files>
    apps/api/src/app.module.ts
  </files>
  <action>
    Execute the complete `@workspace/api` typecheck, lint, and full test suite to verify zero regressions in Core Platform, BusinessFlow, RoutePulse, and Dashboard modules alongside the new Finance module. Fix any regressions if discovered (keeping changes strictly minimal and focused).
  </action>
  <verify>pnpm --filter @workspace/api typecheck && pnpm --filter @workspace/api lint && pnpm --filter @workspace/api test</verify>
  <done>100% of `@workspace/api` tests, typecheck, and lint pass cleanly.</done>
</task>

## Must-Haves
- [ ] `FinanceModule` mounts cleanly in `AppModule` with strictly one-way dependency on `BusinessFlowModule`
- [ ] Supertest proves cross-company isolation, `Accountant`/`Manager`/`Sales Staff` RBAC, concurrent payment safety, and `Idempotency-Key` behavior
- [ ] Zero regressions across all existing Core, BusinessFlow, RoutePulse, and Dashboard API tests

## Success Criteria
- [ ] `finance-security.spec.ts` passes
- [ ] Full `pnpm --filter @workspace/api test` passes
