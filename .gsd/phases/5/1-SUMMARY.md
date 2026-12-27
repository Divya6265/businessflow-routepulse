---
phase: 5
plan: 1
status: complete
---

# Plan 5.1 Summary — Shared Finance Contracts & RBAC

## Completed
- Added Finance enums to `packages/shared/src/common/enums.ts`
- Extended `packages/shared/src/common/money.ts` with positive/signed `bigint` minor-unit helpers
- Added 15 `finance.*` permissions to `packages/shared/src/rbac/permissions.ts`
- Updated `Accountant`, `Owner`, `Admin`, and `Manager` system role grants in `packages/shared/src/rbac/system-roles.ts`
- Added `invoices.schema.ts`, `payments.schema.ts`, `expenses.schema.ts`, `dashboard.schema.ts`, and `finance.spec.ts` under `packages/shared/src/finance/` and exported from `packages/shared/src/index.ts`

## Verification
- `pnpm --filter @workspace/shared build` — PASS
- `pnpm --filter @workspace/shared test` — **6/6 files, 44/44 tests PASS** (`finance.spec.ts` 13/13)
