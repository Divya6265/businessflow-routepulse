---
phase: 3
plan: 9
wave: 6
depends_on:
  - 3.8
files_modified:
  - apps/web/src/modules/routepulse/fleet/driver-dialog.tsx
  - apps/web/src/modules/routepulse/fleet/vehicle-dialog.tsx
  - apps/web/src/app/(app)/routepulse/fleet/page.tsx
autonomous: true

must_haves:
  truths:
    - "Fleet page (/routepulse/fleet) renders permission-guarded Drivers and Vehicles tabs with search, status filtering, pagination, and CRUD dialogs"
    - "Only users with routepulse.driver.manage / routepulse.vehicle.manage see create/edit/deactivate actions"
    - "Deactivating a driver or vehicle requires confirmation via shared ConfirmDialog"
  artifacts:
    - "apps/web/src/modules/routepulse/fleet/driver-dialog.tsx"
    - "apps/web/src/modules/routepulse/fleet/vehicle-dialog.tsx"
    - "apps/web/src/app/(app)/routepulse/fleet/page.tsx"
---

# Plan 3.9: RoutePulse Fleet Web Page (Drivers & Vehicles)

<objective>
Build the `/routepulse/fleet` page with tabbed Drivers and Vehicles management, search/status filtering, create/edit dialogs, and confirmable soft-deactivation using shared `@workspace/ui` components.

Purpose: Enable Delivery Managers and Admins to manage drivers and vehicles required for delivery assignments.
Output: `driver-dialog.tsx`, `vehicle-dialog.tsx`, and `/routepulse/fleet/page.tsx`.
</objective>

<context>
Load for context:
- docs/03-design/DESIGN.md
- apps/web/src/lib/routepulse-api.ts
- apps/web/src/app/(app)/businessflow/inventory/page.tsx
- apps/web/src/modules/businessflow/inventory/warehouse-dialog.tsx
</context>

<tasks>

<task type="auto">
  <name>Create Driver and Vehicle CRUD dialog components</name>
  <files>apps/web/src/modules/routepulse/fleet/driver-dialog.tsx, apps/web/src/modules/routepulse/fleet/vehicle-dialog.tsx</files>
  <action>
    1. `driver-dialog.tsx`: modal form using `@workspace/ui` `Dialog`, `Input`, `Select`, `Button` for creating/editing a driver (`name`, `email`, `phone`, `licenseNumber`, `availabilityStatus`, and `status` when editing). Handles API validation/409 errors inline.
    2. `vehicle-dialog.tsx`: modal form for creating/editing a vehicle (`registrationNumber`, `vehicleType`, `capacity`, and `status` when editing). Handles duplicate registration `409` errors inline.
    AVOID: Duplicating validation logic in UI outside simple required hints; always surface backend error messages from `ApiClientError`.
  </action>
  <verify>pnpm --filter @workspace/web typecheck</verify>
  <done>Both fleet dialogs compile cleanly with strict typing.</done>
</task>

<task type="auto">
  <name>Build /routepulse/fleet tabbed page</name>
  <files>apps/web/src/app/(app)/routepulse/fleet/page.tsx</files>
  <action>
    Mirror the permission-guarded tab pattern from `businessflow/inventory/page.tsx` (so a user with only `routepulse.vehicle.view` defaults to Vehicles tab and never triggers a 403 query on Drivers):
    - Drivers tab: `DataTable` with name, license, phone/email, availability badge, status badge, edit/deactivate actions (gated by `routepulse.driver.manage`).
    - Vehicles tab: `DataTable` with registration number, type, capacity, status badge, edit/deactivate actions (gated by `routepulse.vehicle.manage`).
    - Includes search bar, status filter, pagination, loading/empty/error states, and `ConfirmDialog` for soft-deactivation.
  </action>
  <verify>pnpm --filter @workspace/web typecheck; pnpm --filter @workspace/web lint</verify>
  <done>Fleet page typechecks and lints cleanly.</done>
</task>

</tasks>

<verification>
- [ ] `pnpm --filter @workspace/web typecheck` passes
- [ ] `pnpm --filter @workspace/web lint` passes
</verification>

<success_criteria>
- `/routepulse/fleet` provides full Drivers & Vehicles management with RBAC guards and shared design tokens.
</success_criteria>
