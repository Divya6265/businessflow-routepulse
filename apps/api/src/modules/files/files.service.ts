import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ALLOWED_POD_MIME_TYPES,
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_POD_FILE_BYTES,
  MAX_RECEIPT_FILE_BYTES,
} from '@workspace/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { AppError } from '../../common/filters/all-exceptions.filter';
import type { DrizzleTx } from '../../infrastructure/database/database.service';
import { files } from '../../infrastructure/database/schema';
import {
  DEFAULT_PRESIGNED_URL_TTL_SECONDS,
  StorageService,
} from '../../infrastructure/storage/storage.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type FileUploadScope = 'deliveries' | 'expenses';
export type FileUploadSubPath = 'proof' | 'receipt';

const ALLOWED_UPLOAD_SCOPES: ReadonlySet<string> = new Set<FileUploadScope>([
  'deliveries',
  'expenses',
]);
const ALLOWED_UPLOAD_SUB_PATHS: ReadonlySet<string> = new Set<FileUploadSubPath>([
  'proof',
  'receipt',
]);
const ALLOWED_SUB_PATHS_BY_SCOPE: Readonly<Record<FileUploadScope, ReadonlySet<string>>> = {
  deliveries: new Set<FileUploadSubPath>(['proof']),
  expenses: new Set<FileUploadSubPath>(['receipt']),
};

export type FileRecord = typeof files.$inferSelect;

export interface CreatePresignedScopedUploadInput {
  companyId: string;
  userId: string;
  scope: FileUploadScope;
  entityId: string;
  subPath: FileUploadSubPath;
  fileName: string;
  mimeType: string;
  fileSize: number;
  allowedMimeTypes?: readonly string[];
  maxFileBytes?: number;
  label?: string;
}

export interface CreatePresignedDeliveryProofUploadInput {
  companyId: string;
  userId: string;
  deliveryId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

export interface CreatePresignedExpenseReceiptUploadInput {
  companyId: string;
  userId: string;
  expenseId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

export interface PresignedDeliveryProofUploadResult {
  file: FileRecord;
  uploadUrl: string;
  expiresInSeconds: number;
}

@Injectable()
export class FilesService {
  constructor(private readonly storageService: StorageService) {}

  async createPresignedScopedUpload(
    tx: DrizzleTx,
    input: CreatePresignedScopedUploadInput,
  ): Promise<PresignedDeliveryProofUploadResult> {
    this.assertUuid(input.companyId, 'companyId');
    this.assertUuid(input.userId, 'userId');
    this.assertUuid(input.entityId, 'entityId');

    if (!ALLOWED_UPLOAD_SCOPES.has(input.scope)) {
      throw new AppError(
        'VALIDATION_ERROR',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'Unsupported file upload scope.',
        [
          {
            field: 'scope',
            message: `Allowed scopes: ${Array.from(ALLOWED_UPLOAD_SCOPES).join(', ')}`,
          },
        ],
      );
    }

    if (
      !ALLOWED_UPLOAD_SUB_PATHS.has(input.subPath) ||
      !ALLOWED_SUB_PATHS_BY_SCOPE[input.scope].has(input.subPath)
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'Unsupported file upload sub-path.',
        [
          {
            field: 'subPath',
            message: `Allowed sub-paths for ${input.scope}: ${Array.from(ALLOWED_SUB_PATHS_BY_SCOPE[input.scope]).join(', ')}`,
          },
        ],
      );
    }

    const allowedMimeTypes = input.allowedMimeTypes ?? ALLOWED_POD_MIME_TYPES;
    const maxFileBytes = input.maxFileBytes ?? MAX_POD_FILE_BYTES;
    const label = input.label ?? 'file upload';
    const allowedMimeTypeSet: ReadonlySet<string> = new Set(allowedMimeTypes);

    if (!allowedMimeTypeSet.has(input.mimeType)) {
      throw new AppError(
        'VALIDATION_ERROR',
        HttpStatus.UNPROCESSABLE_ENTITY,
        `Unsupported file MIME type for ${label}.`,
        [
          {
            field: 'mimeType',
            message: `Allowed MIME types: ${allowedMimeTypes.join(', ')}`,
          },
        ],
      );
    }

    if (
      !Number.isInteger(input.fileSize) ||
      input.fileSize < 1 ||
      input.fileSize > maxFileBytes
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        HttpStatus.UNPROCESSABLE_ENTITY,
        `File size must be between 1 byte and ${maxFileBytes} bytes.`,
        [
          {
            field: 'fileSize',
            message: `Must be a whole integer between 1 and ${maxFileBytes}`,
          },
        ],
      );
    }

    const sanitizedOriginalName = this.sanitizeDisplayFileName(input.fileName);
    const fileId = randomUUID();
    const storageKey = `companies/${input.companyId}/${input.scope}/${input.entityId}/${input.subPath}/${fileId}`;

    const uploadUrl = await this.storageService.createPresignedUploadUrl(
      storageKey,
      input.mimeType,
      DEFAULT_PRESIGNED_URL_TTL_SECONDS,
    );

    const [file] = await tx
      .insert(files)
      .values({
        id: fileId,
        companyId: input.companyId,
        uploadedBy: input.userId,
        storageProvider: 's3',
        bucket: this.storageService.bucket,
        storageKey,
        originalName: sanitizedOriginalName,
        mimeType: input.mimeType,
        fileSize: input.fileSize,
      })
      .returning();

    return {
      file,
      uploadUrl,
      expiresInSeconds: DEFAULT_PRESIGNED_URL_TTL_SECONDS,
    };
  }

  async createPresignedDeliveryProofUpload(
    tx: DrizzleTx,
    input: CreatePresignedDeliveryProofUploadInput,
  ): Promise<PresignedDeliveryProofUploadResult> {
    this.assertUuid(input.companyId, 'companyId');
    this.assertUuid(input.userId, 'userId');
    this.assertUuid(input.deliveryId, 'deliveryId');

    return this.createPresignedScopedUpload(tx, {
      companyId: input.companyId,
      userId: input.userId,
      scope: 'deliveries',
      entityId: input.deliveryId,
      subPath: 'proof',
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      allowedMimeTypes: ALLOWED_POD_MIME_TYPES,
      maxFileBytes: MAX_POD_FILE_BYTES,
      label: 'proof of delivery',
    });
  }

  async createPresignedExpenseReceiptUpload(
    tx: DrizzleTx,
    input: CreatePresignedExpenseReceiptUploadInput,
  ): Promise<PresignedDeliveryProofUploadResult> {
    this.assertUuid(input.companyId, 'companyId');
    this.assertUuid(input.userId, 'userId');
    this.assertUuid(input.expenseId, 'expenseId');

    return this.createPresignedScopedUpload(tx, {
      companyId: input.companyId,
      userId: input.userId,
      scope: 'expenses',
      entityId: input.expenseId,
      subPath: 'receipt',
      fileName: input.fileName,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
      allowedMimeTypes: ALLOWED_RECEIPT_MIME_TYPES,
      maxFileBytes: MAX_RECEIPT_FILE_BYTES,
      label: 'expense receipt',
    });
  }

  async getAuthorizedFile(
    tx: DrizzleTx,
    companyId: string,
    fileId: string,
  ): Promise<FileRecord> {
    const [file] = await tx
      .select()
      .from(files)
      .where(and(eq(files.companyId, companyId), eq(files.id, fileId), isNull(files.deletedAt)))
      .limit(1);

    if (!file) {
      throw new AppError('RESOURCE_NOT_FOUND', HttpStatus.NOT_FOUND, 'File not found.');
    }

    return file;
  }

  async attachDownloadUrls<T extends Pick<FileRecord, 'id' | 'storageKey'>>(
    fileRows: T[],
    expiresInSeconds = DEFAULT_PRESIGNED_URL_TTL_SECONDS,
  ): Promise<Array<T & { downloadUrl: string }>> {
    return Promise.all(
      fileRows.map(async (file) => ({
        ...file,
        downloadUrl: await this.storageService.createPresignedDownloadUrl(
          file.storageKey,
          expiresInSeconds,
        ),
      })),
    );
  }

  private assertUuid(value: string, field: string): void {
    if (!UUID_REGEX.test(value)) {
      throw new AppError('VALIDATION_ERROR', HttpStatus.UNPROCESSABLE_ENTITY, `Invalid ${field}.`, [
        { field, message: 'Must be a valid UUID' },
      ]);
    }
  }

  private sanitizeDisplayFileName(rawName: string): string {
    const baseName = rawName.split(/[\\/]/).pop() ?? '';
    const cleaned = baseName
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) {
      return 'attachment';
    }
    return cleaned.slice(0, 255);
  }
}
