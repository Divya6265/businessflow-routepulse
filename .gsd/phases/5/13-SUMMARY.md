---
phase: 5
plan: 13
completed_at: 2026-12-27T13:26:00Z
duration_minutes: 8
---

# Summary: Finance RTL Tests, Playwright E2E Suite, Docs Sync & Full CI Gate

## Results
- 3/3 plan deliverables completed (`finance-pages.test.tsx`, `tests/e2e/phase5/finance.spec.ts`, and `API.md` + `RBAC_AND_PERMISSIONS.md` sync).
- `apps/web` RTL tests (`src/test/finance-pages.test.tsx`), `typecheck`, and `lint` all passed in sandbox.
- Per coordinator instructions, no `git add` / `git commit` commands were executed and `BypassSandbox: true` was not used; the coordinator will run the full workspace CI gate (including live Playwright E2E) and commit.

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Write RTL tests for Finance pages and Sales Order linked invoices (`apps/web/src/test/finance-pages.test.tsx`) | Deferred to coordinator | ✅ |
| 2 | Write Playwright Phase 5 multi-tenant Finance E2E suite (`tests/e2e/phase5/finance.spec.ts`) | Deferred to coordinator | ✅ |
| 3 | Sync `docs/02-architecture/API.md` and `docs/02-architecture/RBAC_AND_PERMISSIONS.md` (full CI gate & Playwright E2E delegated to coordinator) | Deferred to coordinator | ✅ (docs synced; full CI gate pending coordinator) |

## Deviations Applied
- `[Rule 3 - Blocking]` Added explicit `15_000` ms timeout to the 4 multi-step dialog `userEvent` RTL tests in `apps/web/src/test/finance-pages.test.tsx` after the initial run hit Vitest's default 5,000 ms timeout in two tests (`5135ms` and `5097ms`) under sandboxed jsdom; all 9/9 tests subsequently passed in `7144ms`.
- Per coordinator invocation instructions, skipped `git add` / `git commit`, skipped `BypassSandbox: true`, and left full workspace CI (`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`) and live Playwright E2E execution (`pnpm test:e2e tests/e2e/phase5/finance.spec.ts`) for the coordinator.

## Files Changed
- `apps/web/src/test/finance-pages.test.tsx` (created) — 9 Vitest + RTL tests covering:
  - `/finance` P&L accrual & cash labels, negative net profit (`-$20.00`, `-$450.00`), AR aging buckets, top overdue invoice link, empty states, error retry, and RBAC skip of `/finance/dashboard` when lacking `finance.report.view`.
  - `/finance/invoices` `OVERDUE` filter (`status=OVERDUE`) and `CreateInvoiceFromSoDialog` partial-quantity submit verifying `Idempotency-Key` header is sent and reused verbatim across retry after a transient 500 error.
  - `/finance/invoices/[id]` `DRAFT` issue (`Idempotency-Key` + `Void Invoice` visible), `PARTIALLY_PAID` with active payment (`Void Invoice` hidden, client-side overpayment rejection before fetch, valid payment `Idempotency-Key`, `Void Payment` submitting `{ reason }`), and read-only `Manager` hiding all mutation buttons.
  - `/finance/expenses` read-only `Manager` hiding expense and category mutation controls (`Expenses` and `Categories` tabs), and `Accountant` executing the exact 4-step PNG receipt flow (`POST /finance/expenses` -> `POST /finance/expenses/:id/receipt/presign` -> `PUT <uploadUrl>` -> `POST /finance/expenses/:id/receipt`) plus `Record` and `Void` transitions.
  - `/businessflow/sales-orders/[id]` linked invoices row and `Create Invoice` link when permitted, and verifying `Sales Staff` does not fetch `/finance/invoices`.
- `tests/e2e/phase5/finance.spec.ts` (created) — Playwright E2E test following `phase4/mvp-smoke.spec.ts` / `phase3/routepulse.spec.ts` conventions:
  - Registers & verifies Company A and Company B owners via Mailpit and creates isolated workspaces.
  - Creates category, product (`25.00` sell / `10.00` cost), warehouse, stock adjustment (`10`), customer (`Harbor Retail`), and confirmed Sales Order (`4 @ 25.00 = 100.00`).
  - Partial-invoices `2` units (`50.00`) from SO detail -> verifies `DRAFT` & `50.00` -> issues (`ISSUED`) -> records `20.00` `BANK_TRANSFER` (`PARTIALLY PAID`, balance `30.00`, `Void Invoice` hidden) -> records `30.00` (`PAID`, balance `0.00`).
  - Navigates to `/finance/expenses` -> creates `Logistics Fuel` category -> creates `DRAFT` expense (`15.00`, vendor `Metro Fuel`) with a generated 1x1 PNG receipt -> asserts `View / Download` button, verifies receipt `receiptFileId`, `mimeType === 'image/png'`, and HTTP 200 download from presigned MinIO URL -> clicks `Record` -> asserts `RECORDED`.
  - Navigates to `/finance` -> asserts `Total Invoiced: $50.00`, `Total Collected: $50.00`, `Recorded Expenses: $15.00`, `AR Outstanding: $0.00`, `Net Operating Profit (Accrual Basis): $35.00`, `Net Operating Profit (Cash Basis): $35.00`.
  - Verifies zero runtime/console/403/500 errors for Owner A.
  - Signs up Company B in a second browser context -> asserts zero Company A invoices/expenses in UI, `404` on direct API reads of Company A's invoice ID and expense ID, and `403` on spoofed `X-Company-Id: <companyAId>`.
- `docs/02-architecture/API.md` (updated to v1.2) — Added `GET /sales-orders/:id/invoices`, new section `7. Finance APIs` covering all invoice, payment, expense-category, expense, receipt presign/attach, and dashboard endpoints, renumbered sections 8–16, and expanded the `Idempotency-Key` section to include the three Finance idempotent endpoints.
- `docs/02-architecture/RBAC_AND_PERMISSIONS.md` (updated) — Added all 15 `finance.*` permissions, removed stale "deferred post-MVP" notes, documented `Owner`/`Admin`/`Accountant` full Finance grants, `Manager` read-only Finance access, and `Sales Staff` exclusion (explicitly noting `GET /api/v1/businessflow/sales-orders/:id/invoices` requires both `sales.order.view` and `finance.invoice.view`), plus a Phase 5 Finance Role Grant Matrix.

## Verification
- `pnpm --filter @workspace/web test src/test/finance-pages.test.tsx`: ✅ Passed (`Test Files 1 passed (1)`, `Tests 9 passed (9)`, duration `21.26s`, tests `7144ms`, exit 0).
- `pnpm --filter @workspace/web typecheck`: ✅ Passed (exit 0).
- `pnpm --filter @workspace/web lint`: ✅ Passed (exit 0).
- `pnpm test:e2e tests/e2e/phase5/finance.spec.ts`: ⏳ Pending coordinator run (requires live API 4100, Web 3100, Postgres, Mailpit, MinIO outside sandbox).
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`: ⏳ Pending coordinator run.

## Deferred
- **Out-of-scope React warning observed in RTL stderr:** `CreateInvoiceFromSoDialog` (`apps/web/src/modules/finance/invoices/create-invoice-from-so-dialog.tsx`) passes `value={selectedSalesOrderId || undefined}` to `SelectInput`, triggering `Select is changing from uncontrolled to controlled.` when selecting a sales order. Not modified here to stay strictly within `13-PLAN.md` `files_modified` scope.
- **Full workspace CI gate & live E2E run + git commit:** To be executed by the coordinator after this handoff.
