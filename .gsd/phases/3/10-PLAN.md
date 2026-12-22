---
phase: 3
plan: 10
wave: 6
depends_on:
  - 3.8
files_modified:
  - apps/web/src/modules/routepulse/deliveries/create-delivery-dialog.tsx
  - apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx
  - apps/web/src/app/(app)/routepulse/deliveries/page.tsx
  - apps/web/src/app/(app)/routepulse/deliveries/[id]/page.tsx
autonomous: true

must_haves:
  truths:
    - "Deliveries list (/routepulse/deliveries) displays paginated deliveries with status filter and Create Delivery dialog using a stable Idempotency-Key per submission attempt"
    - "Create Delivery dialog pre-selects salesOrderId from URL query param and allows partial/full line-item allocation"
    - "Delivery detail (/routepulse/deliveries/[id]) provides lifecycle action dialogs (Assign Driver & Vehicle, Start, Complete with mandatory deliveredAt + receivedBy + optional file upload via MinIO presigned PUT, Fail with failureReason, Return to Warehouse, Cancel)"
    - "All action buttons are strictly gated by RoutePulse permissions and valid delivery status"
  artifacts:
    - "apps/web/src/modules/routepulse/deliveries/create-delivery-dialog.tsx"
    - "apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx"
    - "apps/web/src/app/(app)/routepulse/deliveries/page.tsx"
    - "apps/web/src/app/(app)/routepulse/deliveries/[id]/page.tsx"
---

# Plan 3.10: RoutePulse Deliveries List, Create & Detail Web Pages

<objective>
Build the RoutePulse Deliveries list page (`/routepulse/deliveries`), Create Delivery dialog (eligible Sales Order picker, line-item allocation, stable `Idempotency-Key`), and Delivery detail page (`/routepulse/deliveries/[id]`) with full lifecycle actions and POD attachment upload/viewing.

Purpose: Deliver the end-user RoutePulse operational workspace for creating, assigning, dispatching, completing (with POD), failing, and returning deliveries.
Output: Delivery dialogs and both App Router pages.
</objective>

<context>
Load for context:
- docs/03-design/DESIGN.md
- apps/web/src/lib/routepulse-api.ts
- apps/web/src/lib/businessflow-api.ts
- apps/web/src/app/(app)/businessflow/sales-orders/[id]/page.tsx
- apps/web/src/modules/businessflow/orders/receive-po-dialog.tsx
</context>

<tasks>

<task type="auto">
  <name>Create Delivery creation and lifecycle action dialog components</name>
  <files>apps/web/src/modules/routepulse/deliveries/create-delivery-dialog.tsx, apps/web/src/modules/routepulse/deliveries/delivery-action-dialogs.tsx</files>
  <action>
    1. `create-delivery-dialog.tsx`:
       - Fetches eligible sales orders (`CONFIRMED`, `PROCESSING`, `PARTIALLY_DELIVERED`). Supports `initialSalesOrderId` prop.
       - Loads selected SO details and lets user enter integer delivery quantity per line item (with remaining/ordered hint), delivery date, recipient name/phone, delivery address, and notes.
       - Generates and holds a stable `Idempotency-Key` (`crypto.randomUUID()`) for the dialog attempt so retries don't duplicate deliveries.
    2. `delivery-action-dialogs.tsx`:
       - `AssignDeliveryDialog`: selects active driver and active vehicle from API; calls `assignDelivery`.
       - `CompleteDeliveryDialog`: requires `deliveredAt` (defaults to current local ISO string) and `receivedBy`, optional `notes`, and optional signature/photo file picker that uploads via `presignDeliveryAttachment` → `uploadFileToPresignedUrl` → `attachDeliveryEvidence` (gracefully reports error if storage fails before completing).
       - `FailDeliveryDialog`: requires `failureReason` + optional notes.
       - `ReturnDeliveryDialog`: optional warehouse selector (defaults to SO warehouse) + optional notes.
  </action>
  <verify>pnpm --filter @workspace/web typecheck</verify>
  <done>All delivery dialogs compile cleanly with strict typing.</done>
</task>

<task type="auto">
  <name>Build /routepulse/deliveries list and /routepulse/deliveries/[id] detail pages</name>
  <files>apps/web/src/app/(app)/routepulse/deliveries/page.tsx, apps/web/src/app/(app)/routepulse/deliveries/[id]/page.tsx</files>
  <action>
    1. `/routepulse/deliveries/page.tsx`:
       - Reads optional `?salesOrderId=` query param to auto-open `CreateDeliveryDialog`.
       - Renders `DataTable` of deliveries (delivery number, linked SO link, recipient, delivery date, status badge, assigned driver/vehicle).
       - Search input, status filter dropdown, pagination, Create Delivery button (gated by `routepulse.delivery.create`).
    2. `/routepulse/deliveries/[id]/page.tsx`:
       - Displays status badge, summary metadata (linked SO link, delivery address snapshot, recipient, failure reason if failed, timestamps).
       - Context-aware lifecycle action bar (strictly gated by status & permissions):
         - `PENDING`: Assign (`routepulse.delivery.assign`), Cancel (`routepulse.delivery.cancel`)
         - `ASSIGNED`: Start Delivery (`routepulse.delivery.update_status`), Reassign (`routepulse.delivery.assign`), Cancel (`routepulse.delivery.cancel`)
         - `IN_TRANSIT`: Complete + POD (`routepulse.delivery.update_status`), Record Failure (`routepulse.delivery.update_status`)
         - `FAILED`: Reschedule / Reassign (`routepulse.delivery.assign`), Return to Warehouse (`routepulse.delivery.assign`)
       - Displays Delivery Items table, Assignment History table, Proof of Delivery card (showing `receivedBy`, `deliveredAt`, notes, and download links for uploaded attachments).
  </action>
  <verify>pnpm --filter @workspace/web typecheck; pnpm --filter @workspace/web lint</verify>
  <done>Both Delivery pages typecheck and lint cleanly.</done>
</task>

</tasks>

<verification>
- [ ] `pnpm --filter @workspace/web typecheck` passes
- [ ] `pnpm --filter @workspace/web lint` passes
</verification>

<success_criteria>
- Full RoutePulse Deliveries UI is live with lifecycle guards, stable `Idempotency-Key`, and POD attachment support.
</success_criteria>
