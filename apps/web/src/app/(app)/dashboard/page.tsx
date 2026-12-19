'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { AuditLogItem } from '@workspace/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PermissionGuard,
  StatusBadge,
} from '@workspace/ui';
import { apiRequestPaginated } from '../../../lib/api-client';
import { useAuth } from '../../../providers/auth-provider';

export default function DashboardPage() {
  const { activeCompanyId, activeCompany, memberships, permissions, switchCompany } = useAuth();
  const canViewAudit = permissions.includes('audit.log.view');

  const auditQuery = useQuery({
    queryKey: ['dashboard-recent-audit', activeCompanyId],
    enabled: Boolean(activeCompanyId && canViewAudit),
    queryFn: () =>
      apiRequestPaginated<AuditLogItem>(
        `/companies/${activeCompanyId}/audit-logs?page=1&limit=5`,
      ),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Core Platform Dashboard"
        description={
          activeCompany
            ? `Active workspace: ${activeCompany.companyName} (${activeCompany.companySlug})`
            : 'Manage your company, team access, and platform activity.'
        }
        actions={
          <PermissionGuard userPermissions={permissions} required="settings.company.view">
            <Button asChild variant="outline" size="sm">
              <Link href="/company/profile">Company settings</Link>
            </Button>
          </PermissionGuard>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Active Company</CardDescription>
            <CardTitle>{activeCompany?.companyName ?? 'None selected'}</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between text-sm">
            <span className="text-text-secondary">{activeCompany?.companySlug}</span>
            {activeCompany ? <StatusBadge status={activeCompany.companyStatus} /> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Assigned Roles</CardDescription>
            <CardTitle>
              {activeCompany?.roles.map((r) => r.name).join(', ') || 'Unassigned'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-text-secondary">
            {permissions.length} granted RBAC permission{permissions.length === 1 ? '' : 's'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Accessible Companies</CardDescription>
            <CardTitle>{memberships.length}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {memberships.map((m) => (
              <Button
                key={m.companyId}
                type="button"
                size="sm"
                variant={m.companyId === activeCompanyId ? 'primary' : 'outline'}
                onClick={() => {
                  if (m.companyId !== activeCompanyId) {
                    void switchCompany(m.companyId);
                  }
                }}
              >
                {m.companyName}
              </Button>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>BusinessFlow Operations</CardTitle>
              <Badge variant="success">Active</Badge>
            </div>
            <CardDescription>
              Products &amp; variants, warehouses, inventory movements, customers, suppliers,
              purchases, and sales orders.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <PermissionGuard userPermissions={permissions} required="products.product.view">
              <Button asChild variant="outline" size="sm">
                <Link href="/businessflow/products">Products</Link>
              </Button>
            </PermissionGuard>
            <PermissionGuard
              userPermissions={permissions}
              required={['inventory.warehouse.view', 'inventory.stock.view']}
            >
              <Button asChild variant="outline" size="sm">
                <Link href="/businessflow/inventory">Inventory</Link>
              </Button>
            </PermissionGuard>
            <PermissionGuard userPermissions={permissions} required="purchases.order.view">
              <Button asChild variant="outline" size="sm">
                <Link href="/businessflow/purchase-orders">Purchase Orders</Link>
              </Button>
            </PermissionGuard>
            <PermissionGuard userPermissions={permissions} required="sales.order.view">
              <Button asChild variant="outline" size="sm">
                <Link href="/businessflow/sales-orders">Sales Orders</Link>
              </Button>
            </PermissionGuard>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>RoutePulse Delivery Ops</CardTitle>
              <Badge variant="neutral">Phase 3</Badge>
            </div>
            <CardDescription>
              Drivers, vehicles, delivery allocation from sales orders, assignments, and proof of
              delivery.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-text-secondary">
            Scheduled in Phase 3 with transactional outbox sync back to BusinessFlow.
          </CardContent>
        </Card>
      </div>

      <PermissionGuard userPermissions={permissions} required="audit.log.view">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Company Activity</CardTitle>
              <CardDescription>Latest audited actions inside this tenant.</CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/audit-logs">View all logs</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {auditQuery.isLoading ? (
              <LoadingState rows={3} label="Loading recent audit activity..." />
            ) : auditQuery.isError ? (
              <ErrorState
                message={
                  auditQuery.error instanceof Error
                    ? auditQuery.error.message
                    : 'Failed to load audit activity.'
                }
                onRetry={() => void auditQuery.refetch()}
              />
            ) : !auditQuery.data || auditQuery.data.data.length === 0 ? (
              <EmptyState
                title="No recent activity"
                description="Audit events will appear as actions occur in this workspace."
              />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {auditQuery.data.data.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-4 py-2.5">
                    <div>
                      <p className="font-medium text-text-primary">{item.action}</p>
                      <p className="text-xs text-text-secondary">
                        {item.userEmail ?? 'System'} • {item.entityType}
                      </p>
                    </div>
                    <span className="text-xs text-text-secondary">
                      {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </PermissionGuard>
    </div>
  );
}
