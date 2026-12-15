---
phase: 2
plan: 2
status: complete
completed_at: 2026-12-15T22:30:00+05:30
---

# Summary: Plan 2.2 — Expandable Sidebar, `DatePicker`, `Textarea` & RTL Tests (`packages/ui`)

## Results
- 2/2 tasks completed in `@workspace/ui`.
- Added `DatePicker` (`type="date"` with `forwardRef` and `hasError`/`aria-invalid`) and `Textarea` (`forwardRef` and `hasError`/`aria-invalid`) matching `@workspace/ui` design tokens, exported from `src/index.ts`.
- Extended `SidebarNavGroup` (`collapsible?: boolean`, `defaultOpen?: boolean`) in `layouts/sidebar.tsx` with accessible `aria-expanded` toggles and active-path auto-expansion while keeping collapsed icon navigation and RBAC group hiding intact.
- Verified with RTL unit tests, typecheck, and ESLint.

## Files Changed
- `packages/ui/src/components/{date-picker,textarea}.tsx`
- `packages/ui/src/layouts/sidebar.tsx`
- `packages/ui/src/index.ts`
- `packages/ui/src/__tests__/components.test.tsx`

## Verification
- `pnpm --filter @workspace/ui typecheck` → Exit code `0`.
- `pnpm --filter @workspace/ui lint` → Exit code `0`.
- `pnpm --filter @workspace/ui test` → `1` test file passed (`components.test.tsx`: `10` tests passed).
