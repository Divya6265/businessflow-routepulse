---
phase: 3
plan: 3
completed_at: 2026-12-22T22:21:00+05:30
duration_minutes: 5
---

# Summary: S3/MinIO Storage Adapter, FilesModule & Decoupled Outbox Event Dispatcher

## Results
- 3/3 tasks completed
- All verifications passed (`typecheck`, `outbox-mail.spec.ts`, and targeted `eslint`)
- Git commits skipped because the sandbox blocked `.git/index.lock` with `Permission denied`

## Tasks Completed
| Task | Description | Commit | Status |
|------|-------------|--------|--------|
| 1 | Install AWS S3 SDK and add S3/MinIO env config | pending (sandbox `.git/index.lock` denied) | ✅ |
| 2 | Create StorageModule and tenant-scoped FilesModule | pending (sandbox `.git/index.lock` denied) | ✅ |
| 3 | Extend OutboxWorker with `routepulse.events` queue and handler registry | pending (sandbox `.git/index.lock` denied) | ✅ |

## Suggested Commits
Parallel Plans 3.1 and 3.2 share the working tree, so stage only the files listed per task:

1. `feat(phase-3): install AWS S3 SDK and add S3/MinIO env config`
   - `apps/api/package.json`
   - `pnpm-lock.yaml`
   - `apps/api/src/common/config/env.config.ts`
2. `feat(phase-3): create StorageModule and tenant-scoped FilesModule`
   - `apps/api/src/infrastructure/storage/storage.module.ts`
   - `apps/api/src/infrastructure/storage/storage.service.ts`
   - `apps/api/src/modules/files/files.module.ts`
   - `apps/api/src/modules/files/files.service.ts`
3. `feat(phase-3): extend OutboxWorker with routepulse.events queue and handler registry`
   - `apps/api/src/infrastructure/outbox/outbox.worker.ts`

## Deviations Applied
- [Rule 2 - Missing Critical] Added UUID format validation (`assertUuid`) in `FilesService.createPresignedDeliveryProofUpload` before constructing S3 keys to guard against path traversal even for non-Zod internal callers, and added `OnModuleDestroy` (`client.destroy()`) in `StorageService`.
- [Environment] `git add` failed with `fatal: Unable to create '.../.git/index.lock': Permission denied` inside the sandbox; per instructions, no retries were attempted and changes are left unstaged for the parent/user to commit.
- [Environment] `vitest run` failed inside the sandbox due to SWC native cache permissions (`ERR_SWC_NATIVE_CACHE`); re-ran `outbox-mail.spec.ts` with `BypassSandbox: true` and all 3 tests passed.
- [Coordination] Parallel Plans 3.1 and 3.2 had already written `ALLOWED_POD_MIME_TYPES` / `MAX_POD_FILE_BYTES` (and compiled `packages/shared/dist/`) and `apps/api/src/infrastructure/database/schema/files.schema.ts`, so `FilesService` imports those canonical exports directly without any local duplication.

## Files Changed
- `apps/api/package.json` - Added `@aws-sdk/client-s3` (`^3.1195.0`) and `@aws-sdk/s3-request-presigner` (`^3.1195.0`).
- `pnpm-lock.yaml` - Updated lockfile for AWS S3 SDK packages.
- `apps/api/src/common/config/env.config.ts` - Extended `EnvSchema` with `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, and `S3_FORCE_PATH_STYLE` (all with safe local defaults).
- `apps/api/src/infrastructure/storage/storage.module.ts` - Added `@Global()` `StorageModule` exporting `StorageService`.
- `apps/api/src/infrastructure/storage/storage.service.ts` - Added `StorageService` wrapping `S3Client` with `bucket`, `createPresignedUploadUrl`, `createPresignedDownloadUrl`, `putObject`, `headObject`, `deleteObject`, and `onModuleDestroy`.
- `apps/api/src/modules/files/files.module.ts` - Added `FilesModule` exporting `FilesService`.
- `apps/api/src/modules/files/files.service.ts` - Added tenant-aware `FilesService` enforcing MIME/size checks (`ALLOWED_POD_MIME_TYPES`, `MAX_POD_FILE_BYTES`), filename sanitization, tenant-scoped keys (`companies/{companyId}/deliveries/{deliveryId}/proof/{fileId}`), `getAuthorizedFile` (`404 RESOURCE_NOT_FOUND`), and `attachDownloadUrls` (900s presigned GET URLs).
- `apps/api/src/infrastructure/outbox/outbox.worker.ts` - Added `DOMAIN_OUTBOX_QUEUE = 'routepulse.events'`, `DomainEventJobPayload`, `registerDomainEventHandler()`, queue registration/worker subscription in `onModuleInit()`, `routepulse.delivery.*` dispatch routing (`singletonKey: event.id`, `retryLimit: 5`, `retryBackoff: true`), and `handleDomainEventJob()` preserving `isEmailEvent()` routing and avoiding circular imports.

## Verification
- `pnpm --filter @workspace/api typecheck` (after Task 1): ✅ Passed (exit 0)
- `pnpm --filter @workspace/api typecheck` (after Task 2): ✅ Passed (exit 0)
- `pnpm --filter @workspace/api typecheck` (after Task 3): ✅ Passed (exit 0)
- `pnpm --filter @workspace/api test src/test/integration/outbox-mail.spec.ts` (outside sandbox): ✅ Passed (`Test Files 1 passed (1), Tests 3 passed (3), Duration 9.10s`)
- `pnpm --filter @workspace/api exec eslint src/common/config/env.config.ts src/infrastructure/storage/storage.module.ts src/infrastructure/storage/storage.service.ts src/infrastructure/outbox/outbox.worker.ts src/modules/files/files.module.ts src/modules/files/files.service.ts`: ✅ Passed (exit 0, no warnings/errors)

## Deferred / Notes
- `StorageModule` and `FilesModule` are not yet imported into `apps/api/src/app.module.ts` because `app.module.ts` is outside Plan 3.3's file scope (to be wired in Wave 2 alongside `RoutePulseModule`).
- New `StorageService` / `FilesService` / `routepulse.events` dispatch behaviors will be exercised end-to-end by Wave 2+ integration tests (e.g., POD upload/download and outbox sync).
