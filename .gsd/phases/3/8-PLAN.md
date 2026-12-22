---
phase: 3
plan: 8
wave: 5
depends_on:
  - 3.7
files_modified:
  - apps/web/src/lib/routepulse-api.ts
  - apps/web/src/modules/core/navigation.ts
  - apps/web/src/test/core-shell.test.tsx
  - apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx
autonomous: true

must_haves:
  truths:
    - "Typed routepulse-api.ts exposes all fleet, delivery, lifecycle, and POD attachment presign helpers"
    - "RoutePulse sidebar section is enabled (collapsible, no Phase 3 disabled badge) with RBAC gating"
    - "Sales Order detail page displays linked RoutePulse deliveries and a Create Delivery action for eligible orders"
  artifacts:
    - "apps/web/src/lib/routepulse-api.ts"
    - "apps/web/src/modules/core/navigation.ts"
    - "apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx"
---

# Plan 3.8: Web RoutePulse API Client, Navigation & Sales Order Integration

<objective>
Create the typed `routepulse-api.ts` frontend client, enable RoutePulse routes in `navigation.ts`, update `core-shell.test.tsx`, and wire linked deliveries + a "Create Delivery" shortcut on the BusinessFlow Sales Order detail page.

Purpose: Establish the shared frontend client and navigation shell before building the RoutePulse Fleet and Delivery pages in parallel.
Output: `routepulse-api.ts`, enabled RoutePulse nav items, updated shell tests, and Sales Order → Delivery UI link.
</objective>

<context>
Load for context:
- apps/web/src/lib/businessflow-api.ts
- apps/web/src/lib/api-client.ts
- apps/web/src/modules/core/navigation.ts
- apps/web/src/test/core-shell.test.tsx
- apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx
</context>

<tasks>

<task type="auto">
  <name>Create typed routepulse-api.ts client</name>
  <files>apps/web/src/lib/routepulse-api.ts</files>
  <action>
    Mirror `businessflow-api.ts` conventions using `apiClient` and `@workspace/shared` types:
    - Drivers: `listDrivers`, `getDriver`, `createDriver`, `updateDriver`, `deactivateDriver`
    - Vehicles: `listVehicles`, `getVehicle`, `createVehicle`, `updateVehicle`, `deactivateVehicle`
    - Deliveries: `listDeliveries`, `getDelivery`, `createDelivery(payload, idempotencyKey)`, `updateDelivery`, `assignDelivery`, `startDelivery`, `completeDelivery`, `failDelivery`, `returnDelivery`, `cancelDelivery`
    - Attachments: `presignDeliveryAttachment`, `attachDeliveryEvidence`, and a `uploadFileToPresignedUrl(uploadUrl, file)` helper using `fetch(..., { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })`.
  </action>
  <verify>pnpm --filter @workspace/web typecheck</verify>
  <done>`routepulse-api.ts` compiles with strict types and zero errors.</done>
</task>

<task type="auto">
  <name>Enable RoutePulse navigation and update Sales Order detail page</name>
  <files>apps/web/src/modules/core/navigation.ts, apps/web/src/test/core-shell.test.tsx, apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx</files>
  <action>
    1. In `navigation.ts`:
       - Change `routepulse` group to `collapsible: true, defaultOpen: true`.
       - Remove `disabled: true` and `badge: 'Phase 3'` from `Drivers & Vehicles` (`/routepulse/fleet`, `requiredPermissions: ['routepulse.driver.view', 'routepulse.vehicle.view']`) and `Deliveries` (`/routepulse/deliveries`, `requiredPermissions: 'routepulse.delivery.view'`).
       - Add breadcrumb titles for `/routepulse/fleet`, `/routepulse/deliveries`, and `/routepulse/deliveries/[id]`.
    2. Update `core-shell.test.tsx` to match the enabled RoutePulse navigation items.
    3. In `sales-orders/[id]/page.tsx`:
       - Fetch linked deliveries via `listDeliveries({ salesOrderId: order.id, limit: 50 })` (or `getSalesOrderDeliveries`).
       - Render a Linked Deliveries table showing `deliveryNumber`, `deliveryDate`, `status` badge, link to `/routepulse/deliveries/${d.id}`.
       - For orders in `CONFIRMED`, `PROCESSING`, or `PARTIALLY_DELIVERED` status (and when user has `routepulse.delivery.create`), show a "Create Delivery" button linking to `/routepulse/deliveries?salesOrderId=${order.id}`.
  </action>
  <verify>pnpm --filter @workspace/web typecheck; pnpm --filter @workspace/web test src/test/core-shell.test.tsx</verify>
  <done>Navigation, breadcrumbs, shell tests, and Sales Order detail page link to RoutePulse cleanly.</done>
</task>

</tasks>

<verification>
- [ ] `pnpm --filter @workspace/web typecheck` passes
- [ ] `core-shell.test.tsx` passes
</verification>

<success_criteria>
- Frontend API client and navigation shell are ready for Fleet and Deliveries pages.
</success_criteria>
