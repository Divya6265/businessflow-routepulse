'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { Button } from '@workspace/ui';
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../lib/notifications-api';
import { useAuth } from '../../providers/auth-provider';

export function NotificationsBell() {
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const canView = permissions.includes('notifications.notification.view');
  const [open, setOpen] = React.useState(false);

  const countQuery = useQuery({
    queryKey: ['notifications-unread-count', activeCompanyId],
    enabled: Boolean(activeCompanyId && canView),
    refetchInterval: 30_000,
    queryFn: () => getUnreadNotificationCount(),
  });

  const listQuery = useQuery({
    queryKey: ['notifications-bell-list', activeCompanyId],
    enabled: Boolean(activeCompanyId && canView && open),
    queryFn: () => listNotifications({ page: 1, limit: 5 }),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
    await queryClient.invalidateQueries({ queryKey: ['notifications-bell-list'] });
    await queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: refresh,
  });

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: refresh,
  });

  if (!canView) return null;

  const unreadCount = countQuery.data?.unreadCount ?? 0;
  const items = listQuery.data?.data ?? [];

  return (
    <div className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Notifications"
        onClick={() => setOpen((prev) => !prev)}
        className="relative"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </Button>

      {open ? (
        <div
          role="dialog"
          aria-label="Recent notifications"
          className="absolute right-0 top-10 z-50 w-80 rounded-md border border-border bg-surface p-3 shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold">Notifications</span>
            {unreadCount > 0 ? (
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => markAllMutation.mutate()}
              >
                Mark all read
              </button>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">No notifications yet.</p>
          ) : (
            <div className="divide-y">
              {items.map((item) => (
                <div key={item.id} className="space-y-1 py-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className={item.readAt ? 'text-muted-foreground' : 'font-semibold'}>
                      {item.title}
                    </span>
                    {!item.readAt ? (
                      <button
                        type="button"
                        className="shrink-0 text-[11px] text-primary hover:underline"
                        onClick={() => markReadMutation.mutate(item.id)}
                      >
                        Read
                      </button>
                    ) : null}
                  </div>
                  <p className="text-muted-foreground">{item.message}</p>
                </div>
              ))}
            </div>
          )}

          <div className="mt-2 border-t pt-2 text-center">
            <Link
              href="/notifications"
              className="text-xs font-medium text-primary hover:underline"
              onClick={() => setOpen(false)}
            >
              View all notifications
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
