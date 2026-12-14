import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import type { AuditLogItem, AuditLogQuery, PaginationMeta } from '@workspace/shared';
import { DatabaseService, type DrizzleTx } from '../../infrastructure/database/database.service';
import { auditLogs, users } from '../../infrastructure/database/schema';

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
  constructor(private readonly databaseService: DatabaseService) {}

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

  async listForCompany(
    companyId: string,
    query: AuditLogQuery,
  ): Promise<{ data: AuditLogItem[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(auditLogs.companyId, companyId)];

      if (query.action) {
        conditions.push(eq(auditLogs.action, query.action));
      }
      if (query.entityType) {
        conditions.push(eq(auditLogs.entityType, query.entityType));
      }
      if (query.userId) {
        conditions.push(eq(auditLogs.userId, query.userId));
      }
      if (query.from) {
        conditions.push(gte(auditLogs.createdAt, new Date(query.from)));
      }
      if (query.to) {
        conditions.push(lte(auditLogs.createdAt, new Date(query.to)));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(auditLogs.action, pattern),
            ilike(auditLogs.entityType, pattern),
            ilike(auditLogs.entityId, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [countRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(auditLogs)
        .where(whereClause);

      const total = countRow?.count ?? 0;
      const offset = (query.page - 1) * query.limit;

      const rows = await tx
        .select({
          id: auditLogs.id,
          companyId: auditLogs.companyId,
          userId: auditLogs.userId,
          userName: users.name,
          userEmail: users.email,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          oldValues: auditLogs.oldValues,
          newValues: auditLogs.newValues,
          ipAddress: auditLogs.ipAddress,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.userId, users.id))
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(auditLogs.createdAt) : desc(auditLogs.createdAt))
        .limit(query.limit)
        .offset(offset);

      return {
        data: rows.map((row) => ({
          id: row.id,
          companyId: row.companyId,
          userId: row.userId,
          userName: row.userName ?? null,
          userEmail: row.userEmail ?? null,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          oldValues: row.oldValues ?? null,
          newValues: row.newValues ?? null,
          ipAddress: row.ipAddress,
          createdAt: row.createdAt.toISOString(),
        })),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }
}
