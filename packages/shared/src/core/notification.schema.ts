import { z } from 'zod';
import { PaginationQuerySchema } from '../common/pagination.schema';

export const NotificationTypeSchema = z.enum(['INFO', 'SUCCESS', 'WARNING', 'ERROR']);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NotificationSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  userId: z.string().uuid(),
  title: z.string(),
  message: z.string(),
  type: NotificationTypeSchema,
  linkHref: z.string().nullable(),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type NotificationSummary = z.infer<typeof NotificationSummarySchema>;

export const NotificationQuerySchema = PaginationQuerySchema.extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type NotificationQuery = z.infer<typeof NotificationQuerySchema>;

export const NotificationUnreadCountSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationUnreadCount = z.infer<typeof NotificationUnreadCountSchema>;
