import { Injectable } from '@nestjs/common';
import type { DrizzleTx } from '../../infrastructure/database/database.service';
import { auditLogs } from '../../infrastructure/database/schema';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'currentpassword',
  'newpassword',
  'token',
  'tokenhash',
  'token_hash',
  'refreshtoken',
  'refresh_token',
  'refreshtokenhash',
  'refresh_token_hash',
  'previousrefreshtokenhash',
  'previous_refresh_token_hash',
  'accesstoken',
  'access_token',
  'secret',
  'cookiesecret',
  'jwtaccesssecret',
]);

function redactUnknown(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactUnknown);
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactUnknown(val);
      }
    }
    return out;
  }
  return value;
}

function redactRecord(
  record: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!record) {
    return null;
  }
  return redactUnknown(record) as Record<string, unknown>;
}

export interface AuditLogEntry {
  companyId?: string | null;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

@Injectable()
export class AuditLogsService {
  async record(tx: DrizzleTx, entry: AuditLogEntry): Promise<void> {
    await tx.insert(auditLogs).values({
      companyId: entry.companyId ?? null,
      userId: entry.userId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      oldValues: redactRecord(entry.oldValues),
      newValues: redactRecord(entry.newValues),
      ipAddress: entry.ipAddress ?? null,
    });
  }
}
