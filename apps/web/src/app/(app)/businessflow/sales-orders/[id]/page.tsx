'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoneyDisplay } from '@workspace/shared';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmationDialog,
  ErrorState,
  LoadingState,
  PageHeader,
  PermissionGuard,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@workspace/ui';
import {
  cancelSalesOrder,
  confirmSalesOrder,
  getSalesOrder,
} from '../../../../../lib/businessflow-api';
import { listInvoices } from '../../../../../lib/finance-api';
import { listDeliveries } from '../../../../../lib/routepulse-api';
import { SalesOrderFormDialog } from '../../../../../modules/businessflow/orders/sales-order-form-dialog';
import { useAuth } from '../../../../../providers/auth-provider';

const DELIVERY_ELIGIBLE_STATUSES = new Set([
  'CONFIRMED',
  'PROCESSING',
  'PARTIALLY_DELIVERED',
]);

const INVOICE_ELIGIBLE_STATUSES = new Set([
  'CONFIRMED',
  'PROCESSING',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
]);

export default function SalesOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const soId = params.id;
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const { toast } = useToast();

  const [editOpen, setEditOpen] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [confirmError, setConfirmError] = React.useState<string | null>(null);
  // Dialog-scoped stable Idempotency-Key reused across retries until success.
  const [confirmIdempotencyKey, setConfirmIdempotencyKey] = React.useState(() =>
    crypto.randomUUID(),
  );

  const soQuery = useQuery({
    queryKey: ['bf-sales-order', soId],
    enabled: Boolean(activeCompanyId && soId),
    queryFn: () => getSalesOrder(soId),
  });

  const canViewDeliveries = permissions.includes('routepulse.delivery.view');

  const deliveriesQuery = useQuery({
    queryKey: ['rp-deliveries', { salesOrderId: soId }],
    enabled: Boolean(activeCompanyId && soId && canViewDeliveries),
    queryFn: () => listDeliveries({ salesOrderId: soId, limit: 50 }),
  });

  const canViewInvoices = permissions.includes('finance.invoice.view');

  const invoicesQuery = useQuery({
    queryKey: ['fin-invoices', { salesOrderId: soId }],
    enabled: Boolean(activeCompanyId && soId && canViewInvoices),
    queryFn: () => listInvoices({ salesOrderId: soId, limit: 50 }),
  });

  const openConfirmDialog = () => {
    setConfirmError(null);
    setConfirmIdempotencyKey(crypto.randomUUID());
    setConfirmOpen(true);
  };

  const confirmMutation = useMutation({
    mutationFn: () => confirmSalesOrder(soId, confirmIdempotencyKey),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-order', soId] });
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-stock-movements'] });
      toast({ title: 'Sales order confirmed and stock reserved', variant: 'success' });
      setConfirmError(null);
      setConfirmOpen(false);
      setConfirmIdempotencyKey(crypto.randomUUID());
    },
    onError: (err) => {
      setConfirmError(err instanceof Error ? err.message : 'Unable to confirm sales order.');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelSalesOrder(soId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-order', soId] });
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-stock-movements'] });
      toast({ title: 'Sales order cancelled', variant: 'success' });
      setCancelOpen(false);
    },
    onError: (err) => {
      toast({
        title: 'Unable to cancel order',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  if (soQuery.isLoading || !activeCompanyId) {
    return <LoadingState rows={5} label="Loading sales order..." />;
  }

  if (soQuery.isError || !soQuery.data) {
    return (
      <ErrorState
        message={
          soQuery.error instanceof Error ? soQuery.error.message : 'Failed to load sales order.'
        }
        onRetry={() => void soQuery.refetch()}
      />
    );
  }

  const order = soQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Sales Order ${order.orderNumber}`}
        description={`Customer: ${order.customerName} • Warehouse: ${order.warehouseName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/businessflow/sales-orders">Back to list</Link>
            </Button>
            {order.status === 'DRAFT' ? (
              <>
                <PermissionGuard userPermissions={permissions} required="sales.order.update">
                  <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                    Edit Draft
                  </Button>
                </PermissionGuard>
                <PermissionGuard userPermissions={permissions} required="sales.order.approve">
                  <Button size="sm" onClick={openConfirmDialog}>
                    Confirm Order
                  </Button>
                </PermissionGuard>
              </>
            ) : null}
            {order.status === 'DRAFT' || order.status === 'CONFIRMED' ? (
              <PermissionGuard userPermissions={permissions} required="sales.order.cancel">
                <Button variant="danger" size="sm" onClick={() => setCancelOpen(true)}>
                  Cancel Order
                </Button>
              </PermissionGuard>
            ) : null}
          </div>
        }
      />

      {confirmError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
        >
          {confirmError}
        </div>
      ) : null}

      {order.status === 'CONFIRMED' ? (
        <div className="rounded-[var(--radius-input)] border border-info/30 bg-info/10 p-3 text-sm text-text-primary">
          This order is confirmed and stock is reserved in <strong>{order.warehouseName}</strong>.
          Confirmed orders are immutable; cancel and recreate to change line items.
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Status</CardDescription>
            <CardContent className="p-0 pt-1">
              <StatusBadge status={order.status} />
            </CardContent>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Warehouse</CardDescription>
            <CardTitle className="text-base">{order.warehouseName}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Order Date</CardDescription>
            <CardTitle className="text-base">{order.orderDate}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Order Total</CardDescription>
            <CardTitle className="text-base">{formatMoneyDisplay(order.totalAmount)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Line Item Snapshots</CardTitle>
            <CardDescription>
              Historical pricing, SKUs, and totals preserved at order creation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Qty</TableHead>
                  <TableHead>Unit Price</TableHead>
                  <TableHead>Discount</TableHead>
                  <TableHead>Tax</TableHead>
                  <TableHead>Line Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {order.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <p className="font-medium text-text-primary">{item.productNameSnapshot}</p>
                      <p className="text-xs text-text-secondary">{item.variantNameSnapshot}</p>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{item.skuSnapshot}</TableCell>
                    <TableCell>{item.quantity}</TableCell>
                    <TableCell>{formatMoneyDisplay(item.unitPrice)}</TableCell>
                    <TableCell>{formatMoneyDisplay(item.discountAmount)}</TableCell>
                    <TableCell>{formatMoneyDisplay(item.taxAmount)}</TableCell>
                    <TableCell className="font-medium">
                      {formatMoneyDisplay(item.totalAmount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <div className="ml-auto max-w-xs space-y-1 border-t border-border pt-3 text-sm">
              <div className="flex justify-between">
                <span className="text-text-secondary">Subtotal</span>
                <span>{formatMoneyDisplay(order.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Discount</span>
                <span>{formatMoneyDisplay(order.discountAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Tax</span>
                <span>{formatMoneyDisplay(order.taxAmount)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-1 font-semibold text-text-primary">
                <span>Total</span>
                <span>{formatMoneyDisplay(order.totalAmount)}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Fulfillment &amp; Deliveries</CardTitle>
                <CardDescription>
                  RoutePulse deliveries linked to this sales order.
                </CardDescription>
              </div>
              {DELIVERY_ELIGIBLE_STATUSES.has(order.status) ? (
                <PermissionGuard userPermissions={permissions} required="routepulse.delivery.create">
                  <Button asChild size="sm">
                    <Link href={`/routepulse/deliveries?salesOrderId=${order.id}`}>
                      Create Delivery
                    </Link>
                  </Button>
                </PermissionGuard>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {!canViewDeliveries ? (
              <p className="text-sm text-text-secondary">
                You do not have permission to view RoutePulse deliveries.
              </p>
            ) : deliveriesQuery.isLoading ? (
              <LoadingState rows={2} label="Loading linked deliveries..." />
            ) : deliveriesQuery.isError ? (
              <ErrorState
                message={
                  deliveriesQuery.error instanceof Error
                    ? deliveriesQuery.error.message
                    : 'Failed to load linked deliveries.'
                }
                onRetry={() => void deliveriesQuery.refetch()}
              />
            ) : deliveriesQuery.data && deliveriesQuery.data.data.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Delivery #</TableHead>
                    <TableHead>Delivery Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {deliveriesQuery.data.data.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>
                        <Link
                          href={`/routepulse/deliveries/${d.id}`}
                          className="font-mono text-xs font-medium text-primary hover:underline"
                        >
                          {d.deliveryNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{d.deliveryDate}</TableCell>
                      <TableCell>
                        <StatusBadge status={d.status} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/routepulse/deliveries/${d.id}`}>View</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-text-secondary">
                {DELIVERY_ELIGIBLE_STATUSES.has(order.status)
                  ? 'No deliveries scheduled yet. Create a delivery to begin fulfillment for this order.'
                  : 'No deliveries linked to this sales order.'}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Invoices &amp; Billing</CardTitle>
                <CardDescription>
                  Finance invoices linked to this sales order.
                </CardDescription>
              </div>
              {INVOICE_ELIGIBLE_STATUSES.has(order.status) ? (
                <PermissionGuard userPermissions={permissions} required="finance.invoice.create">
                  <Button asChild size="sm">
                    <Link href={`/finance/invoices?salesOrderId=${order.id}`}>
                      Create Invoice
                    </Link>
                  </Button>
                </PermissionGuard>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {!canViewInvoices ? (
              <p className="text-sm text-text-secondary">
                You do not have permission to view Finance invoices.
              </p>
            ) : invoicesQuery.isLoading ? (
              <LoadingState rows={2} label="Loading linked invoices..." />
            ) : invoicesQuery.isError ? (
              <ErrorState
                message={
                  invoicesQuery.error instanceof Error
                    ? invoicesQuery.error.message
                    : 'Failed to load linked invoices.'
                }
                onRetry={() => void invoicesQuery.refetch()}
              />
            ) : invoicesQuery.data && invoicesQuery.data.data.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Issue Date</TableHead>
                    <TableHead>Due Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead>Balance Due</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoicesQuery.data.data.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell>
                        <Link
                          href={`/finance/invoices/${inv.id}`}
                          className="font-mono text-xs font-medium text-primary hover:underline"
                        >
                          {inv.invoiceNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{inv.issueDate}</TableCell>
                      <TableCell>{inv.dueDate}</TableCell>
                      <TableCell>
                        <StatusBadge status={inv.effectiveStatus} />
                      </TableCell>
                      <TableCell>{formatMoneyDisplay(inv.totalAmount)}</TableCell>
                      <TableCell>{formatMoneyDisplay(inv.amountDue)}</TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/finance/invoices/${inv.id}`}>View</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-text-secondary">
                {INVOICE_ELIGIBLE_STATUSES.has(order.status)
                  ? 'No invoices created yet. Create an invoice to bill this sales order.'
                  : 'No invoices linked to this sales order.'}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <SalesOrderFormDialog open={editOpen} onOpenChange={setEditOpen} order={order} />

      <ConfirmationDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          setConfirmOpen(open);
          if (!open && confirmError) {
            setConfirmError(null);
          }
        }}
        title="Confirm sales order?"
        description={`Confirming ${order.orderNumber} atomically reserves stock in ${order.warehouseName}.`}
        confirmLabel="Confirm & Reserve"
        isLoading={confirmMutation.isPending}
        onConfirm={() => confirmMutation.mutate()}
      />

      <ConfirmationDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel sales order?"
        description={
          order.status === 'CONFIRMED'
            ? `Cancelling ${order.orderNumber} will release reserved inventory back to ${order.warehouseName}.`
            : `Cancelling draft order ${order.orderNumber} prevents confirmation.`
        }
        confirmLabel="Cancel order"
        variant="danger"
        isLoading={cancelMutation.isPending}
        onConfirm={() => cancelMutation.mutate()}
      />
    </div>
  );
}
