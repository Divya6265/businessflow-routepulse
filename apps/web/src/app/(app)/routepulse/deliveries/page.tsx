'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { DeliveryStatus, DeliverySummary } from '@workspace/shared';
import {
  Button,
  DataTable,
  EmptyState,
  FilterPanel,
  LoadingState,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  SelectInput,
  StatusBadge,
  type DataTableColumn,
} from '@workspace/ui';
import { listDeliveries } from '../../../../lib/routepulse-api';
import { CreateDeliveryDialog } from '../../../../modules/routepulse/deliveries/create-delivery-dialog';
import { useAuth } from '../../../../providers/auth-provider';

const DELIVERY_STATUS_OPTIONS: Array<{ value: 'ALL' | DeliveryStatus; label: string }> = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'ASSIGNED', label: 'Assigned' },
  { value: 'IN_TRANSIT', label: 'In Transit' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

function DeliveriesListContent() {
  const searchParams = useSearchParams();
  const initialSalesOrderIdParam = searchParams.get('salesOrderId') ?? undefined;
  const { activeCompanyId, permissions } = useAuth();
  const canCreate = permissions.includes('routepulse.delivery.create');

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | DeliveryStatus>('ALL');
  const [page, setPage] = React.useState(1);
  const [createOpen, setCreateOpen] = React.useState(false);

  const autoOpenedParamRef = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (
      initialSalesOrderIdParam &&
      canCreate &&
      autoOpenedParamRef.current !== initialSalesOrderIdParam
    ) {
      autoOpenedParamRef.current = initialSalesOrderIdParam;
      setCreateOpen(true);
    }
  }, [initialSalesOrderIdParam, canCreate]);

  const deliveriesQuery = useQuery({
    queryKey: ['rp-deliveries', activeCompanyId, page, search, statusFilter],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listDeliveries({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
      }),
  });

  const columns: DataTableColumn<DeliverySummary>[] = [
    {
      key: 'deliveryNumber',
      header: 'Delivery #',
      render: (row) => (
        <Link
          href={`/routepulse/deliveries/${row.id}`}
          className="font-mono text-sm font-medium text-primary hover:underline"
        >
          {row.deliveryNumber}
        </Link>
      ),
    },
    {
      key: 'salesOrder',
      header: 'Sales Order',
      render: (row) => (
        <div>
          <Link
            href={`/businessflow/sales-orders/${row.salesOrderId}`}
            className="font-mono text-xs font-medium text-primary hover:underline"
          >
            {row.salesOrderNumber}
          </Link>
          <p className="text-xs text-text-secondary">{row.customerName}</p>
        </div>
      ),
    },
    {
      key: 'recipient',
      header: 'Recipient',
      render: (row) => (
        <div>
          <p className="text-sm text-text-primary">{row.recipientName || '—'}</p>
          {row.recipientPhone ? (
            <p className="text-xs text-text-secondary">{row.recipientPhone}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'deliveryDate',
      header: 'Delivery Date',
      render: (row) => row.deliveryDate,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'assignment',
      header: 'Driver / Vehicle',
      render: (row) =>
        row.currentDriverName || row.currentVehicleRegistrationNumber ? (
          <div>
            <p className="text-sm text-text-primary">{row.currentDriverName ?? 'Unassigned'}</p>
            <p className="font-mono text-xs text-text-secondary">
              {row.currentVehicleRegistrationNumber ?? '—'}
            </p>
          </div>
        ) : (
          <span className="text-sm text-text-secondary">Unassigned</span>
        ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <Button asChild variant="outline" size="sm">
          <Link href={`/routepulse/deliveries/${row.id}`}>View</Link>
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Deliveries"
        description="Schedule deliveries from eligible sales orders, assign drivers and vehicles, and track proof of delivery."
        actions={
          <PermissionGuard userPermissions={permissions} required="routepulse.delivery.create">
            <Button type="button" onClick={() => setCreateOpen(true)}>
              + Create Delivery
            </Button>
          </PermissionGuard>
        }
      />

      <FilterPanel>
        <SearchInput
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder="Search delivery #, SO #, customer, or recipient..."
          className="w-full sm:w-80"
        />
        <SelectInput
          aria-label="Filter by status"
          value={statusFilter}
          onValueChange={(val) => {
            setStatusFilter(val as 'ALL' | DeliveryStatus);
            setPage(1);
          }}
          options={DELIVERY_STATUS_OPTIONS}
          className="w-full sm:w-48"
        />
      </FilterPanel>

      <DataTable
        columns={columns}
        data={deliveriesQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={deliveriesQuery.isLoading || !activeCompanyId}
        error={
          deliveriesQuery.isError
            ? deliveriesQuery.error instanceof Error
              ? deliveriesQuery.error.message
              : 'Failed to load deliveries.'
            : null
        }
        onRetry={() => void deliveriesQuery.refetch()}
        emptyState={
          <EmptyState
            title="No deliveries found"
            description="Create a delivery from a confirmed, processing, or partially delivered sales order."
          />
        }
      />

      {deliveriesQuery.data?.meta ? (
        <Pagination
          page={deliveriesQuery.data.meta.page}
          totalPages={deliveriesQuery.data.meta.totalPages}
          total={deliveriesQuery.data.meta.total}
          limit={deliveriesQuery.data.meta.limit}
          onPageChange={setPage}
        />
      ) : null}

      <CreateDeliveryDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        initialSalesOrderId={initialSalesOrderIdParam}
      />
    </div>
  );
}

export default function DeliveriesPage() {
  return (
    <React.Suspense fallback={<LoadingState rows={5} label="Loading deliveries..." />}>
      <DeliveriesListContent />
    </React.Suspense>
  );
}
