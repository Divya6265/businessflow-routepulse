---
phase: 3
plan: 1
wave: 1
depends_on: []
files_modified:
  - packages/shared/src/common/enums.ts
  - packages/shared/src/routepulse/fleet.schema.ts
  - packages/shared/src/routepulse/deliveries.schema.ts
  - packages/shared/src/index.ts
  - packages/shared/src/__tests__/routepulse-contracts.test.ts
autonomous: true

must_haves:
  truths:
    - "RoutePulse enums (DriverStatus, DriverAvailabilityStatus, VehicleStatus, DeliveryStatus, DeliveryAssignmentStatus, DeliveryAttachmentType) are exported from @workspace/shared"
    - "Fleet and Delivery Zod schemas validate UUIDs, positive integer quantities, required POD fields (deliveredAt, receivedBy), and required failureReason"
    - "File presign/upload contracts restrict mime types to image/png, image/jpeg, image/webp, application/pdf and file size <= 10 MB"
  artifacts:
    - "packages/shared/src/routepulse/fleet.schema.ts"
    - "packages/shared/src/routepulse/deliveries.schema.ts"
    - "packages/shared/src/__tests__/routepulse-contracts.test.ts"
---

# Plan 3.1: RoutePulse Enums, Zod Contracts & Unit Tests

<objective>
Define all shared RoutePulse status enums, fleet/delivery/POD/file Zod request & response schemas, and unit tests in `packages/shared`.

Purpose: Establish a single source of truth for API validation (`nestjs-zod`), TypeScript types, and frontend forms across backend and web before database/API/UI implementation.
Output: RoutePulse enums, `fleet.schema.ts`, `deliveries.schema.ts`, barrel exports, and passing Vitest unit tests.
</objective>

<context>
Load for context:
- docs/01-product/BUSINESS_RULES.md
- docs/02-architecture/API.md
- packages/shared/src/common/enums.ts
- packages/shared/src/businessflow/orders.schema.ts
- packages/shared/src/index.ts
</context>

<tasks>

<task type="auto">
  <name>Add RoutePulse enums and fleet Zod schemas</name>
  <files>packages/shared/src/common/enums.ts, packages/shared/src/routepulse/fleet.schema.ts</files>
  <action>
    1. Append to `packages/shared/src/common/enums.ts`:
       - `DriverStatusSchema = z.enum(['ACTIVE', 'INACTIVE'])`
       - `DriverAvailabilityStatusSchema = z.enum(['AVAILABLE', 'UNAVAILABLE', 'ON_DELIVERY'])`
       - `VehicleStatusSchema = z.enum(['ACTIVE', 'INACTIVE', 'MAINTENANCE'])`
       - `DeliveryStatusSchema = z.enum(['PENDING', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED'])`
       - `DeliveryAssignmentStatusSchema = z.enum(['ASSIGNED', 'IN_TRANSIT', 'COMPLETED', 'CANCELLED'])`
       - `DeliveryAttachmentTypeSchema = z.enum(['SIGNATURE', 'PHOTO', 'DOCUMENT'])`
       Export matching TypeScript types for each enum.
    2. Create `packages/shared/src/routepulse/fleet.schema.ts`:
       - `CreateDriverSchema`: `name` (1–120), optional `userId` (uuid nullable), `email` (email nullable), `phone` (max 40 nullable), `licenseNumber` (max 60 nullable), `availabilityStatus` (default `'AVAILABLE'`).
       - `UpdateDriverSchema`: partial of create plus `status` (`DriverStatusSchema`).
       - `DriverQuerySchema`: pagination (`PaginationQuerySchema`), optional `search`, `status`, `availabilityStatus`, `sortBy` (`name | created_at | updated_at`), `order`.
       - `DriverSummarySchema`: id, companyId, userId, name, email, phone, licenseNumber, status, availabilityStatus, createdAt, updatedAt.
       - `CreateVehicleSchema`: `registrationNumber` (1–40), `vehicleType` (1–60), optional `capacity` (max 60 nullable).
       - `UpdateVehicleSchema`: partial of create plus `status` (`VehicleStatusSchema`).
       - `VehicleQuerySchema`: pagination, optional `search`, `status`, `sortBy` (`registration_number | vehicle_type | created_at | updated_at`), `order`.
       - `VehicleSummarySchema`: id, companyId, registrationNumber, vehicleType, capacity, status, createdAt, updatedAt.
    AVOID: Putting `companyId` in any create/update request schema; tenant context is always resolved server-side.
  </action>
  <verify>pnpm --filter @workspace/shared typecheck</verify>
  <done>All RoutePulse enums and fleet schemas compile with zero TypeScript errors.</done>
</task>

<task type="auto">
  <name>Add delivery, POD, and file presign Zod schemas and export them</name>
  <files>packages/shared/src/routepulse/deliveries.schema.ts, packages/shared/src/index.ts</files>
  <action>
    1. Create `packages/shared/src/routepulse/deliveries.schema.ts`:
       - `ALLOWED_POD_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'] as const`
       - `MAX_POD_FILE_BYTES = 10 * 1024 * 1024` (10 MB)
       - `CreateDeliveryItemInputSchema`: `salesOrderItemId` (uuid), `quantity` (positive int).
       - `CreateDeliverySchema`: `salesOrderId` (uuid), optional `deliveryDate` (ISO date `YYYY-MM-DD`, defaults server-side to today), optional `deliveryAddressSnapshot` (max 500), optional `recipientName` (max 120), optional `recipientPhone` (max 40), optional `notes` (max 1000), `items` (non-empty array of `CreateDeliveryItemInputSchema`, reject duplicate `salesOrderItemId` via `.refine`).
       - `UpdateDeliverySchema`: optional `deliveryDate`, `deliveryAddressSnapshot`, `recipientName`, `recipientPhone`, `notes`.
       - `AssignDeliverySchema`: `driverId` (uuid), `vehicleId` (uuid).
       - `CompleteDeliverySchema`: `deliveredAt` (ISO datetime string), `receivedBy` (trimmed string 1–120), optional `recipientSignatureFileId` (uuid nullable), optional `notes` (max 1000 nullable).
       - `FailDeliverySchema`: `failureReason` (trimmed string 3–500), optional `notes` (max 1000 nullable).
       - `ReturnDeliverySchema`: optional `warehouseId` (uuid), optional `notes` (max 1000 nullable).
       - `PresignDeliveryAttachmentSchema`: `fileName` (1–255), `mimeType` (`z.enum(ALLOWED_POD_MIME_TYPES)`), `fileSize` (int min 1 max `MAX_POD_FILE_BYTES`), `attachmentType` (`DeliveryAttachmentTypeSchema`).
       - `AttachDeliveryEvidenceSchema`: `fileId` (uuid), `attachmentType` (`DeliveryAttachmentTypeSchema`).
       - `DeliveryQuerySchema`: pagination, optional `search`, `status`, `salesOrderId`, `driverId`, `vehicleId`, `sortBy` (`delivery_number | delivery_date | status | created_at`), `order`.
       - Response summary/detail schemas: `DeliveryItemSummarySchema`, `DeliveryAssignmentSummarySchema`, `ProofOfDeliverySummarySchema`, `DeliveryAttachmentSummarySchema`, `DeliverySummarySchema`, `DeliveryDetailSchema`, `PresignedUploadResponseSchema`, `EligibleSalesOrderItemSummarySchema`.
    2. Re-export `./routepulse/fleet.schema` and `./routepulse/deliveries.schema` from `packages/shared/src/index.ts`.
    AVOID: Allowing empty `items` array, duplicate `salesOrderItemId` lines, or fractional quantities in MVP.
  </action>
  <verify>pnpm --filter @workspace/shared typecheck</verify>
  <done>All delivery/POD/file schemas are exported from `@workspace/shared` and typecheck cleanly.</done>
</task>

<task type="auto">
  <name>Write unit tests for RoutePulse contracts</name>
  <files>packages/shared/src/__tests__/routepulse-contracts.test.ts</files>
  <action>
    Add Vitest unit tests covering:
    - Valid and invalid driver/vehicle create/update payloads (rejects `companyId` stripping or invalid emails/empty registrationNumber)
    - `CreateDeliverySchema` rejects empty items, zero/negative quantities, and duplicate `salesOrderItemId`
    - `CompleteDeliverySchema` requires non-empty `receivedBy` and valid ISO `deliveredAt`
    - `FailDeliverySchema` requires `failureReason` of at least 3 chars
    - `PresignDeliveryAttachmentSchema` accepts PNG/JPEG/WEBP/PDF <= 10 MB and rejects disallowed MIME types (e.g. `text/html`, `application/javascript`) or oversized files (> 10 MB).
  </action>
  <verify>pnpm --filter @workspace/shared test; pnpm --filter @workspace/shared build</verify>
  <done>All `@workspace/shared` tests pass and package builds cleanly.</done>
</task>

</tasks>

<verification>
- [ ] `pnpm --filter @workspace/shared typecheck` passes
- [ ] `pnpm --filter @workspace/shared test` passes
- [ ] `pnpm --filter @workspace/shared build` passes
</verification>

<success_criteria>
- All RoutePulse enums and Zod schemas are exported from `@workspace/shared` and validated by unit tests.
</success_criteria>
