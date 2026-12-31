import type {
  NotificationQuery,
  NotificationSummary,
  NotificationUnreadCount,
  PaginationMeta,
} from '@workspace/shared';
import { apiRequest, apiRequestPaginated } from './api-client';

function toQueryString(params?: Record<string, unknown>): string {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    searchParams.set(key, String(value));
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

export function listNotifications(
  query?: Partial<NotificationQuery>,
): Promise<{ data: NotificationSummary[]; meta: PaginationMeta }> {
  return apiRequestPaginated<NotificationSummary>(`/notifications${toQueryString(query)}`);
}

export function getUnreadNotificationCount(): Promise<NotificationUnreadCount> {
  return apiRequest<NotificationUnreadCount>('/notifications/unread-count');
}

export function markNotificationRead(id: string): Promise<NotificationSummary> {
  return apiRequest<NotificationSummary>(`/notifications/${id}/read`, { method: 'POST' });
}

export function markAllNotificationsRead(): Promise<{ updatedCount: number }> {
  return apiRequest<{ updatedCount: number }>('/notifications/read-all', { method: 'POST' });
}
