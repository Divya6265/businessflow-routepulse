---
phase: 2
plan: 14
wave: 8
depends_on: ["11", "12", "13"]
files_modified:
  - apps/web/src/test/businessflow-pages.test.tsx
  - tests/e2e/phase2/businessflow.spec.ts
  - docs/02-architecture/API.md
autonomous: true
gap_closure: false

must_haves:
  truths:
    - "RTL tests verify BusinessFlow pages and dialogs: default-variant replacement requirement on ProductDetailPage, stock adjustment/transfer validation, exact decimal order totals, stable Idempotency-Key reuse across retries, 409 INSUFFICIENT_STOCK handling, and RBAC UI gating"
    - "Playwright Phase 2 E2E verifies full end-to-end user workflow against live NestJS API, Next.js Web, PostgreSQL (app_runtime), and Mailpit across Company A and Company B"
    - "Full workspace CI verification gate (typecheck, lint, shared/ui/api/web tests, build, and Playwright E2E) passes with zero failures"
  artifacts:
    - "apps/web/src/test/businessflow-pages.test.tsx passes all BusinessFlow RTL tests"
    - "tests/e2e/phase2/businessflow.spec.ts passes against isolated E2E servers"
    - "docs/02-architecture/API.md reflects exact implemented BusinessFlow endpoints and status codes"
  key_links:
    - "Playwright tests isolate Company A and Company B in real browser contexts and verify both UI and API tenant isolation"
    - "All Phase 1 tests and Phase 1 E2E remain green alongside Phase 2 suites"
---

# Plan 2.14: BusinessFlow RTL Page Tests, Playwright Phase 2 E2E & Full Workspace Verification Gate

## Objective
Add comprehensive React Testing Library component/page tests for BusinessFlow (`apps/web/src/test/businessflow-pages.test.tsx`), implement and run the full Playwright Phase 2 multi-tenant end-to-end workflow (`tests/e2e/phase2/businessflow.spec.ts`), verify `docs/02-architecture/API.md` alignment, and pass the entire workspace CI verification gate (`typecheck`, `lint`, `shared`, `ui`, `api`, `web` tests, `build`, and `test:e2e`).

## Context
Load these files for context:
- `.gsd/SPEC.md`
- `.gsd/ROADMAP.md`
- `DECISIONS.md` (`DECISION-004`, `DECISION-008`)
- `docs/02-architecture/API.md` (§5)
- `docs/07-quality/TESTING_STRATEGY.md` (§9, §10, §13, §15)
- `tests/e2e/phase1/core-platform.spec.ts`
- `apps/web/src/test/core-shell.test.tsx`

## Tasks

<task type="auto">
  <name>Write RTL component and page tests for BusinessFlow workflows and Idempotency-Key retries</name>
  <files>
    apps/web/src/test/businessflow-pages.test.tsx
  </files>
  <action>
    Create `apps/web/src/test/businessflow-pages.test.tsx` verifying all critical Phase 2 UI behaviors (`TESTING_STRATEGY.md` §9).

    Steps:
    1. Mock `next/navigation` (`useParams`, `useRouter`, `usePathname`, `useSearchParams`) and stub `fetch` inside `AppProviders` (`AuthProvider` + `QueryClientProvider` + `ToastProvider`).
    2. Test `ProductDetailPage` (`/businessflow/products/[id]`):
       - Renders multi-variant product with `Default` badge.
       - Opening Delete on the active default variant blocks confirmation until a valid active `replacementDefaultVariantId` is selected, then submits `DELETE .../variants/:id` with `{ replacementDefaultVariantId }`.
       - Surfaces `409 DEFAULT_VARIANT_REQUIRED` cleanly when returned by API.
    3. Test `InventoryPage` & `TransfersPage`:
       - Stock balances table displays `On Hand`, `Reserved`, `Available`, and `Low Stock` / `Out of Stock` badges.
       - Stock Adjustment modal validates required reason and surfaces `409 INSUFFICIENT_STOCK`.
       - Transfer dialog prevents selecting identical source and destination warehouses.
    4. Test `PurchaseOrderDetailPage` & `SalesOrderDetailPage`:
       - Opening `ReceivePoDialog` defaults `warehouseId` to `defaultWarehouseId`, submits partial receipt with an `Idempotency-Key` header, and **on a simulated `500` transient failure followed by clicking Receive again without changing inputs, verifies the second `fetch` sends the EXACT SAME `Idempotency-Key` header**.
       - `SalesOrderDetailPage` confirms order with `Idempotency-Key` header (reusing identical key on retry after `409 INSUFFICIENT_STOCK` or transient error), shows immutable banner once `CONFIRMED`, and hides `Confirm Order` / `Cancel Order` buttons when user only holds `sales.order.view` + `sales.order.create`.
    5. Verify `SalesOrderFormDialog` live preview calculates exact decimal totals (`19.99 * 3 - 5.00 + 2.48 = 57.45`) without float drift.

    AVOID: Skipping `Idempotency-Key` equality verification across retries or skipping RBAC UI hiding assertions.
    USE: `vi.stubGlobal('fetch', ...)` capturing request headers and bodies across retry clicks.
  </action>
  <verify>
    pnpm --filter @workspace/web test
  </verify>
  <done>`apps/web/src/test/businessflow-pages.test.tsx` and all `apps/web` tests pass under Vitest + RTL.</done>
</task>

<task type="auto">
  <name>Implement Playwright Phase 2 BusinessFlow & Multi-Tenant Isolation E2E Suite</name>
  <files>
    tests/e2e/phase2/businessflow.spec.ts
  </files>
  <action>
    Create `tests/e2e/phase2/businessflow.spec.ts` reusing `tests/e2e/helpers/mailpit.ts` against the live isolated Playwright stack (`API:4100`, `WEB:3100`, PostgreSQL `app_runtime`, Mailpit) (`TESTING_STRATEGY.md` §10).

    Steps:
    1. Create fresh unique timestamped users (`Owner A` -> `Company A`, `Owner B` -> `Company B`), verify both via Mailpit, and onboard both companies.
    2. In **Company A** browser flow:
       - Navigate via expanded BusinessFlow sidebar to `/businessflow/categories` and create Category (`Apparel`).
       - Navigate to `/businessflow/products`: create simple Product (`Basic Cap`, `hasVariants: false`) and multi-variant Product (`Cotton Tee`, `hasVariants: true`, variants `M` default and `L`), open `/businessflow/products/[id]`, set `L` as default (verifying `Default` badge switches cleanly), and delete `M`.
       - Navigate to `/businessflow/inventory`: create two warehouses (`Main Warehouse` `WH-MAIN`, `East Hub` `WH-EAST`), record positive Stock Adjustment (`+20` units of `Cotton Tee - L` in `WH-MAIN`), verify balance (`On Hand 20`, `Available 20`).
       - Navigate to `/businessflow/transfers`: create Transfer of `5` units (`WH-MAIN` -> `WH-EAST`), verify `/businessflow/inventory` shows `WH-MAIN: 15`, `WH-EAST: 5`, and Movement Ledger lists `ADJUSTMENT`, `TRANSFER_OUT`, `TRANSFER_IN`.
       - Navigate to `/businessflow/suppliers` and create Supplier (`Textile Supply`).
       - Navigate to `/businessflow/purchase-orders`: create Draft PO (`10` units `@ 12.50` -> `125.00`), open detail page, Confirm PO, Receive `4` units into `WH-MAIN` (verify `PARTIALLY_RECEIVED` and `WH-MAIN` stock `19`), then Receive remaining `6` units (verify `RECEIVED` and `WH-MAIN` stock `25`).
       - Navigate to `/businessflow/customers` and create Customer (`Retail Buyer`).
       - Navigate to `/businessflow/sales-orders`: create Draft SO (`8` units from `WH-MAIN`), Confirm SO (verify `CONFIRMED`, `WH-MAIN` shows `On Hand 25`, `Reserved 8`, `Available 17`), then Cancel SO (verify `CANCELLED` and `WH-MAIN` reservation released to `Reserved 0`, `Available 25`), then create and Confirm a fresh SO (`8` units).
    3. **Multi-Tenant Isolation Verification:**
       - Sign in as `Owner B` (`Company B`) in a fresh browser context -> navigate across `/businessflow/categories`, `/businessflow/products`, `/businessflow/inventory`, `/businessflow/transfers`, `/businessflow/customers`, `/businessflow/suppliers`, `/businessflow/purchase-orders`, `/businessflow/sales-orders` -> assert zero Company A records appear and direct API calls to Company A resource IDs return `403`/`404`.

    AVOID: Bypassing UI workflows with direct SQL seeding for Company A actions or skipping Company B cross-tenant verification.
    USE: Real browser navigation, form interaction, Mailpit verification, and isolated Playwright servers (`pnpm test:e2e`).
  </action>
  <verify>
    pnpm test:e2e
  </verify>
  <done>Both Phase 1 and Phase 2 Playwright E2E suites pass cleanly.</done>
</task>

<task type="auto">
  <name>Synchronize API documentation and run complete workspace Phase 2 CI verification gate</name>
  <files>
    docs/02-architecture/API.md
  </files>
  <action>
    Review and sync `docs/02-architecture/API.md` and execute every workspace CI verification check (`TESTING_STRATEGY.md` §13, §15, `AGENTS.md` §13).

    Steps:
    1. Verify every BusinessFlow endpoint path, HTTP status code (`200`/`201`/`409`/`422`), permission key, and `Idempotency-Key` behavior in `docs/02-architecture/API.md` matches the final NestJS implementation cleanly.
    2. Execute all verification gates sequentially (strictly one command per invocation — NO `&&` or `||`):
       - `pnpm -r typecheck`
       - `pnpm -r lint`
       - `pnpm --filter @workspace/shared test`
       - `pnpm --filter @workspace/ui test`
       - `pnpm --filter @workspace/api test`
       - `pnpm --filter @workspace/web test`
       - `pnpm -r build`
       - `pnpm test:e2e`
    3. Verify `git status` is clean of untracked `.env` or stray build artifacts.

    AVOID: Chaining verification commands with `&&` or `||` (`PROJECT_RULES.md` §Shell Discipline) or claiming any check passed without executing it after the final edit.
    USE: Sequential single-command verification runs capturing real passing exit codes and counts.
  </action>
  <verify>
    pnpm -r typecheck
    pnpm -r lint
    pnpm --filter @workspace/shared test
    pnpm --filter @workspace/ui test
    pnpm --filter @workspace/api test
    pnpm --filter @workspace/web test
    pnpm -r build
    pnpm test:e2e
  </verify>
  <done>`API.md` is synchronized and every workspace typecheck, lint, unit, RLS integration, Supertest security, concurrency, RTL, build, and Playwright E2E gate passes with zero failures.</done>
</task>

## Must-Haves
- [ ] `apps/web/src/test/businessflow-pages.test.tsx` verifies variant replacement, inventory/transfers, exact decimal totals, `Idempotency-Key` retry stability, and RBAC gating
- [ ] `tests/e2e/phase2/businessflow.spec.ts` verifies the complete Phase 2 BusinessFlow and Company A / Company B isolation flow in Playwright
- [ ] Full CI verification gate (`typecheck`, `lint`, `shared/ui/api/web` tests, `build`, `test:e2e`) passes cleanly

## Success Criteria
- [ ] All tasks verified passing
- [ ] Must-haves confirmed
- [ ] No regressions in tests
