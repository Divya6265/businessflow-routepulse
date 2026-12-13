---
phase: 1
plan: 5
wave: 4
depends_on: ["04"]
files_modified:
  - packages/ui/src/components/status-badge.tsx
  - packages/ui/src/components/confirmation-dialog.tsx
  - packages/ui/src/components/data-table.tsx
  - packages/ui/src/components/table-controls.tsx
  - packages/ui/src/components/states.tsx
  - packages/ui/src/components/permission-guard.tsx
  - packages/ui/src/layouts/application-layout.tsx
  - packages/ui/src/layouts/sidebar.tsx
  - packages/ui/src/layouts/topbar.tsx
  - packages/ui/src/layouts/tenant-switcher.tsx
  - packages/ui/src/layouts/page-header.tsx
  - packages/ui/src/index.ts
  - packages/ui/vitest.config.ts
  - packages/ui/src/__tests__/components.test.tsx
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "Shared operational composites (StatusBadge, ConfirmationDialog, DataTable, SearchInput, FilterPanel, Pagination, Empty/Loading/ErrorState, PermissionGuard) and shell layouts (ApplicationLayout, Sidebar, Topbar, TenantSwitcher, Breadcrumbs, PageHeader) are exported by @workspace/ui"
    - "StatusBadge displays semantic colors paired with explicit status text labels (never color alone)"
    - "RTL component tests verify sorting, pagination, confirmation dialogs, permission gating, tenant switcher, and mobile drawer keyboard accessibility"
  artifacts:
    - "packages/ui/src/index.ts exports all components, layouts, hooks, and theme utilities"
    - "packages/ui/src/__tests__/components.test.tsx passes under Vitest + jsdom + RTL"
  key_links:
    - "PermissionGuard accepts generic permission strings so @workspace/ui stays decoupled from @workspace/shared"
    - "Sidebar supports collapsible desktop rail, mobile drawer with Escape handling, and permission-filtered nav groups"
---

# Plan 1.5: Shared UI Operational Composites, Shell Layouts & RTL Tests (`packages/ui`)

## Objective
Implement the reusable operational composites (`StatusBadge`, `ConfirmationDialog`, `DataTable`, `SearchInput`, `FilterPanel`, `Pagination`, `EmptyState`, `LoadingState`, `ErrorState`, `PermissionGuard`) and responsive SaaS shell (`ApplicationLayout`, `Sidebar`, `Topbar`, `TenantSwitcher`, `Breadcrumbs`, `PageHeader`) in `packages/ui`, export the full barrel API, and verify behavior and accessibility with Vitest + React Testing Library.

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `docs/03-design/DESIGN.md` (§3, §4, §6, §10, §10A, §12, §14)
- `docs/07-quality/TESTING_STRATEGY.md` (§9)

## Tasks

<task type="auto">
  <name>Build StatusBadge, ConfirmationDialog, DataTable, table controls, state components, and PermissionGuard</name>
  <files>
    packages/ui/src/components/status-badge.tsx
    packages/ui/src/components/confirmation-dialog.tsx
    packages/ui/src/components/data-table.tsx
    packages/ui/src/components/table-controls.tsx
    packages/ui/src/components/states.tsx
    packages/ui/src/components/permission-guard.tsx
  </files>
  <action>
    Implement the domain-agnostic operational composites specified in `DESIGN.md` §10, §12, §13.

    Steps:
    1. `status-badge.tsx`: `StatusBadge` mapping statuses (`DRAFT`, `PENDING`, `CONFIRMED`, `ASSIGNED`, `PROCESSING`, `PARTIALLY_RECEIVED`, `PARTIALLY_DELIVERED`, `IN_TRANSIT`, `RECEIVED`, `DELIVERED`, `COMPLETED`, `ACTIVE`, `CANCELLED`, `FAILED`, `RETURNED`, `INACTIVE`, `SUSPENDED`, `REVOKED`, `EXPIRED`) to semantic tone (`neutral`, `info`, `warning`, `success`, `danger`) + readable uppercase/title text label (`DESIGN.md` §10).
    2. `confirmation-dialog.tsx`: `ConfirmationDialog` (`open`, `onOpenChange`, `title`, `description`, `confirmLabel`, `cancelLabel`, `variant: 'danger' | 'default'`, `isLoading`, `onConfirm`) preventing duplicate confirms while loading (`DESIGN.md` §6.4).
    3. `data-table.tsx`: generic typed `DataTable<T>` supporting sortable column headers (`onSortChange(sortBy, order)`), loading skeleton rows, empty fallback, error fallback with retry, and responsive horizontal scroll container.
    4. `table-controls.tsx`: export `SearchInput` (debounced text search + clear button), `FilterPanel` (slot + reset filters action), and `Pagination` (`page`, `limit`, `total`, `totalPages`, `onPageChange`).
    5. `states.tsx`: export `EmptyState` (icon, title, description, optional CTA), `LoadingState` (accessible skeleton loader with `aria-busy`), and `ErrorState` (safe user-facing message + retry button).
    6. `permission-guard.tsx`: `PermissionGuard` (`userPermissions: string[]`, `required: string | string[]`, `mode?: 'all' | 'any'`, `fallback?: ReactNode`, `children`).

    AVOID: Embedding BusinessFlow/RoutePulse API calls or importing `@workspace/shared` inside `@workspace/ui` (`DESIGN.md` §12).
    USE: Pure presentation props and accessible ARIA semantics (`DESIGN.md` §14).
  </action>
  <verify>
    pnpm --filter @workspace/ui typecheck
  </verify>
  <done>All operational composite components compile cleanly under strict TS.</done>
</task>

<task type="auto">
  <name>Build ApplicationLayout, Sidebar, Topbar, TenantSwitcher, Breadcrumbs, PageHeader, and package exports</name>
  <files>
    packages/ui/src/layouts/application-layout.tsx
    packages/ui/src/layouts/sidebar.tsx
    packages/ui/src/layouts/topbar.tsx
    packages/ui/src/layouts/tenant-switcher.tsx
    packages/ui/src/layouts/page-header.tsx
    packages/ui/src/index.ts
  </files>
  <action>
    Implement the shared SaaS application shell (`DESIGN.md` §3, §10A.1, §12) and export everything from `packages/ui/src/index.ts`.

    Steps:
    1. `sidebar.tsx`: `Sidebar` supporting grouped sections (`Core`, `BusinessFlow`, `RoutePulse`), permission visibility checks, disabled/badge support for Phase 2/3 coming-soon links, collapsible desktop mode, and mobile drawer closed by Escape key or backdrop click.
    2. `tenant-switcher.tsx`: `TenantSwitcher` displaying active company name/slug, dropdown listing only authorized companies (`companies`), `onSelectCompany(companyId)` callback, and optional `onCreateCompany` action.
    3. `topbar.tsx`: `Topbar` with mobile nav menu button, breadcrumbs slot, Light/Dark theme toggle button, and user profile/logout dropdown menu.
    4. `page-header.tsx`: export both `Breadcrumbs` (accessible `<nav aria-label="Breadcrumb">`) and `PageHeader` (title, optional description, primary action slot).
    5. `application-layout.tsx`: `ApplicationLayout` composing `Sidebar`, `Topbar`, `Breadcrumbs`, and responsive `<main>` content area.
    6. Update `packages/ui/src/index.ts` exporting every token helper, `ThemeProvider`, `useTheme`, primitive, composite, and layout component cleanly.

    AVOID: Leaving any component in `DESIGN.md` §12 unexported from `packages/ui/src/index.ts`.
    USE: Consistent spacing scale (`4px..48px`) and semantic surface/border tokens (`DESIGN.md` §11.3).
  </action>
  <verify>
    pnpm --filter @workspace/ui typecheck
  </verify>
  <done>All shell layouts and full `@workspace/ui` barrel exports compile cleanly.</done>
</task>

<task type="auto">
  <name>Configure Vitest jsdom runner and write RTL component & accessibility tests</name>
  <files>
    packages/ui/vitest.config.ts
    packages/ui/src/__tests__/components.test.tsx
  </files>
  <action>
    Set up Vitest + React Testing Library for `@workspace/ui` and test component interactions and accessibility (`TESTING_STRATEGY.md` §9).

    Steps:
    1. Create `packages/ui/vitest.config.ts` (`environment: 'jsdom'`, `@vitejs/plugin-react`, `@testing-library/jest-dom` setup).
    2. Create `packages/ui/src/__tests__/components.test.tsx` verifying:
       - `FormField` associates `<label>` to `<input>` and exposes `aria-describedby` error text.
       - `StatusBadge` renders both semantic tone styling and text label (`DELIVERED`, `PENDING`, `CANCELLED`).
       - `ConfirmationDialog` invokes `onConfirm` on confirm click and closes without confirming on cancel/Escape.
       - `DataTable` triggers `onSortChange` when sortable column header is clicked, and `Pagination` fires `onPageChange`.
       - `PermissionGuard` hides children when permission is missing and renders children (or fallback) appropriately.
       - `TenantSwitcher` displays active company and fires `onSelectCompany(targetId)` on selection.
       - `EmptyState`, `LoadingState`, and `ErrorState` (retry callback) render cleanly.
       - `Sidebar` toggles mobile drawer and closes on Escape key press (`DESIGN.md` §14).
    3. Run `pnpm --filter @workspace/ui test`, `pnpm --filter @workspace/ui typecheck`, and `pnpm --filter @workspace/ui lint`.

    AVOID: Snapshot-only tests that don't test real interactions or keyboard/ARIA behavior (`TESTING_STRATEGY.md` §1, §9).
    USE: `@testing-library/user-event` and accessible role/label queries (`getByRole`, `getByLabelText`).
  </action>
  <verify>
    pnpm --filter @workspace/ui test
    pnpm --filter @workspace/ui typecheck
    pnpm --filter @workspace/ui lint
  </verify>
  <done>All `@workspace/ui` RTL component/accessibility tests, typecheck, and ESLint pass cleanly.</done>
</task>

## Must-Haves
- [ ] All shared composites (`StatusBadge`, `ConfirmationDialog`, `DataTable`, `SearchInput`, `FilterPanel`, `Pagination`, `States`, `PermissionGuard`) and shell layouts (`ApplicationLayout`, `Sidebar`, `Topbar`, `TenantSwitcher`, `Breadcrumbs`, `PageHeader`) are exported by `@workspace/ui`
- [ ] RTL component tests prove table sorting, pagination, dialog confirmation, permission gating, tenant switching, and keyboard accessibility

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
