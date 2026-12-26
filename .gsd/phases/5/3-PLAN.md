---
phase: 5
plan: 3
wave: 1
depends_on: []
files_modified:
  - apps/api/src/modules/files/files.service.ts
  - apps/api/src/modules/files/files.service.spec.ts
  - packages/ui/src/components/status-badge.tsx
  - packages/ui/src/components/status-badge.test.tsx
autonomous: true

must_haves:
  truths:
    - "FilesService provides createPresignedScopedUpload and createPresignedExpenseReceiptUpload enforcing companies/${companyId}/... key prefixing, MIME allowlist, and size bounds"
    - "Existing createPresignedDeliveryProofUpload signature, key format, and error messages remain 100% intact"
    - "StatusBadge maps ISSUED, PARTIALLY_PAID, PAID, OVERDUE, VOID, VOIDED, and RECORDED to consistent semantic variants"
  artifacts:
    - "apps/api/src/modules/files/files.service.ts"
    - "apps/api/src/modules/files/files.service.spec.ts"
    - "packages/ui/src/components/status-badge.tsx"
    - "packages/ui/src/components/status-badge.test.tsx"
---

# Plan 5.3: Generalized FilesService Scoped Uploads & StatusBadge Finance Tones

## Objective
Generalize `FilesService` with a reusable tenant-scoped presigned upload method (adding an expense receipt helper while preserving the delivery proof API unchanged) and add Finance status tone mappings to `@workspace/ui`'s `StatusBadge`.

## Context
Load these files for context:
- apps/api/src/modules/files/files.service.ts
- apps/api/src/infrastructure/storage/storage.service.ts
- packages/ui/src/components/status-badge.tsx

## Tasks

<task type="auto">
  <name>Generalize FilesService with scoped uploads and add unit tests</name>
  <files>
    apps/api/src/modules/files/files.service.ts
    apps/api/src/modules/files/files.service.spec.ts
  </files>
  <action>
    1. In `apps/api/src/modules/files/files.service.ts`:
       - Define `CreatePresignedScopedUploadInput`: `{ companyId, userId, scope: 'deliveries' | 'expenses', entityId, subPath: 'proof' | 'receipt', fileName, mimeType, fileSize, allowedMimeTypes?, maxFileBytes?, label? }`.
       - Implement `createPresignedScopedUpload(tx, input)` that validates UUIDs (`companyId`, `userId`, `entityId`), validates `scope` and `subPath` via strict allowlists (prevents path traversal), validates MIME type & integer file size bounds, builds `companies/${input.companyId}/${input.scope}/${input.entityId}/${input.subPath}/${fileId}`, requests presigned PUT URL from `StorageService`, inserts into `files` table, and returns `{ file, uploadUrl, expiresInSeconds }`.
       - Refactor `createPresignedDeliveryProofUpload` to delegate directly to `createPresignedScopedUpload` with `scope: 'deliveries'`, `subPath: 'proof'`, `allowedMimeTypes: ALLOWED_POD_MIME_TYPES`, `maxFileBytes: MAX_POD_FILE_BYTES`, `label: 'proof of delivery'` — preserving exact key format, error messages, and return type.
       - Add `createPresignedExpenseReceiptUpload(tx, { companyId, userId, expenseId, fileName, mimeType, fileSize })` delegating to `createPresignedScopedUpload` with `scope: 'expenses'`, `subPath: 'receipt'`, `label: 'expense receipt'`, using `ALLOWED_POD_MIME_TYPES` & `MAX_POD_FILE_BYTES` (same safe image/PDF allowlist & 10 MB cap; avoids importing a circular or missing symbol before Plan 5.1 finishes).
    2. Create `apps/api/src/modules/files/files.service.spec.ts` verifying:
       - `createPresignedDeliveryProofUpload` emits exact `companies/<companyId>/deliveries/<deliveryId>/proof/<uuid>` key and persists sanitized filename.
       - `createPresignedExpenseReceiptUpload` emits exact `companies/<companyId>/expenses/<expenseId>/receipt/<uuid>` key and rejects unsupported MIME (`image/svg+xml`, `text/html`), oversized file, zero file size, non-integer file size, and invalid UUIDs.
       - Path traversal characters in `fileName` (`../../etc/passwd.png`) are stripped to `passwd.png`.
    AVOID: Accepting arbitrary caller-supplied `scope` strings or path separators in `storageKey` because that would allow writing outside the tenant/entity prefix.
  </action>
  <verify>pnpm --filter @workspace/api test src/modules/files/files.service.spec.ts && pnpm --filter @workspace/api typecheck</verify>
  <done>`FilesService` unit tests and API typecheck pass with delivery proof behavior preserved verbatim.</done>
</task>

<task type="auto">
  <name>Add Finance status tones to StatusBadge and RTL unit test</name>
  <files>
    packages/ui/src/components/status-badge.tsx
    packages/ui/src/components/status-badge.test.tsx
  </files>
  <action>
    1. In `packages/ui/src/components/status-badge.tsx`, add entries to `STATUS_TONE_MAP`:
       - `ISSUED: 'info'`
       - `PARTIALLY_PAID: 'warning'`
       - `PAID: 'success'`
       - `OVERDUE: 'danger'`
       - `VOID: 'neutral'`
       - `VOIDED: 'neutral'`
       - `RECORDED: 'success'`
    2. Create `packages/ui/src/components/status-badge.test.tsx` rendering `StatusBadge` for `ISSUED`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`, `VOID`, `VOIDED`, `RECORDED`, and verifying readable formatted labels (`PARTIALLY PAID`, `OVERDUE`, etc.) and distinct semantic tone classes (plus existing `DELIVERED` / `CANCELLED` non-regression).
  </action>
  <verify>pnpm --filter @workspace/ui test src/components/status-badge.test.tsx && pnpm --filter @workspace/ui typecheck && pnpm --filter @workspace/ui lint</verify>
  <done>Finance status badges render semantic tones and formatted labels cleanly with zero regressions.</done>
</task>

## Must-Haves
- [ ] `FilesService.createPresignedExpenseReceiptUpload` uses `companies/${companyId}/expenses/${expenseId}/receipt/${fileId}` prefix
- [ ] Existing `FilesService.createPresignedDeliveryProofUpload` contract is preserved
- [ ] `StatusBadge` maps all Finance lifecycle statuses cleanly

## Success Criteria
- [ ] `files.service.spec.ts` passes
- [ ] `status-badge.test.tsx` passes
- [ ] `@workspace/api` and `@workspace/ui` typechecks pass
