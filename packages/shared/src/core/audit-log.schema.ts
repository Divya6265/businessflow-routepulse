import { z } from 'zod';
import { PaginationQuerySchema } from '../common/pagination.schema';

export const AuditLogQuerySchema = PaginationQuerySchema.extend({
  action: z.string().trim().min(1).max(120).optional(),
  entityType: z.string().trim().min(1).max(80).optional(),
  userId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  sortBy: z.enum(['created_at']).default('created_at'),
});
export type AuditLogQuery = z.infer<typeof AuditLogQuerySchema>;

export const AuditLogItemSchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid().nullable(),
  userId: z.string().uuid().nullable(),
  userName: z.string().nullable(),
  userEmail: z.string().nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  oldValues: z.record(z.string(), z.unknown()).nullable(),
  newValues: z.record(z.string(), z.unknown()).nullable(),
  ipAddress: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type AuditLogItem = z.infer<typeof AuditLogItemSchema>;
