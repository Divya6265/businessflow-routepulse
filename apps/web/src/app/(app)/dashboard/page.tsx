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
  hasRequiredPermissions,
} from '@workspace/ui';
import { apiRequestPaginated } from '../../../lib/api-client';
import {
  formatAggregateMoneyDisplay,
  getBusinessFlowDashboard,
  getRoutePulseDashboard,
} from '../../../lib/dashboard-api';
import { useAuth } from '../../../providers/auth-provider';

function formatDriverVehicle(driverName: string | null, vehicleRegistration: string | null): string {
  const parts = [driverName, vehicleRegistration].filter(
    (part): part is string => Boolean(part && part.trim().length > 0),
  );
  return parts.length > 0 ? parts.join(' · ') : 'Unassigned';
}

export default function DashboardPage() {
  const { activeCompanyId, activeCompany, memberships, permissions, switchCompany } = useAuth();

  const canViewAudit = permissions.includes('audit.log.view');
  const canViewBusinessFlow = permissions.includes('reports.businessflow.view');
  const canViewRoutePulse = permissions.includes('routepulse.report.view');
  const canViewSalesOrders = permissions.includes('sales.order.view');

  const hasBusinessFlowShortcuts = hasRequiredPermissions(
    permissions,
    ['products.product.view', 'inventory.warehouse.view', 'purchases.order.view', 'sales.order.view'],
    'any',
  );
  const hasRoutePulseShortcuts = hasRequiredPermissions(
    permissions,
    ['routepulse.driver.view', 'routepulse.vehicle.view', 'routepulse.delivery.view'],
    'any',
  );

  const businessFlowQuery = useQuery({
    queryKey: ['dashboard-businessflow', activeCompanyId],
    enabled: Boolean(activeCompanyId && canViewBusinessFlow),
    queryFn: () => getBusinessFlowDashboard(),
  });

  const routePulseQuery = useQuery({
    queryKey: ['dashboard-routepulse', activeCompanyId],
    enabled: Boolean(activeCompanyId && canViewRoutePulse),
    queryFn: () => getRoutePulseDashboard(),
  });

  const auditQuery = useQuery({
    queryKey: ['dashboard-recent-audit', activeCompanyId],
    enabled: Boolean(activeCompanyId && canViewAudit),
    queryFn: () =>
      apiRequestPaginated<AuditLogItem>(
        `/companies/${activeCompanyId}/audit-logs?page=1&limit=5`,
      ),
  });

  const bfData = businessFlowQuery.data;
  const rpData = routePulseQuery.data;
  const pendingOrFailedDeliveries = rpData
    ? rpData.deliveriesByStatus.PENDING +
      rpData.deliveriesByStatus.ASSIGNED +
      rpData.deliveriesByStatus.FAILED
    : 0;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Operational Dashboard"
        description={
          activeCompany
            ? `Active workspace: ${activeCompany.companyName} (${activeCompany.companySlug})`
            : 'Manage your company, team access, and live operations.'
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
          <CardContent className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate text-text-secondary">{activeCompany?.companySlug}</span>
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
            <div className="flex items-center justify-between gap-2">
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
            {!hasBusinessFlowShortcuts ? (
              <p className="text-sm text-text-secondary">
                No BusinessFlow shortcuts assigned to your role.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>RoutePulse Delivery Ops</CardTitle>
              <Badge variant="success">Active</Badge>
            </div>
            <CardDescription>
              Drivers, vehicles, delivery allocation from sales orders, assignments, and proof of
              delivery.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <PermissionGuard
              userPermissions={permissions}
              required={['routepulse.driver.view', 'routepulse.vehicle.view']}
              mode="any"
            >
              <Button asChild variant="outline" size="sm">
                <Link href="/routepulse/fleet">Fleet</Link>
              </Button>
            </PermissionGuard>
            <PermissionGuard userPermissions={permissions} required="routepulse.delivery.view">
              <Button asChild variant="outline" size="sm">
                <Link href="/routepulse/deliveries">Deliveries</Link>
              </Button>
            </PermissionGuard>
            {!hasRoutePulseShortcuts ? (
              <p className="text-sm text-text-secondary">
                No RoutePulse shortcuts assigned to your role.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {canViewBusinessFlow ? (
        <section aria-labelledby="businessflow-kpis-heading" className="space-y-4">
          <div className="space-y-1">
            <h2 id="businessflow-kpis-heading" className="text-lg font-semibold text-text-primary">
              BusinessFlow KPIs
            </h2>
            <p className="text-sm text-text-secondary">
              Live catalog, inventory valuation, low-stock alerts, and sales order activity.
            </p>
          </div>

          {businessFlowQuery.isLoading ? (
            <LoadingState rows={4} label="Loading BusinessFlow KPIs..." />
          ) : businessFlowQuery.isError ? (
            <ErrorState
              title="Unable to load BusinessFlow KPIs"
              message={
                businessFlowQuery.error instanceof Error
                  ? businessFlowQuery.error.message
                  : 'Failed to load BusinessFlow dashboard metrics.'
              }
              onRetry={() => void businessFlowQuery.refetch()}
            />
          ) : bfData ? (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader>
                    <CardDescription>Active Products</CardDescription>
                    <CardTitle className="text-2xl font-semibold tabular-nums">
                      {bfData.activeProducts}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-text-secondary">
                    {bfData.totalProducts} total
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardDescription>Inventory Value</CardDescription>
                    <CardTitle className="text-2xl font-semibold tabular-nums">
                      ${formatAggregateMoneyDisplay(bfData.inventoryValue)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-text-secondary">
                    {bfData.totalOnHandUnits} on hand · {bfData.totalReservedUnits} reserved
                  </CardContent>
                </Card>

                <Card className={bfData.lowStockCount > 0 ? 'border-warning/40' : undefined}>
                  <CardHeader>
                    <CardDescription>Low-Stock Alerts</CardDescription>
                    <CardTitle
                      className={`text-2xl font-semibold tabular-nums ${
                        bfData.lowStockCount > 0 ? 'text-warning' : 'text-text-primary'
                      }`}
                    >
                      {bfData.lowStockCount}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-text-secondary">
                    Available ≤ {bfData.lowStockThreshold} units
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardDescription>Confirmed Sales Value</CardDescription>
                    <CardTitle className="text-2xl font-semibold tabular-nums">
                      ${formatAggregateMoneyDisplay(bfData.confirmedSalesValue)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-text-secondary">
                    {bfData.pendingPurchasesCount} pending PO
                    {bfData.pendingPurchasesCount === 1 ? '' : 's'}
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div className="space-y-1">
                      <CardTitle>Low-Stock Alerts</CardTitle>
                      <CardDescription>
                        Active variants with available stock ≤ {bfData.lowStockThreshold} units.
                      </CardDescription>
                    </div>
                    <PermissionGuard
                      userPermissions={permissions}
                      required={['inventory.warehouse.view', 'inventory.stock.view']}
                      mode="any"
                    >
                      <Button asChild variant="outline" size="sm">
                        <Link href="/businessflow/inventory">View inventory</Link>
                      </Button>
                    </PermissionGuard>
                  </CardHeader>
                  <CardContent>
                    {bfData.lowStockItems.length === 0 ? (
                      <EmptyState
                        title="Stock levels healthy"
                        description="No variants are currently at or below the low-stock threshold."
                      />
                    ) : (
                      <ul className="divide-y divide-border text-sm">
                        {bfData.lowStockItems.map((item) => {
                          const isOutOfStock = item.quantityAvailable <= 0;
                          return (
                            <li key={item.inventoryId} className="py-3 first:pt-0 last:pb-0">
                              <Link
                                href="/businessflow/inventory"
                                className="flex flex-wrap items-start justify-between gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <p className="font-medium text-text-primary hover:underline">
                                    {item.productName} — {item.variantName}
                                  </p>
                                  <p className="text-xs text-text-secondary">
                                    {item.sku} · {item.warehouseCode}
                                  </p>
                                  <p className="text-xs text-text-secondary tabular-nums">
                                    On hand: {item.quantityOnHand} · Reserved:{' '}
                                    {item.quantityReserved} · Available: {item.quantityAvailable}
                                  </p>
                                </div>
                                <Badge variant={isOutOfStock ? 'danger' : 'warning'}>
                                  {isOutOfStock ? 'Out of Stock' : 'Low Stock'}
                                </Badge>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div className="space-y-1">
                      <CardTitle>Recent Sales Orders</CardTitle>
                      <CardDescription>Latest sales orders in this workspace.</CardDescription>
                    </div>
                    <PermissionGuard userPermissions={permissions} required="sales.order.view">
                      <Button asChild variant="outline" size="sm">
                        <Link href="/businessflow/sales-orders">View orders</Link>
                      </Button>
                    </PermissionGuard>
                  </CardHeader>
                  <CardContent>
                    {bfData.recentSalesOrders.length === 0 ? (
                      <EmptyState
                        title="No recent sales orders"
                        description="Sales orders will appear here once created."
                      />
                    ) : (
                      <ul className="divide-y divide-border text-sm">
                        {bfData.recentSalesOrders.map((order) => (
                          <li
                            key={order.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <Link
                                href={`/businessflow/sales-orders/${order.id}`}
                                className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-sm"
                              >
                                {order.orderNumber}
                              </Link>
                              <p className="text-xs text-text-secondary">
                                {order.customerName} · {order.orderDate}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <StatusBadge status={order.status} />
                              <span className="font-medium text-text-primary tabular-nums">
                                ${formatAggregateMoneyDisplay(order.totalAmount)}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {canViewRoutePulse ? (
        <section aria-labelledby="routepulse-kpis-heading" className="space-y-4">
          <div className="space-y-1">
            <h2 id="routepulse-kpis-heading" className="text-lg font-semibold text-text-primary">
              RoutePulse KPIs
            </h2>
            <p className="text-sm text-text-secondary">
              Live delivery performance, fleet readiness, and action queues.
            </p>
          </div>

          {routePulseQuery.isLoading ? (
            <LoadingState rows={4} label="Loading RoutePulse KPIs..." />
          ) : routePulseQuery.isError ? (
            <ErrorState
              title="Unable to load RoutePulse KPIs"
              message={
                routePulseQuery.error instanceof Error
                  ? routePulseQuery.error.message
                  : 'Failed to load RoutePulse dashboard metrics.'
              }
              onRetry={() => void routePulseQuery.refetch()}
            />
          ) : rpData ? (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card>
                  <CardHeader>
                    <CardDescription>Total Deliveries</CardDescription>
                    <CardTitle className="text-2xl font-semibold tabular-nums">
                      {rpData.totalDeliveries}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-text-secondary">
                    {rpData.deliveriesByStatus.IN_TRANSIT} in transit
                  </CardContent>
                </Card>

                <Card
                  className={
                    rpData.deliveriesByStatus.FAILED > 0
                      ? 'border-danger/40'
                      : pendingOrFailedDeliveries > 0
                        ? 'border-warning/40'
                        : undefined
                  }
                >
                  <CardHeader>
                    <CardDescription>Pending / Failed</CardDescription>
                    <CardTitle
                      className={`text-2xl font-semibold tabular-nums ${
                        rpData.deliveriesByStatus.FAILED > 0
                          ? 'text-danger'
                          : pendingOrFailedDeliveries > 0
                            ? 'text-warning'
                            : 'text-text-primary'
                      }`}
                    >
                      {pendingOrFailedDeliveries}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-text-secondary">
                    {rpData.deliveriesByStatus.PENDING} pending ·{' '}
                    {rpData.deliveriesByStatus.ASSIGNED} assigned ·{' '}
                    {rpData.deliveriesByStatus.FAILED} failed
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardDescription>Completion Rate</CardDescription>
                    <CardTitle className="text-2xl font-semibold tabular-nums">
                      {rpData.completionRatePercent !== null
                        ? `${rpData.completionRatePercent}%`
                        : '—'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-text-secondary">
                    {rpData.deliveriesByStatus.DELIVERED} delivered
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardDescription>Fleet Ready</CardDescription>
                    <CardTitle className="text-2xl font-semibold tabular-nums">
                      {rpData.availableDrivers} / {rpData.activeDrivers}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-text-secondary">
                    {rpData.activeVehicles} active vehicles · {rpData.vehiclesInTransit} in transit
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div className="space-y-1">
                      <CardTitle>Deliveries Requiring Action</CardTitle>
                      <CardDescription>
                        Pending, assigned, or failed deliveries needing follow-up.
                      </CardDescription>
                    </div>
                    <PermissionGuard
                      userPermissions={permissions}
                      required="routepulse.delivery.view"
                    >
                      <Button asChild variant="outline" size="sm">
                        <Link href="/routepulse/deliveries">View deliveries</Link>
                      </Button>
                    </PermissionGuard>
                  </CardHeader>
                  <CardContent>
                    {rpData.actionNeededDeliveries.length === 0 ? (
                      <EmptyState
                        title="No deliveries need action"
                        description="All active deliveries are progressing smoothly."
                      />
                    ) : (
                      <ul className="divide-y divide-border text-sm">
                        {rpData.actionNeededDeliveries.map((delivery) => (
                          <li
                            key={delivery.id}
                            className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <Link
                                href={`/routepulse/deliveries/${delivery.id}`}
                                className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-sm"
                              >
                                {delivery.deliveryNumber}
                              </Link>
                              <p className="text-xs text-text-secondary">
                                {delivery.customerName} ·{' '}
                                {formatDriverVehicle(
                                  delivery.driverName,
                                  delivery.vehicleRegistration,
                                )}
                              </p>
                              {delivery.status === 'FAILED' && delivery.failureReason ? (
                                <p className="text-xs text-danger">{delivery.failureReason}</p>
                              ) : null}
                            </div>
                            <StatusBadge status={delivery.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div className="space-y-1">
                      <CardTitle>Recent Deliveries</CardTitle>
                      <CardDescription>Latest delivery updates in this workspace.</CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {rpData.recentDeliveries.length === 0 ? (
                      <EmptyState
                        title="No recent deliveries"
                        description="Deliveries created from sales orders will appear here."
                      />
                    ) : (
                      <ul className="divide-y divide-border text-sm">
                        {rpData.recentDeliveries.map((delivery) => (
                          <li
                            key={delivery.id}
                            className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  href={`/routepulse/deliveries/${delivery.id}`}
                                  className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-sm"
                                >
                                  {delivery.deliveryNumber}
                                </Link>
                                <span className="text-xs text-text-secondary">·</span>
                                {canViewSalesOrders ? (
                                  <Link
                                    href={`/businessflow/sales-orders/${delivery.salesOrderId}`}
                                    className="text-xs font-medium text-text-secondary hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-sm"
                                  >
                                    {delivery.salesOrderNumber}
                                  </Link>
                                ) : (
                                  <span className="text-xs text-text-secondary">
                                    {delivery.salesOrderNumber}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-text-secondary">
                                {delivery.customerName} ·{' '}
                                {formatDriverVehicle(
                                  delivery.driverName,
                                  delivery.vehicleRegistration,
                                )}{' '}
                                · {delivery.deliveryDate}
                              </p>
                            </div>
                            <StatusBadge status={delivery.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <PermissionGuard userPermissions={permissions} required="audit.log.view">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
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
