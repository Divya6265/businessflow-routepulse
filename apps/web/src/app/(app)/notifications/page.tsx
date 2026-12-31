'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  LoadingState,
  PageHeader,
  Pagination,
  PermissionGuard,
} from '@workspace/ui';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../../lib/notifications-api';
import { useAuth } from '../../../providers/auth-provider';

function NotificationsContent() {
  const queryClient = useQueryClient();
  const { activeCompanyId } = useAuth();
  const [page, setPage] = React.useState(1);
  const [unreadOnly, setUnreadOnly] = React.useState(false);

  const query = useQuery({
    queryKey: ['notifications-list', activeCompanyId, page, unreadOnly],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listNotifications({
        page,
        limit: 20,
        unreadOnly: unreadOnly ? 'true' : undefined,
      } as never),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['notifications-list'] });
    await queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
    await queryClient.invalidateQueries({ queryKey: ['notifications-bell-list'] });
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: refresh,
  });

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: refresh,
  });

  const items = query.data?.data ?? [];
  const meta = query.data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Stay up to date with order, delivery, billing, and account activity."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant={unreadOnly ? 'primary' : 'outline'}
              size="sm"
              onClick={() => {
                setUnreadOnly((v) => !v);
                setPage(1);
              }}
            >
              {unreadOnly ? 'Unread only' : 'Show unread only'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              Mark all read
            </Button>
          </div>
        }
      />

      {query.isLoading ? (
        <LoadingState rows={4} label="Loading notifications..." />
      ) : items.length === 0 ? (
        <EmptyState
          title="All caught up"
          description="You have no notifications matching the current filter."
        />
      ) : (
        <>
          <div className="space-y-3">
            {items.map((item) => (
              <Card key={item.id} className={item.readAt ? 'opacity-80' : 'border-primary/40'}>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.title}</span>
                      <Badge
                        variant={
                          item.type === 'ERROR'
                            ? 'danger'
                            : item.type === 'WARNING'
                              ? 'warning'
                              : item.type === 'SUCCESS'
                                ? 'success'
                                : 'info'
                        }
                      >
                        {item.type}
                      </Badge>
                      {!item.readAt ? <Badge variant="primary">Unread</Badge> : null}
                    </div>
                    <p className="text-sm text-muted-foreground">{item.message}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {item.linkHref ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={item.linkHref}>Open</Link>
                      </Button>
                    ) : null}
                    {!item.readAt ? (
                      <Button
                        size="sm"
                        disabled={markReadMutation.isPending}
                        onClick={() => markReadMutation.mutate(item.id)}
                      >
                        Mark read
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {meta && meta.totalPages > 1 ? (
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              onPageChange={setPage}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

export default function NotificationsPage() {
  const { permissions } = useAuth();
  return (
    <PermissionGuard
      userPermissions={permissions}
      required="notifications.notification.view"
      fallback={
        <EmptyState
          title="Access restricted"
          description="You do not have permission to view notifications."
        />
      }
    >
      <NotificationsContent />
    </PermissionGuard>
  );
}
