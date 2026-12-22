---
phase: 3
plan: 3
wave: 1
depends_on: []
files_modified:
  - apps/api/package.json
  - pnpm-lock.yaml
  - apps/api/src/common/config/env.config.ts
  - apps/api/src/infrastructure/storage/storage.module.ts
  - apps/api/src/infrastructure/storage/storage.service.ts
  - apps/api/src/infrastructure/outbox/outbox.worker.ts
  - apps/api/src/modules/files/files.module.ts
  - apps/api/src/modules/files/files.service.ts
autonomous: true

must_haves:
  truths:
    - "StorageService uses @aws-sdk/client-s3 and @aws-sdk/s3-request-presigner configured for MinIO/S3 via env vars"
    - "FilesService enforces tenant-scoped object keys (companies/{companyId}/deliveries/{deliveryId}/proof/{fileId}) and validates MIME/size"
    - "OutboxWorker dispatches routepulse.delivery.* events to a dedicated pg-boss queue (routepulse.events) using a decoupled handler registry"
  artifacts:
    - "apps/api/src/infrastructure/storage/storage.service.ts"
    - "apps/api/src/modules/files/files.service.ts"
    - "apps/api/src/infrastructure/outbox/outbox.worker.ts"
---

# Plan 3.3: S3/MinIO Storage Adapter, FilesModule & Decoupled Outbox Event Dispatcher

<objective>
Add the S3/MinIO object storage adapter (`@aws-sdk/client-s3`), tenant-aware `FilesService`, and extend `OutboxWorker` with a `routepulse.events` `pg-boss` queue and handler registry so domain events dispatch reliably without circular module dependencies.

Purpose: Provide the infrastructure needed for POD attachment uploads/downloads and transactional outbox synchronization between RoutePulse and BusinessFlow.
Output: `StorageModule`, `FilesModule`, updated `env.config.ts`, and upgraded `OutboxWorker`.
</objective>

<context>
Load for context:
- docs/06-integrations/INTEGRATION_FLOWS.md
- apps/api/package.json
- apps/api/src/common/config/env.config.ts
- apps/api/src/infrastructure/outbox/outbox.worker.ts
- apps/api/src/infrastructure/jobs/jobs.service.ts
</context>

<tasks>

<task type="auto">
  <name>Install AWS S3 SDK and add S3/MinIO env config</name>
  <files>apps/api/package.json, pnpm-lock.yaml, apps/api/src/common/config/env.config.ts</files>
  <action>
    1. Run `pnpm --filter @workspace/api add @aws-sdk/client-s3 @aws-sdk/s3-request-presigner` (outside sandbox on Windows per workspace rules).
    2. Extend `EnvSchema` in `apps/api/src/common/config/env.config.ts` with:
       - `S3_ENDPOINT: z.string().url().default('http://localhost:9000')`
       - `S3_BUCKET: z.string().min(1).default('businessflow-dev')`
       - `S3_ACCESS_KEY: z.string().min(1).default('minioadmin')`
       - `S3_SECRET_KEY: z.string().min(1).default('minioadmin')`
       - `S3_REGION: z.string().min(1).default('us-east-1')`
       - `S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('true').transform((v) => v !== 'false')`
    AVOID: Requiring new env vars without safe local defaults, because existing test suites may not define S3 vars in CI or `.env.test`.
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>`@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` are installed and `env.config.ts` parses S3 settings cleanly.</done>
</task>

<task type="auto">
  <name>Create StorageModule and tenant-scoped FilesModule</name>
  <files>apps/api/src/infrastructure/storage/storage.module.ts, apps/api/src/infrastructure/storage/storage.service.ts, apps/api/src/modules/files/files.module.ts, apps/api/src/modules/files/files.service.ts</files>
  <action>
    1. Create `@Global()` `StorageModule` exporting `StorageService`:
       - Initializes `S3Client` using `getEnv()` S3 settings (`endpoint`, `region`, `forcePathStyle`, `credentials`).
       - Methods: `createPresignedUploadUrl(key, mimeType, expiresInSeconds = 900)`, `createPresignedDownloadUrl(key, expiresInSeconds = 900)`, `putObject(key, body, mimeType)`, `headObject(key)`, `deleteObject(key)`.
    2. Create `FilesModule` exporting `FilesService`:
       - `createPresignedDeliveryProofUpload(tx, input: { companyId, userId, deliveryId, fileName, mimeType, fileSize })`: validates `mimeType` against `ALLOWED_POD_MIME_TYPES` and `fileSize <= MAX_POD_FILE_BYTES`, sanitizes display filename (never used as object key), generates UUID `fileId`, builds key `companies/${companyId}/deliveries/${deliveryId}/proof/${fileId}`, inserts into `files` table, and returns `{ file, uploadUrl, expiresInSeconds }`.
       - `getAuthorizedFile(tx, companyId, fileId)`: queries `files` scoped by `company_id` and `deleted_at IS NULL`, throws `404 RESOURCE_NOT_FOUND` if missing.
       - `attachDownloadUrls(files)`: generates short-lived presigned GET URLs (`900s`) for authorized file rows.
    AVOID: Using client-supplied filenames in S3 object keys or making the MinIO bucket public.
  </action>
  <verify>pnpm --filter @workspace/api typecheck</verify>
  <done>StorageService and FilesService compile and enforce tenant-scoped object keys.</done>
</task>

<task type="auto">
  <name>Extend OutboxWorker with routepulse.events queue and handler registry</name>
  <files>apps/api/src/infrastructure/outbox/outbox.worker.ts</files>
  <action>
    1. Add `export const DOMAIN_OUTBOX_QUEUE = 'routepulse.events';` and `DomainEventJobPayload` (`outboxEventId`, `eventType`, `companyId`, `aggregateType`, `aggregateId`, `payload`, `occurredAt`).
    2. Add a handler registry on `OutboxWorker`:
       `registerDomainEventHandler(consumerName: string, eventTypes: string[], handler: (payload: DomainEventJobPayload) => Promise<void>): void`
    3. In `onModuleInit()`, register `DOMAIN_OUTBOX_QUEUE` with `pg-boss` and subscribe a worker calling `handleDomainEventJob(job)`.
    4. In `dispatchPendingEvents()`, route `routepulse.delivery.*` events to `DOMAIN_OUTBOX_QUEUE` (with `singletonKey: event.id`, `retryLimit: 5`, `retryBackoff: true`).
    5. Note: If a domain event job runs and throws, `pg-boss` retries it automatically. Keep `isEmailEvent()` routing intact so Phase 1/2 email flows remain unaffected.
    AVOID: Importing `BusinessFlowModule` or `RoutePulseModule` directly into `OutboxWorker` (would create circular NestJS module dependencies).
  </action>
  <verify>pnpm --filter @workspace/api test src/test/integration/outbox-mail.spec.ts</verify>
  <done>OutboxWorker supports both email and domain event queues, and existing `outbox-mail.spec.ts` still passes.</done>
</task>

</tasks>

<verification>
- [ ] `pnpm --filter @workspace/api typecheck` passes
- [ ] `outbox-mail.spec.ts` passes
</verification>

<success_criteria>
- S3/MinIO storage adapter, `FilesService`, and decoupled `OutboxWorker` domain event dispatcher are ready for Wave 2.
</success_criteria>
