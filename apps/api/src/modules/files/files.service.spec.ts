import { HttpStatus } from '@nestjs/common';
import { ALLOWED_POD_MIME_TYPES, MAX_POD_FILE_BYTES } from '@workspace/shared';
import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../common/filters/all-exceptions.filter';
import type { DrizzleTx } from '../../infrastructure/database/database.service';
import {
  DEFAULT_PRESIGNED_URL_TTL_SECONDS,
  type StorageService,
} from '../../infrastructure/storage/storage.service';
import {
  FilesService,
  type FileUploadScope,
  type FileUploadSubPath,
} from './files.service';

const COMPANY_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const DELIVERY_ID = '33333333-3333-4333-8333-333333333333';
const EXPENSE_ID = '44444444-4444-4444-8444-444444444444';
const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

function createMocks() {
  const insertedValues: Array<Record<string, unknown>> = [];
  const createPresignedUploadUrl = vi.fn(
    async (key: string) => `https://storage.local/presigned/${encodeURIComponent(key)}`,
  );

  const storageService = {
    bucket: 'test-bucket',
    createPresignedUploadUrl,
  } as unknown as StorageService;

  const returning = vi.fn(async () => {
    const row = insertedValues[insertedValues.length - 1];
    return [
      {
        ...row,
        createdAt: new Date('2026-12-27T00:00:00.000Z'),
        updatedAt: new Date('2026-12-27T00:00:00.000Z'),
        deletedAt: null,
      },
    ];
  });

  const values = vi.fn((payload: Record<string, unknown>) => {
    insertedValues.push(payload);
    return { returning };
  });

  const insert = vi.fn(() => ({ values }));
  const tx = { insert } as unknown as DrizzleTx;

  const service = new FilesService(storageService);

  return {
    service,
    tx,
    storageService,
    createPresignedUploadUrl,
    insert,
    values,
    returning,
    insertedValues,
  };
}

describe('FilesService', () => {
  it('createPresignedDeliveryProofUpload emits delivery proof key and persists sanitized filename', async () => {
    const { service, tx, createPresignedUploadUrl, insertedValues } = createMocks();

    const result = await service.createPresignedDeliveryProofUpload(tx, {
      companyId: COMPANY_ID,
      userId: USER_ID,
      deliveryId: DELIVERY_ID,
      fileName: '  signed  pod\n.png ',
      mimeType: 'image/png',
      fileSize: 2048,
    });

    const expectedKeyRegex = new RegExp(
      `^companies/${COMPANY_ID}/deliveries/${DELIVERY_ID}/proof/${UUID_PATTERN}$`,
      'i',
    );
    expect(result.file.storageKey).toMatch(expectedKeyRegex);
    expect(result.file.storageKey).toBe(
      `companies/${COMPANY_ID}/deliveries/${DELIVERY_ID}/proof/${result.file.id}`,
    );
    expect(result.file.originalName).toBe('signed pod.png');
    expect(result.file.bucket).toBe('test-bucket');
    expect(result.file.companyId).toBe(COMPANY_ID);
    expect(result.file.uploadedBy).toBe(USER_ID);
    expect(result.file.mimeType).toBe('image/png');
    expect(result.file.fileSize).toBe(2048);
    expect(result.expiresInSeconds).toBe(DEFAULT_PRESIGNED_URL_TTL_SECONDS);
    expect(result.uploadUrl).toContain(encodeURIComponent(result.file.storageKey));
    expect(createPresignedUploadUrl).toHaveBeenCalledWith(
      result.file.storageKey,
      'image/png',
      DEFAULT_PRESIGNED_URL_TTL_SECONDS,
    );
    expect(insertedValues).toHaveLength(1);
    expect(insertedValues[0]?.originalName).toBe('signed pod.png');
  });

  it('createPresignedDeliveryProofUpload preserves exact validation error messages and fields', async () => {
    const { service, tx, createPresignedUploadUrl, insert } = createMocks();

    await expect(
      service.createPresignedDeliveryProofUpload(tx, {
        companyId: COMPANY_ID,
        userId: USER_ID,
        deliveryId: 'not-a-uuid',
        fileName: 'pod.png',
        mimeType: 'image/png',
        fileSize: 1024,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      message: 'Invalid deliveryId.',
      details: [{ field: 'deliveryId', message: 'Must be a valid UUID' }],
    });

    await expect(
      service.createPresignedDeliveryProofUpload(tx, {
        companyId: COMPANY_ID,
        userId: USER_ID,
        deliveryId: DELIVERY_ID,
        fileName: 'pod.svg',
        mimeType: 'image/svg+xml',
        fileSize: 1024,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      message: 'Unsupported file MIME type for proof of delivery.',
      details: [
        {
          field: 'mimeType',
          message: `Allowed MIME types: ${ALLOWED_POD_MIME_TYPES.join(', ')}`,
        },
      ],
    });

    expect(createPresignedUploadUrl).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('createPresignedExpenseReceiptUpload emits expense receipt key and accepts PDF/image uploads', async () => {
    const { service, tx, createPresignedUploadUrl } = createMocks();

    const result = await service.createPresignedExpenseReceiptUpload(tx, {
      companyId: COMPANY_ID,
      userId: USER_ID,
      expenseId: EXPENSE_ID,
      fileName: 'fuel-receipt.pdf',
      mimeType: 'application/pdf',
      fileSize: 4096,
    });

    const expectedKeyRegex = new RegExp(
      `^companies/${COMPANY_ID}/expenses/${EXPENSE_ID}/receipt/${UUID_PATTERN}$`,
      'i',
    );
    expect(result.file.storageKey).toMatch(expectedKeyRegex);
    expect(result.file.storageKey).toBe(
      `companies/${COMPANY_ID}/expenses/${EXPENSE_ID}/receipt/${result.file.id}`,
    );
    expect(result.file.originalName).toBe('fuel-receipt.pdf');
    expect(result.expiresInSeconds).toBe(DEFAULT_PRESIGNED_URL_TTL_SECONDS);
    expect(createPresignedUploadUrl).toHaveBeenCalledWith(
      result.file.storageKey,
      'application/pdf',
      DEFAULT_PRESIGNED_URL_TTL_SECONDS,
    );
  });

  it.each(['image/svg+xml', 'text/html'])(
    'createPresignedExpenseReceiptUpload rejects unsupported MIME type %s',
    async (mimeType) => {
      const { service, tx, createPresignedUploadUrl, insert } = createMocks();

      await expect(
        service.createPresignedExpenseReceiptUpload(tx, {
          companyId: COMPANY_ID,
          userId: USER_ID,
          expenseId: EXPENSE_ID,
          fileName: 'receipt.bad',
          mimeType,
          fileSize: 512,
        }),
      ).rejects.toMatchObject({
        name: 'AppError',
        code: 'VALIDATION_ERROR',
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        message: 'Unsupported file MIME type for expense receipt.',
        details: [
          {
            field: 'mimeType',
            message: `Allowed MIME types: ${ALLOWED_POD_MIME_TYPES.join(', ')}`,
          },
        ],
      });

      expect(createPresignedUploadUrl).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
    },
  );

  it.each([
    { label: 'oversized file', fileSize: MAX_POD_FILE_BYTES + 1 },
    { label: 'zero file size', fileSize: 0 },
    { label: 'non-integer file size', fileSize: 12.5 },
  ])('createPresignedExpenseReceiptUpload rejects $label', async ({ fileSize }) => {
    const { service, tx, createPresignedUploadUrl, insert } = createMocks();

    await expect(
      service.createPresignedExpenseReceiptUpload(tx, {
        companyId: COMPANY_ID,
        userId: USER_ID,
        expenseId: EXPENSE_ID,
        fileName: 'receipt.png',
        mimeType: 'image/png',
        fileSize,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      message: `File size must be between 1 byte and ${MAX_POD_FILE_BYTES} bytes.`,
      details: [
        {
          field: 'fileSize',
          message: `Must be a whole integer between 1 and ${MAX_POD_FILE_BYTES}`,
        },
      ],
    });

    expect(createPresignedUploadUrl).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it.each<{ field: string; companyId?: string; userId?: string; expenseId?: string }>([
    { field: 'companyId', companyId: 'bad-company-id' },
    { field: 'userId', userId: 'bad-user-id' },
    { field: 'expenseId', expenseId: '../escape' },
  ])(
    'createPresignedExpenseReceiptUpload rejects invalid $field UUID',
    async ({ field, companyId, userId, expenseId }) => {
      const { service, tx, createPresignedUploadUrl, insert } = createMocks();

      await expect(
        service.createPresignedExpenseReceiptUpload(tx, {
          companyId: companyId ?? COMPANY_ID,
          userId: userId ?? USER_ID,
          expenseId: expenseId ?? EXPENSE_ID,
          fileName: 'receipt.png',
          mimeType: 'image/png',
          fileSize: 512,
        }),
      ).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        message: `Invalid ${field}.`,
        details: [{ field, message: 'Must be a valid UUID' }],
      });

      expect(createPresignedUploadUrl).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
    },
  );

  it('strips path traversal characters from fileName to basename', async () => {
    const { service, tx } = createMocks();

    const result = await service.createPresignedExpenseReceiptUpload(tx, {
      companyId: COMPANY_ID,
      userId: USER_ID,
      expenseId: EXPENSE_ID,
      fileName: '../../etc/passwd.png',
      mimeType: 'image/png',
      fileSize: 1024,
    });

    expect(result.file.originalName).toBe('passwd.png');
    expect(result.file.storageKey).not.toContain('..');
    expect(result.file.storageKey).not.toContain('passwd.png');
    expect(result.file.storageKey).toBe(
      `companies/${COMPANY_ID}/expenses/${EXPENSE_ID}/receipt/${result.file.id}`,
    );
  });

  it('createPresignedScopedUpload rejects disallowed scope, subPath, and mismatched scope/subPath', async () => {
    const { service, tx, createPresignedUploadUrl, insert } = createMocks();

    await expect(
      service.createPresignedScopedUpload(tx, {
        companyId: COMPANY_ID,
        userId: USER_ID,
        scope: '../other' as FileUploadScope,
        entityId: EXPENSE_ID,
        subPath: 'receipt',
        fileName: 'receipt.png',
        mimeType: 'image/png',
        fileSize: 512,
      }),
    ).rejects.toBeInstanceOf(AppError);

    await expect(
      service.createPresignedScopedUpload(tx, {
        companyId: COMPANY_ID,
        userId: USER_ID,
        scope: 'expenses',
        entityId: EXPENSE_ID,
        subPath: 'proof/../../x' as FileUploadSubPath,
        fileName: 'receipt.png',
        mimeType: 'image/png',
        fileSize: 512,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      details: [{ field: 'subPath' }],
    });

    await expect(
      service.createPresignedScopedUpload(tx, {
        companyId: COMPANY_ID,
        userId: USER_ID,
        scope: 'deliveries',
        entityId: DELIVERY_ID,
        subPath: 'receipt',
        fileName: 'pod.png',
        mimeType: 'image/png',
        fileSize: 512,
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      details: [{ field: 'subPath' }],
    });

    expect(createPresignedUploadUrl).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });
});
