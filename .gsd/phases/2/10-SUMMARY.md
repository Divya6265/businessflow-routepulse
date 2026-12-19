---
phase: 2
plan: 10
status: complete
completed_at: 2026-12-19T19:31:00+05:30
---

# Summary: Plan 2.10 — Web API Idempotency, BusinessFlow Client, Expandable Navigation & `core-shell.test.tsx` (`apps/web`)

## Results
- 3/3 tasks completed across `@workspace/ui` and `@workspace/web`.
- Added `idempotencyKey?: string` to `ApiRequestOptions` in `apps/web/src/lib/api-client.ts` to emit `Idempotency-Key` headers cleanly without leaking into `fetch` options.
- Created `apps/web/src/lib/businessflow-api.ts` wrapping all Phase 2 BusinessFlow endpoints with `@workspace/shared` types (`DeleteVariantInput`, `UpdateVariantInput`, explicit caller-supplied `idempotencyKey`).
- Added `collapsible`/`defaultOpen` auto-expand toggle support to `SidebarNavGroup` in `packages/ui/src/layouts/sidebar.tsx`.
- Expanded `apps/web/src/modules/core/navigation.ts` to all 8 live BusinessFlow routes under a collapsible section + dynamic detail breadcrumbs while preserving RoutePulse `Phase 3` placeholders.
- Updated `apps/web/src/app/(app)/dashboard/page.tsx` BusinessFlow card to `Active` with `PermissionGuard` quick links.
- Updated `apps/web/src/test/core-shell.test.tsx` for Driver/Sales Staff/Owner BusinessFlow RBAC, collapsible section toggle, detail breadcrumbs, and `Idempotency-Key` header emission.
- Verified:
  - `pnpm --filter @workspace/ui typecheck` passed (`0` errors)
  - `pnpm --filter @workspace/web typecheck` passed (`0` errors)
  - `pnpm --filter @workspace/web lint` passed (`0` errors)
  - `pnpm --filter @workspace/web test` passed (`2/2` files, `10/10` tests)

## Files Changed
- `packages/ui/src/layouts/sidebar.tsx`
- `apps/web/src/lib/api-client.ts`
- `apps/web/src/lib/businessflow-api.ts`
- `apps/web/src/modules/core/navigation.ts`
- `apps/web/src/app/(app)/dashboard/page.tsx`
- `apps/web/src/test/core-shell.test.tsx`
