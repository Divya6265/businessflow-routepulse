---
phase: 5
plan: 13
wave: 7
depends_on:
  - 10
  - 11
  - 12
files_modified:
  - apps/web/src/test/finance-pages.test.tsx
  - tests/e2e/phase5/finance.spec.ts
  - docs/02-architecture/API.md
  - docs/02-architecture/RBAC_AND_PERMISSIONS.md
autonomous: true

must_haves:
  truths:
    - "RTL tests verify /finance P&L (including negative net profit & accrual/cash labels), /finance/invoices (OVERDUE filter, from-SO Idempotency-Key), /finance/invoices/[id] (issue, record payment, void payment, void invoice guard, read-only Manager RBAC), /finance/expenses (tabs, receipt presign/PUT/attach, category RBAC), and Sales Order detail linked invoices"
    - "Playwright Phase 5 E2E suite passes live end-to-end across isolated API (4100) + Web (3100) + Postgres + MinIO, covering SO -> partial invoice -> issue -> partial payment -> full payment -> expense + category -> receipt -> /finance P&L verification -> cross-company isolation"
    - "docs/02-architecture/API.md and docs/02-architecture/RBAC_AND_PERMISSIONS.md document all Phase 5 Finance endpoints, Idempotency-Key headers, 15 finance.* permissions, and updated Accountant/Manager grants"
    - "Full workspace verification gate (typecheck, lint, test, build, test:e2e) passes cleanly"
  artifacts:
    - "apps/web/src/test/finance-pages.test.tsx"
    - "tests/e2e/phase5/finance.spec.ts"
    - "docs/02-architecture/API.md"
    - "docs/02-architecture/RBAC_AND_PERMISSIONS.md"
---

# Plan 5.13: Finance RTL Tests, Playwright E2E Suite, Docs Sync & Full CI Gate

## Objective
Add comprehensive React Testing Library tests for all Finance pages and the updated Sales Order detail card, create the live Playwright Phase 5 multi-tenant E2E suite, synchronize `API.md` and `RBAC_AND_PERMISSIONS.md`, and run the full workspace verification gate (`typecheck`, `lint`, `test`, `build`, and `test:e2e`).

## Context
Load these files for context:
- apps/web/src/test/core-shell.test.tsx
- tests/e2e/phase4/mvp-smoke.spec.ts (or tests/e2e/phase3/routepulse.spec.ts)
- playwright.config.ts
- docs/02-architecture/API.md
- docs/02-architecture/RBAC_AND_PERMISSIONS.md

## Tasks

<task type="auto">
  <name>Write RTL tests for Finance pages and Sales Order linked invoices</name>
  <files>
    apps/web/src/test/finance-pages.test.tsx
  </files>
  <action>
    Write Vitest + RTL tests mocking `global.fetch` cleanly (matching `apps/web/src/test/core-shell.test.tsx` patterns):
    1. **Finance Overview (`/finance`):** renders accrual and cash profit labels explicitly, displays negative net profit (`-$20.00`, `-$450.00`), AR aging buckets, top overdue invoice link, empty state, and error retry; unauthorized user without `finance.report.view` does NOT call `/finance/dashboard`.
    2. **Invoices List & From-SO Dialog (`/finance/invoices`):** filters by `OVERDUE`, opens `CreateInvoiceFromSoDialog`, verifies partial quantity submission sends `Idempotency-Key` header on `POST /finance/invoices/from-sales-order` and reuses the same key across retry after a transient 500 error.
    3. **Invoice Detail (`/finance/invoices/[id]`):**
       - `DRAFT`: Issue sends `Idempotency-Key` to `POST /finance/invoices/:id/issue`; Void button visible.
       - `PARTIALLY_PAID` with active payment: Void Invoice button is NOT rendered; Record Payment sends `Idempotency-Key` and rejects client-side overpayment before fetch; Void Payment submits reason to `POST /finance/payments/:id/void`.
       - Read-only `Manager` (only `finance.invoice.view` / `finance.payment.view`): sees invoice & payment history, does NOT see Issue, Edit Draft, Void Invoice, Record Payment, or Void Payment buttons.
    4. **Expenses & Categories (`/finance/expenses`):**
       - Switches to `Categories` tab; read-only `Manager` cannot see `New Category` / `Edit` / `Delete`.
       - `Accountant` creates an expense with a PNG receipt file and verifies the exact 4-step sequence: `POST /finance/expenses` → `POST /finance/expenses/:id/receipt/presign` → `PUT <uploadUrl>` → `POST /finance/expenses/:id/receipt`.
       - Record & Void buttons transition correctly and respect RBAC.
    5. **Sales Order Detail linked invoices:** renders linked invoice row & `Create Invoice` link when user has `finance.invoice.view` + `finance.invoice.create`, and does NOT fetch `/finance/invoices` for `Sales Staff`.
  </action>
  <verify>pnpm --filter @workspace/web test src/test/finance-pages.test.tsx && pnpm --filter @workspace/web typecheck && pnpm --filter @workspace/web lint</verify>
  <done>All Finance RTL tests pass with zero warnings or errors.</done>
</task>

<task type="auto">
  <name>Write Playwright Phase 5 multi-tenant Finance E2E suite</name>
  <files>
    tests/e2e/phase5/finance.spec.ts
  </files>
  <action>
    Follow `tests/e2e/phase3/routepulse.spec.ts` / `tests/e2e/phase4/mvp-smoke.spec.ts` conventions (isolated API 4100 + Web 3100 + Mailpit verification + fresh unique company slugs):
    1. Register & verify Company A owner and Company B owner; create Company A & Company B.
    2. In Company A: create category, stocked product, warehouse, initial stock adjustment, customer, and confirmed Sales Order (qty 4 @ `25.00` = `100.00`).
    3. Navigate to Sales Order detail → click `Create Invoice` → partial-invoice 2 units (`50.00`) → verify redirect to `/finance/invoices/[id]` with `DRAFT` status & `50.00` total → click `Issue Invoice` → verify `ISSUED`.
    4. Record partial payment of `20.00` (`BANK_TRANSFER`) → verify `PARTIALLY_PAID` and balance due `30.00`; verify `Void Invoice` button is hidden.
    5. Record remaining payment of `30.00` → verify `PAID` and balance due `0.00`.
    6. Go to `/finance/expenses` → create category `Logistics Fuel` → create `DRAFT` expense (`15.00`) with a small generated PNG receipt (when MinIO is running; assert receipt upload & download link works!) → click `Record` → verify `RECORDED`.
    7. Go to `/finance` Overview & P&L → verify `Total Invoiced: $50.00`, `Total Collected: $50.00`, `Recorded Expenses: $15.00`, `Net Operating Profit (Accrual): $35.00`, `Net Operating Profit (Cash): $35.00`, `AR Outstanding: $0.00`.
    8. Cross-company check: sign in/switch as Company B owner, visit `/finance/invoices` and `/finance/expenses` (assert zero Company A records), and verify direct API calls with Company B token against Company A's invoice ID and expense ID return `404`.
  </action>
  <verify>pnpm test:e2e tests/e2e/phase5/finance.spec.ts</verify>
  <done>Playwright Phase 5 E2E suite passes cleanly end-to-end.</done>
</task>

<task type="auto">
  <name>Sync API.md and RBAC_AND_PERMISSIONS.md and run full workspace CI gate</name>
  <files>
    docs/02-architecture/API.md
    docs/02-architecture/RBAC_AND_PERMISSIONS.md
  </files>
  <action>
    1. In `docs/02-architecture/API.md`, document all Phase 5 Finance endpoints:
       - `GET/POST /api/v1/finance/invoices`, `POST /api/v1/finance/invoices/from-sales-order` (`Idempotency-Key`), `GET/PATCH /api/v1/finance/invoices/:id`, `POST /:id/issue` (`Idempotency-Key`), `POST /:id/void`, `GET /api/v1/finance/sales-orders/:salesOrderId/invoiceable-items`, `GET /api/v1/businessflow/sales-orders/:id/invoices`
       - `GET/POST /api/v1/finance/payments` (`Idempotency-Key`), `GET /api/v1/finance/payments/:id`, `POST /:id/void`
       - `GET/POST /api/v1/finance/expense-categories`, `PATCH/DELETE /:id`
       - `GET/POST /api/v1/finance/expenses`, `GET/PATCH /:id`, `POST /:id/record`, `POST /:id/void`, `POST /:id/receipt/presign`, `POST /:id/receipt`
       - `GET /api/v1/finance/dashboard`
    2. In `docs/02-architecture/RBAC_AND_PERMISSIONS.md`, add all 15 `finance.*` permissions and document updated `Owner`, `Admin`, `Accountant`, and `Manager` grants (explicitly noting `Sales Staff` lacks `finance.*` and cannot hit `/businessflow/sales-orders/:id/invoices`).
    3. Run the full workspace verification gate: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` (and confirm `pnpm test:e2e tests/e2e/phase5/finance.spec.ts` passed; run full `pnpm test:e2e` if time/infra permits to confirm no regressions).
  </action>
  <verify>pnpm typecheck && pnpm lint && pnpm test && pnpm build</verify>
  <done>Docs are synchronized and full workspace typecheck, lint, test, and build gates pass cleanly.</done>
</task>

## Must-Haves
- [ ] All Finance RTL tests and Playwright Phase 5 E2E test pass
- [ ] `API.md` and `RBAC_AND_PERMISSIONS.md` accurately reflect implemented Phase 5 endpoints and permissions
- [ ] Full workspace `typecheck`, `lint`, `test`, and `build` pass with zero errors

## Success Criteria
- [ ] `finance-pages.test.tsx` passes
- [ ] `tests/e2e/phase5/finance.spec.ts` passes
- [ ] `pnpm typecheck && pnpm lint && pnpm test && pnpm build` exits 0
