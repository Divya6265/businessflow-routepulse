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
  cancelPurchaseOrder,
  confirmPurchaseOrder,
  getPurchaseOrder,
  listWarehouses,
} from '../../../../../lib/businessflow-api';
import { PurchaseOrderFormDialog } from '../../../../../modules/businessflow/orders/purchase-order-form-dialog';
import { ReceivePoDialog } from '../../../../../modules/businessflow/orders/receive-po-dialog';
import { useAuth } from '../../../../../providers/auth-provider';

export default function PurchaseOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const poId = params.id;
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const { toast } = useToast();

  const [editOpen, setEditOpen] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [receiveOpen, setReceiveOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);

  const poQuery = useQuery({
    queryKey: ['bf-purchase-order', poId],
    enabled: Boolean(activeCompanyId && poId),
    queryFn: () => getPurchaseOrder(poId),
  });

  const warehousesQuery = useQuery({
    queryKey: ['bf-warehouses', activeCompanyId],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listWarehouses({ page: 1, limit: 100 }),
  });

  const confirmMutation = useMutation({
    mutationFn: () => confirmPurchaseOrder(poId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-purchase-order', poId] });
      void queryClient.invalidateQueries({ queryKey: ['bf-purchase-orders'] });
      toast({ title: 'Purchase order confirmed', variant: 'success' });
      setConfirmOpen(false);
    },
    onError: (err) => {
      toast({
        title: 'Unable to confirm order',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelPurchaseOrder(poId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-purchase-order', poId] });
      void queryClient.invalidateQueries({ queryKey: ['bf-purchase-orders'] });
      toast({ title: 'Purchase order cancelled', variant: 'success' });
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

  if (poQuery.isLoading || !activeCompanyId) {
    return <LoadingState rows={5} label="Loading purchase order..." />;
  }

  if (poQuery.isError || !poQuery.data) {
    return (
      <ErrorState
        message={
          poQuery.error instanceof Error ? poQuery.error.message : 'Failed to load purchase order.'
        }
        onRetry={() => void poQuery.refetch()}
      />
    );
  }

  const order = poQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Purchase Order ${order.orderNumber}`}
        description={`Supplier: ${order.supplierName} • Order Date: ${order.orderDate}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/businessflow/purchase-orders">Back to list</Link>
            </Button>
            {order.status === 'DRAFT' ? (
              <>
                <PermissionGuard userPermissions={permissions} required="purchases.order.update">
                  <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                    Edit Draft
                  </Button>
                </PermissionGuard>
                <PermissionGuard userPermissions={permissions} required="purchases.order.approve">
                  <Button size="sm" onClick={() => setConfirmOpen(true)}>
                    Confirm Order
                  </Button>
                </PermissionGuard>
              </>
            ) : null}
            {order.status === 'CONFIRMED' || order.status === 'PARTIALLY_RECEIVED' ? (
              <PermissionGuard userPermissions={permissions} required="purchases.order.receive">
                <Button size="sm" onClick={() => setReceiveOpen(true)}>
                  Receive Goods
                </Button>
              </PermissionGuard>
            ) : null}
            {order.status === 'DRAFT' || order.status === 'CONFIRMED' ? (
              <PermissionGuard userPermissions={permissions} required="purchases.order.cancel">
                <Button variant="danger" size="sm" onClick={() => setCancelOpen(true)}>
                  Cancel Order
                </Button>
              </PermissionGuard>
            ) : null}
          </div>
        }
      />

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
            <CardDescription>Default Warehouse</CardDescription>
            <CardTitle className="text-base">{order.defaultWarehouseName ?? 'None'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Expected Date</CardDescription>
            <CardTitle className="text-base">{order.expectedDate ?? '—'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Order Total</CardDescription>
            <CardTitle className="text-base">{formatMoneyDisplay(order.totalAmount)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Order Line Snapshots</CardTitle>
          <CardDescription>
            Product names, SKUs, and costs are preserved at order time.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Ordered</TableHead>
                <TableHead>Received</TableHead>
                <TableHead>Remaining</TableHead>
                <TableHead>Unit Cost</TableHead>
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
                  <TableCell>{item.receivedQuantity}</TableCell>
                  <TableCell className="font-medium">
                    {item.quantity - item.receivedQuantity}
                  </TableCell>
                  <TableCell>{formatMoneyDisplay(item.unitCost)}</TableCell>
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

      <PurchaseOrderFormDialog open={editOpen} onOpenChange={setEditOpen} order={order} />

      <ReceivePoDialog
        open={receiveOpen}
        onOpenChange={setReceiveOpen}
        order={order}
        warehouses={warehousesQuery.data?.data ?? []}
      />

      <ConfirmationDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Confirm purchase order?"
        description={`Confirming ${order.orderNumber} locks line items and enables goods receiving.`}
        confirmLabel="Confirm order"
        isLoading={confirmMutation.isPending}
        onConfirm={() => confirmMutation.mutate()}
      />

      <ConfirmationDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel purchase order?"
        description={`Cancelling ${order.orderNumber} prevents future receipts.`}
        confirmLabel="Cancel order"
        variant="danger"
        isLoading={cancelMutation.isPending}
        onConfirm={() => cancelMutation.mutate()}
      />
    </div>
  );
}
