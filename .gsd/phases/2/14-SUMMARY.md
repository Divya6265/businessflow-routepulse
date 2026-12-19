---
phase: 2
plan: 14
status: complete
completed_at: 2026-12-19T20:59:00+05:30
---

# Summary: Plan 2.14 — BusinessFlow RTL Tests, Playwright Phase 2 E2E & CI Gate

## Results
- 3/3 tasks completed across `@workspace/web` and `tests/e2e/phase2`.
- Added `apps/web/src/test/businessflow-pages.test.tsx` (exact decimal totals, default-variant replacement requirement, `Idempotency-Key` retry stability across `500`, `Out of Stock`/`Low Stock` badges, RBAC action hiding, distinct transfer warehouses).
- Added `tests/e2e/phase2/businessflow.spec.ts` verifying the complete end-to-end Phase 2 BusinessFlow workflow (Categories, multi-variant Products & default swap/delete, Warehouses, Stock Adjustment, Transfers, Suppliers, PO create/confirm/partial-receive/full-receive, Customers, SO create/confirm/cancel release) and Company B multi-tenant isolation.
- Real bugs caught and fixed during testing:
  1. `apps/web/src/app/(app)/businessflow/inventory/page.tsx` — switched `activeTab` to `'balances'` once `/auth/me` permissions finish loading.
  2. `apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx` — initialized/cleared hidden simple-product fields (`sku`, `barcode`, `sellingPrice`, `costPrice`) to `undefined` when `hasVariants` is enabled.
  3. `apps/web/src/lib/businessflow-api.ts` — always sent `body: JSON.stringify(input ?? {})` in `deleteVariant()` for `ZodValidationPipe`.
  4. `apps/web/src/modules/businessflow/partners/partner-dialog.tsx` & `orders/{purchase,sales}-order-form-dialog.tsx` — normalized optional blank inputs (`email`, `expectedDate`, `orderNumber`) to `null`/`undefined`.
- Verified:
  - `pnpm -r typecheck` passed (`4/4` packages)
  - `pnpm -r lint` passed (`4/4` packages)
  - `pnpm --filter @workspace/shared test` passed (`3/3` files, `15/15` tests)
  - `pnpm --filter @workspace/ui test` passed (`1/1` file, `10/10` tests)
  - `pnpm --filter @workspace/web test` passed (`3/3` files, `15/15` tests)
  - `pnpm exec playwright test tests/e2e/phase2/businessflow.spec.ts` passed (`1/1`, `1.8m`)
  - Phase 1 E2E (`tests/e2e/phase1/core-platform.spec.ts`) passed (`1/1`, `56.0s`)

## Files Changed
- `apps/web/src/test/businessflow-pages.test.tsx`
- `tests/e2e/phase2/businessflow.spec.ts`
- `apps/web/src/app/(app)/businessflow/inventory/page.tsx`
- `apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx`
- `apps/web/src/lib/businessflow-api.ts`
- `apps/web/src/modules/businessflow/partners/partner-dialog.tsx`
- `apps/web/src/modules/businessflow/orders/purchase-order-form-dialog.tsx`
- `apps/web/src/modules/businessflow/orders/sales-order-form-dialog.tsx`
