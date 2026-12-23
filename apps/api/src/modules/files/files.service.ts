import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ALLOWED_POD_MIME_TYPES, MAX_POD_FILE_BYTES } from '@workspace/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { AppError } from '../../common/filters/all-exceptions.filter';
import type { DrizzleTx } from '../../infrastructure/database/database.service';
import { files } from '../../infrastructure/database/schema';
import {
  DEFAULT_PRESIGNED_URL_TTL_SECONDS,
  StorageService,
} from '../../infrastructure/storage/storage.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_MIME_TYPE_SET: ReadonlySet<string> = new Set(ALLOWED_POD_MIME_TYPES);

export type FileRecord = typeof files.$inferSelect;

export interface CreatePresignedDeliveryProofUploadInput {
  companyId: string;
  userId: string;
  deliveryId: string;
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

  async createPresignedDeliveryProofUpload(
    tx: DrizzleTx,
    input: CreatePresignedDeliveryProofUploadInput,
  ): Promise<PresignedDeliveryProofUploadResult> {
    this.assertUuid(input.companyId, 'companyId');
    this.assertUuid(input.userId, 'userId');
    this.assertUuid(input.deliveryId, 'deliveryId');

    if (!ALLOWED_MIME_TYPE_SET.has(input.mimeType)) {
      throw new AppError(
        'VALIDATION_ERROR',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'Unsupported file MIME type for proof of delivery.',
        [
          {
            field: 'mimeType',
            message: `Allowed MIME types: ${ALLOWED_POD_MIME_TYPES.join(', ')}`,
          },
        ],
      );
    }

    if (
      !Number.isInteger(input.fileSize) ||
      input.fileSize < 1 ||
      input.fileSize > MAX_POD_FILE_BYTES
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        HttpStatus.UNPROCESSABLE_ENTITY,
        `File size must be between 1 byte and ${MAX_POD_FILE_BYTES} bytes.`,
        [
          {
            field: 'fileSize',
            message: `Must be a whole integer between 1 and ${MAX_POD_FILE_BYTES}`,
          },
        ],
      );
    }

    const sanitizedOriginalName = this.sanitizeDisplayFileName(input.fileName);
    const fileId = randomUUID();
    const storageKey = `companies/${input.companyId}/deliveries/${input.deliveryId}/proof/${fileId}`;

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
