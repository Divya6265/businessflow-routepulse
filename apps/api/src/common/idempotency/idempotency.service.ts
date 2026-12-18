import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { IdempotencyKeySchema } from '@workspace/shared';
import { and, eq, sql } from 'drizzle-orm';
import { AppError } from '../filters/all-exceptions.filter';
import type { DrizzleTx } from '../../infrastructure/database/database.service';
import { idempotencyKeys } from '../../infrastructure/database/schema';

export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sortedKeys = Object.keys(obj)
      .filter((key) => obj[key] !== undefined)
      .sort();
    const entries = sortedKeys.map(
      (key) => `${JSON.stringify(key)}:${canonicalStringify(obj[key])}`,
    );
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashRequestPayload(payload: unknown): string {
  return createHash('sha256').update(canonicalStringify(payload)).digest('hex');
}

export interface IdempotentExecutionParams<T> {
  tx: DrizzleTx;
  companyId: string;
  endpoint: string;
  idempotencyKey?: string | null;
  requestPayload: unknown;
  statusCode?: number;
  execute: () => Promise<T>;
}

export interface IdempotentExecutionResult<T> {
  replayed: boolean;
  data: T;
}

@Injectable()
export class IdempotencyService {
  async execute<T>(params: IdempotentExecutionParams<T>): Promise<IdempotentExecutionResult<T>> {
    const {
      tx,
      companyId,
      endpoint,
      idempotencyKey,
      requestPayload,
      statusCode = 200,
      execute,
    } = params;

    if (!idempotencyKey) {
      const data = await execute();
      return { replayed: false, data };
    }

    const parsedKey = IdempotencyKeySchema.safeParse(idempotencyKey);
    if (!parsedKey.success) {
      throw new AppError(
        'VALIDATION_ERROR',
        422,
        parsedKey.error.issues[0]?.message ?? 'Invalid Idempotency-Key header.',
      );
    }

    const normalizedKey = parsedKey.data;
    const lockScope = `${companyId}:${endpoint}:${normalizedKey}`;

    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockScope}, 0))`);

    const requestHash = hashRequestPayload(requestPayload);

    const [existing] = await tx
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.companyId, companyId),
          eq(idempotencyKeys.endpoint, endpoint),
          eq(idempotencyKeys.idempotencyKey, normalizedKey),
        ),
      )
      .limit(1);

    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new AppError(
          'DUPLICATE_IDEMPOTENCY_KEY',
          409,
          'Idempotency-Key was already used with a different request payload.',
        );
      }
      return {
        replayed: true,
        data: existing.responseBody as T,
      };
    }

    const data = await execute();

    await tx.insert(idempotencyKeys).values({
      companyId,
      endpoint,
      idempotencyKey: normalizedKey,
      requestHash,
      responseStatus: statusCode,
      responseBody: data,
    });

    return {
      replayed: false,
      data,
    };
  }
}
