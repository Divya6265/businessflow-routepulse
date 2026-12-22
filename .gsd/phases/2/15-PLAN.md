---
phase: 2
plan: 15
wave: 9
gap_closure: true
depends_on: ["14"]
files_modified:
  - apps/web/src/app/(app)/businessflow/inventory/page.tsx
  - apps/web/src/app/(app)/businessflow/categories/page.tsx
  - apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx
  - apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx
  - apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx
  - apps/web/src/test/businessflow-pages.test.tsx
  - tests/e2e/phase2/businessflow.spec.ts
  - docs/02-architecture/API.md
autonomous: true

must_haves:
  truths:
    - "Users with both inventory.stock.view and inventory.warehouse.view can click the Warehouses tab on /businessflow/inventory first and remain on that tab"
    - "All 13 @workspace/api Vitest suites (including businessflow-rls.spec.ts, businessflow-isolation.spec.ts, and businessflow-concurrency.spec.ts) pass against live PostgreSQL (app_runtime)"
    - "Playwright Phase 2 E2E (including clicking the Warehouses tab) and Phase 1 E2E pass cleanly"
  artifacts:
    - "apps/web/src/app/(app)/businessflow/inventory/page.tsx sets userPickedTabRef.current = true on Warehouses tab click"
    - "apps/web/src/test/businessflow-pages.test.tsx verifies clicking the Warehouses tab directly"
  key_links:
    - "InventoryPage tab initialization runs once permissions resolve without overriding explicit user tab selection"
---

# Plan 2.15: Fix Inventory Warehouses Tab Bug, Polish Minor Warnings & Complete Unsandboxed Test Gate (Gap Closure)

## Objective
Resolve the functional tab-snap bug discovered during Phase 2 verification in `/businessflow/inventory`, add an RTL regression test covering direct Warehouses tab navigation, clean up minor warnings flagged in `VERIFICATION.md`, and run the live PostgreSQL `@workspace/api` test suite and Playwright E2E gate outside the sandbox so Phase 2 can be re-verified to `passed`.

## Context
Load these files for context:
- `.gsd/phases/2/VERIFICATION.md`
- `apps/web/src/app/(app)/businessflow/inventory/page.tsx`
- `apps/web/src/app/(app)/businessflow/categories/page.tsx`
- `apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx`
- `apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx`
- `apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx`
- `apps/web/src/test/businessflow-pages.test.tsx`
- `tests/e2e/phase2/businessflow.spec.ts`

## Tasks

<task type="auto">
  <name>Fix Warehouses tab click guard in InventoryPage and clean up minor Phase 2 UI warnings</name>
  <files>
    apps/web/src/app/(app)/businessflow/inventory/page.tsx
    apps/web/src/app/(app)/businessflow/categories/page.tsx
    apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx
    apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx
    apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx
    docs/02-architecture/API.md
  </files>
  <action>
    Fix the tab-snap defect and address minor warnings documented in `VERIFICATION.md`.

    Steps:
    1. In `apps/web/src/app/(app)/businessflow/inventory/page.tsx`, update the `Warehouses` tab `onClick` handler (line ~326) to set `userPickedTabRef.current = true;` before calling `setActiveTab('warehouses')` (matching `balances` and `movements` handlers).
    2. In `apps/web/src/app/(app)/businessflow/categories/page.tsx`, update the delete confirmation description to accurately reflect that only unreferenced categories can be deleted (`409` if referenced by child categories or products).
    3. In `apps/web/src/modules/businessflow/catalog/product-form-dialog.tsx`, clear `variants` (`form.setValue('variants', [])`) and variant errors when unchecking `hasVariants`.
    4. In `apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx`, guard the reset `useEffect` with a `wasOpenRef` (matching the other BusinessFlow dialogs) so background refetches of `order.items` cannot reset entered quantities or rotate `idempotencyKey` while the dialog stays open.
    5. In `apps/web/src/modules/businessflow/catalog/variant-dialogs.tsx` (`DeleteVariantDialog`), pass a controlled string sentinel or stable controlled value to `SelectInput` so React does not warn `Select is changing from uncontrolled to controlled`.
    6. In `docs/02-architecture/API.md` §8.2, update `Idempotency-Key` header format description from `(UUID)` to `(1-128 ASCII chars matching [A-Za-z0-9._-]+; UUID recommended)`.

    AVOID: Modifying `apps/web/tsconfig.json` unless intentionally committing the E2E config change separately.
    USE: Minimal, focused edits preserving existing `@workspace/ui` and `@workspace/shared` conventions.
  </action>
  <verify>
    pnpm -r typecheck
  </verify>
  <done>All edited files pass strict TypeScript checks with zero regressions.</done>
</task>

<task type="auto">
  <name>Add Warehouses tab RTL regression test and verify Warehouses tab in Playwright E2E</name>
  <files>
    apps/web/src/test/businessflow-pages.test.tsx
    tests/e2e/phase2/businessflow.spec.ts
  </files>
  <action>
    Add direct test coverage for switching straight to the Warehouses tab on `/businessflow/inventory`.

    Steps:
    1. In `apps/web/src/test/businessflow-pages.test.tsx`, extend the `InventoryPage` test (or add a dedicated test) where a user holds both `inventory.stock.view` and `inventory.warehouse.view`, clicks the `Warehouses` tab first after load, and asserts `aria-selected="true"` remains on the `Warehouses` tab and warehouse table rows (`Main WH`) stay rendered.
    2. In `tests/e2e/phase2/businessflow.spec.ts`, click the `Warehouses` tab after creating warehouses and assert both `Main Warehouse` and `East Hub` are visible.

    AVOID: Clicking `Stock Balances` or `Stock Movements` before clicking `Warehouses` in the regression test (that would mask the original bug).
    USE: Clicking `getByRole('tab', { name: 'Warehouses' })` as the very first tab interaction.
  </action>
  <verify>
    pnpm --filter @workspace/web test
  </verify>
  <done>All web RTL tests pass (with no controlled/uncontrolled Select warning from DeleteVariantDialog).</done>
</task>

<task type="auto">
  <name>Execute full live PostgreSQL API suite, build, lint, and Playwright E2E verification gate</name>
  <files>
    .gsd/STATE.md
    .gsd/ROADMAP.md
  </files>
  <action>
    Run the complete verification gate outside any loopback-restricted sandbox with Docker Compose PostgreSQL and Mailpit running:
    1. `pnpm -r typecheck`
    2. `pnpm -r lint`
    3. `pnpm -r build`
    4. `pnpm --filter @workspace/api test` (confirm all 13 spec files pass, including `businessflow-rls.spec.ts`, `businessflow-isolation.spec.ts`, and `businessflow-concurrency.spec.ts`)
    5. `pnpm exec playwright test tests/e2e/phase2/businessflow.spec.ts`
    6. `pnpm exec playwright test tests/e2e/phase1/core-platform.spec.ts`
    7. Record actual outputs in `15-SUMMARY.md` and trigger `/verify 2` re-verification.

    AVOID: Marking Phase 2 verified without real passing output from all 13 `@workspace/api` spec files and Playwright Phase 2 E2E.
    USE: One command per PowerShell invocation and capture exact pass counts.
  </action>
  <verify>
    pnpm --filter @workspace/api test
  </verify>
  <done>All 13 `@workspace/api` spec files, `@workspace/web` tests, `typecheck`, `lint`, `build`, and both Playwright E2E specs pass with exit code `0`.</done>
</task>

## Must-Haves
After all tasks complete, verify:
- [ ] Clicking `Warehouses` tab first on `/businessflow/inventory` stays on the `Warehouses` tab for dual-permission users
- [ ] All 13 `@workspace/api` spec files pass against live PostgreSQL (`app_runtime`)
- [ ] Phase 2 and Phase 1 Playwright E2E suites pass

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
