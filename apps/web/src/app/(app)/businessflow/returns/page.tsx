'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMoneyDisplay,
  RETURN_ELIGIBLE_SO_STATUSES,
  type ReturnReason,
  type ReturnStatus,
  type SalesReturnSummary,
} from '@workspace/shared';
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FilterPanel,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  SelectInput,
  StatusBadge,
  Textarea,
  type DataTableColumn,
} from '@workspace/ui';
import {
  createSalesReturn,
  getSalesOrder,
  listSalesOrders,
  listSalesReturns,
} from '../../../../lib/businessflow-api';
import { useAuth } from '../../../../providers/auth-provider';

const RETURN_STATUS_OPTIONS: Array<{ value: 'ALL' | ReturnStatus; label: string }> = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'REQUESTED', label: 'Requested' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'RECEIVED', label: 'Received' },
  { value: 'REFUNDED', label: 'Refunded' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const RETURN_REASON_OPTIONS: Array<{ value: ReturnReason; label: string }> = [
  { value: 'DAMAGED', label: 'Damaged in transit' },
  { value: 'DEFECTIVE', label: 'Defective product' },
  { value: 'WRONG_ITEM', label: 'Wrong item sent' },
  { value: 'CHANGED_MIND', label: 'Changed mind' },
  { value: 'OTHER', label: 'Other' },
];

const ELIGIBLE_SO_SET = new Set<string>(RETURN_ELIGIBLE_SO_STATUSES);

function ReturnsListContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const canCreate = permissions.includes('sales.return.create');
  const canViewOrders = permissions.includes('sales.order.view');

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | ReturnStatus>('ALL');
  const [page, setPage] = React.useState(1);
  const [createOpen, setCreateOpen] = React.useState(false);

  const [salesOrderId, setSalesOrderId] = React.useState('');
  const [reason, setReason] = React.useState<ReturnReason>('DAMAGED');
  const [notes, setNotes] = React.useState('');
  const [selectedQty, setSelectedQty] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const idempotencyKeyRef = React.useRef('');

  const returnsQuery = useQuery({
    queryKey: ['bf-returns', activeCompanyId, page, search, statusFilter],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listSalesReturns({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
      }),
  });

  const ordersQuery = useQuery({
    queryKey: ['bf-sales-orders', activeCompanyId, 'return-eligible'],
    enabled: Boolean(activeCompanyId && createOpen && canViewOrders),
    queryFn: () => listSalesOrders({ page: 1, limit: 100 }),
  });

  const eligibleOrders = React.useMemo(
    () => (ordersQuery.data?.data ?? []).filter((o) => ELIGIBLE_SO_SET.has(o.status)),
    [ordersQuery.data],
  );

  const orderDetailQuery = useQuery({
    queryKey: ['bf-sales-order', salesOrderId],
    enabled: Boolean(activeCompanyId && createOpen && salesOrderId),
    queryFn: () => getSalesOrder(salesOrderId),
  });

  const createMutation = useMutation({
    mutationFn: (items: Array<{ salesOrderItemId: string; quantity: number; restock: boolean }>) =>
      createSalesReturn(
        {
          salesOrderId,
          reason,
          notes: notes.trim() || null,
          items,
        },
        idempotencyKeyRef.current || undefined,
      ),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['bf-returns'] });
      setCreateOpen(false);
      setSalesOrderId('');
      setNotes('');
      setSelectedQty({});
      setFormError(null);
      router.push(`/businessflow/returns/${created.id}`);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Failed to create return request.');
    },
  });

  const openCreateDialog = () => {
    idempotencyKeyRef.current =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `rma-${Date.now()}`;
    setFormError(null);
    setCreateOpen(true);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!salesOrderId) {
      setFormError('Select an eligible sales order.');
      return;
    }
    const items = Object.entries(selectedQty)
      .map(([salesOrderItemId, raw]) => ({
        salesOrderItemId,
        quantity: Number(raw),
        restock: true,
      }))
      .filter((item) => Number.isInteger(item.quantity) && item.quantity > 0);

    if (items.length === 0) {
      setFormError('Enter a return quantity of at least 1 for one item.');
      return;
    }
    setFormError(null);
    createMutation.mutate(items);
  };

  const columns: DataTableColumn<SalesReturnSummary>[] = [
    {
      key: 'returnNumber',
      header: 'RMA #',
      render: (row) => (
        <Link
          href={`/businessflow/returns/${row.id}`}
          className="font-mono text-sm font-medium text-primary hover:underline"
        >
          {row.returnNumber}
        </Link>
      ),
    },
    {
      key: 'salesOrderNumber',
      header: 'Sales Order',
      render: (row) => (
        <Link
          href={`/businessflow/sales-orders/${row.salesOrderId}`}
          className="font-mono text-sm hover:underline"
        >
          {row.salesOrderNumber}
        </Link>
      ),
    },
    {
      key: 'customerName',
      header: 'Customer',
      render: (row) => row.customerName,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => row.reason.replace(/_/g, ' '),
    },
    {
      key: 'refundAmount',
      header: 'Refund Value',
      render: (row) => <span className="font-mono">${formatMoneyDisplay(row.refundAmount)}</span>,
    },
  ];

  const items = returnsQuery.data?.data ?? [];
  const meta = returnsQuery.data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Returns (RMA)"
        description="Manage customer return requests, warehouse restocking, and refunds."
        actions={
          canCreate && canViewOrders ? (
            <Button onClick={openCreateDialog}>New Return</Button>
          ) : undefined
        }
      />

      <FilterPanel>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <SearchInput
              placeholder="Search RMA # or refund reference..."
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
            />
          </div>
          <div className="w-full sm:w-48">
            <SelectInput
              aria-label="Filter by status"
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value as 'ALL' | ReturnStatus);
                setPage(1);
              }}
              options={RETURN_STATUS_OPTIONS}
            />
          </div>
        </div>
      </FilterPanel>

      {returnsQuery.isLoading ? (
        <LoadingState rows={5} label="Loading returns..." />
      ) : returnsQuery.isError ? (
        <EmptyState
          title="Could not load returns"
          description="Please check your connection and try again."
          action={<Button onClick={() => returnsQuery.refetch()}>Retry</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No returns yet"
          description="Create a return authorization from a delivered or partially delivered sales order."
          action={
            canCreate && canViewOrders ? (
              <Button onClick={openCreateDialog}>New Return</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <DataTable columns={columns} data={items} rowKey={(row) => row.id} />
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

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Return Request (RMA)</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError ? (
              <p className="text-sm text-destructive" role="alert">
                {formError}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="rma-so" className="text-sm font-medium">
                Sales Order
              </label>
              <SelectInput
                id="rma-so"
                value={salesOrderId}
                onValueChange={(val) => {
                  setSalesOrderId(val);
                  setSelectedQty({});
                }}
                options={[
                  { value: '', label: 'Select delivered sales order...' },
                  ...eligibleOrders.map((o) => ({
                    value: o.id,
                    label: `${o.orderNumber} — ${o.customerName} (${o.status})`,
                  })),
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="rma-reason" className="text-sm font-medium">
                Reason
              </label>
              <SelectInput
                id="rma-reason"
                value={reason}
                onValueChange={(val) => setReason(val as ReturnReason)}
                options={RETURN_REASON_OPTIONS}
              />
            </div>

            {orderDetailQuery.data ? (
              <div className="space-y-2 rounded-md border p-3">
                <p className="text-xs font-medium text-muted-foreground">Items to return</p>
                {orderDetailQuery.data.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{item.productNameSnapshot}</div>
                      <div className="text-xs text-muted-foreground">
                        {item.skuSnapshot} • Ordered: {item.quantity}
                      </div>
                    </div>
                    <Input
                      type="number"
                      min={0}
                      max={item.quantity}
                      className="w-24"
                      aria-label={`Return qty for ${item.skuSnapshot}`}
                      value={selectedQty[item.id] ?? ''}
                      onChange={(e) =>
                        setSelectedQty((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="rma-notes" className="text-sm font-medium">
                Notes (optional)
              </label>
              <Textarea
                id="rma-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Condition details or customer notes..."
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create Return'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ReturnsPage() {
  const { permissions } = useAuth();
  return (
    <PermissionGuard
      userPermissions={permissions}
      required="sales.return.view"
      fallback={
        <EmptyState
          title="Access restricted"
          description="You do not have permission to view customer returns."
        />
      }
    >
      <ReturnsListContent />
    </PermissionGuard>
  );
}
