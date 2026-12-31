import { Injectable } from '@nestjs/common';
import type {
  NotificationQuery,
  NotificationSummary,
  NotificationType,
  NotificationUnreadCount,
  PaginationMeta,
} from '@workspace/shared';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { AppError } from '../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../infrastructure/database/database.service';
import { notifications } from '../../infrastructure/database/schema';

export interface CreateNotificationInput {
  companyId: string;
  userId: string;
  title: string;
  message: string;
  type?: NotificationType;
  linkHref?: string | null;
}

function mapNotification(row: typeof notifications.$inferSelect): NotificationSummary {
  return {
    id: row.id,
    companyId: row.companyId,
    userId: row.userId,
    title: row.title,
    message: row.message,
    type: row.type as NotificationType,
    linkHref: row.linkHref ?? null,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class NotificationsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async createInTx(tx: DrizzleTx, input: CreateNotificationInput): Promise<NotificationSummary> {
    const [created] = await tx
      .insert(notifications)
      .values({
        companyId: input.companyId,
        userId: input.userId,
        title: input.title,
        message: input.message,
        type: input.type ?? 'INFO',
        linkHref: input.linkHref ?? null,
      })
      .returning();
    return mapNotification(created!);
  }

  async list(
    companyId: string,
    userId: string,
    query: NotificationQuery,
  ): Promise<{ data: NotificationSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [
        eq(notifications.companyId, companyId),
        eq(notifications.userId, userId),
      ];
      if (query.unreadOnly) {
        conditions.push(isNull(notifications.readAt));
      }

      const whereClause = and(...conditions);
      const [countRow] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(notifications)
        .where(whereClause);

      const rows = await tx
        .select()
        .from(notifications)
        .where(whereClause)
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      const total = countRow?.total ?? 0;
      return {
        data: rows.map(mapNotification),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getUnreadCount(companyId: string, userId: string): Promise<NotificationUnreadCount> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(
          and(
            eq(notifications.companyId, companyId),
            eq(notifications.userId, userId),
            isNull(notifications.readAt),
          ),
        );
      return { unreadCount: row?.count ?? 0 };
    });
  }

  async markRead(
    companyId: string,
    userId: string,
    notificationId: string,
  ): Promise<NotificationSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [updated] = await tx
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.companyId, companyId),
            eq(notifications.userId, userId),
            eq(notifications.id, notificationId),
          ),
        )
        .returning();

      if (!updated) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Notification not found.');
      }
      return mapNotification(updated);
    });
  }

  async markAllRead(companyId: string, userId: string): Promise<{ updatedCount: number }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const rows = await tx
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.companyId, companyId),
            eq(notifications.userId, userId),
            isNull(notifications.readAt),
          ),
        )
        .returning({ id: notifications.id });
      return { updatedCount: rows.length };
    });
  }
}
