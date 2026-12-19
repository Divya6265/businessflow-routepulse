'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  formatMoneyDisplay,
  type PurchaseOrderStatus,
  type PurchaseOrderSummary,
} from '@workspace/shared';
import {
  Button,
  DataTable,
  DatePicker,
  EmptyState,
  FilterPanel,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  SelectInput,
  StatusBadge,
  type DataTableColumn,
} from '@workspace/ui';
import { listPurchaseOrders, listSuppliers } from '../../../../lib/businessflow-api';
import { PurchaseOrderFormDialog } from '../../../../modules/businessflow/orders/purchase-order-form-dialog';
import { useAuth } from '../../../../providers/auth-provider';

export default function PurchaseOrdersPage() {
  const { activeCompanyId, permissions } = useAuth();
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | PurchaseOrderStatus>('ALL');
  const [supplierFilter, setSupplierFilter] = React.useState('ALL');
  const [fromDate, setFromDate] = React.useState('');
  const [toDate, setToDate] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [createOpen, setCreateOpen] = React.useState(false);

  const suppliersQuery = useQuery({
    queryKey: ['bf-suppliers', activeCompanyId, 'filter-options'],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listSuppliers({ page: 1, limit: 100 }),
  });

  const ordersQuery = useQuery({
    queryKey: [
      'bf-purchase-orders',
      activeCompanyId,
      page,
      search,
      statusFilter,
      supplierFilter,
      fromDate,
      toDate,
    ],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listPurchaseOrders({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        supplierId: supplierFilter === 'ALL' ? undefined : supplierFilter,
        from: fromDate || undefined,
        to: toDate || undefined,
      }),
  });

  const columns: DataTableColumn<PurchaseOrderSummary>[] = [
    {
      key: 'orderNumber',
      header: 'Order #',
      render: (row) => (
        <Link
          href={`/businessflow/purchase-orders/${row.id}`}
          className="font-mono text-sm font-medium text-primary hover:underline"
        >
          {row.orderNumber}
        </Link>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      render: (row) => row.supplierName,
    },
    {
      key: 'warehouse',
      header: 'Default Warehouse',
      render: (row) => row.defaultWarehouseName ?? '—',
    },
    {
      key: 'orderDate',
      header: 'Order Date',
      render: (row) => row.orderDate,
    },
    {
      key: 'expectedDate',
      header: 'Expected Date',
      render: (row) => row.expectedDate ?? '—',
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'total',
      header: 'Total',
      render: (row) => (
        <span className="font-medium text-text-primary">
          {formatMoneyDisplay(row.totalAmount)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <Button asChild variant="outline" size="sm">
          <Link href={`/businessflow/purchase-orders/${row.id}`}>View</Link>
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Orders"
        description="Manage supplier orders and partial multi-warehouse goods receiving."
        actions={
          <PermissionGuard userPermissions={permissions} required="purchases.order.create">
            <Button type="button" onClick={() => setCreateOpen(true)}>
              + New Purchase Order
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
          placeholder="Search order #..."
          className="w-full sm:w-64"
        />
        <SelectInput
          aria-label="Filter by status"
          value={statusFilter}
          onValueChange={(val) => {
            setStatusFilter(val as 'ALL' | PurchaseOrderStatus);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: 'All statuses' },
            { value: 'DRAFT', label: 'Draft' },
            { value: 'CONFIRMED', label: 'Confirmed' },
            { value: 'PARTIALLY_RECEIVED', label: 'Partially Received' },
            { value: 'RECEIVED', label: 'Received' },
            { value: 'CANCELLED', label: 'Cancelled' },
          ]}
          className="w-full sm:w-48"
        />
        <SelectInput
          aria-label="Filter by supplier"
          value={supplierFilter}
          onValueChange={(val) => {
            setSupplierFilter(val);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: 'All suppliers' },
            ...(suppliersQuery.data?.data ?? []).map((s) => ({ value: s.id, label: s.name })),
          ]}
          className="w-full sm:w-52"
        />
        <DatePicker
          aria-label="From date"
          value={fromDate}
          onChange={(e) => {
            setFromDate(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-40"
        />
        <DatePicker
          aria-label="To date"
          value={toDate}
          onChange={(e) => {
            setToDate(e.target.value);
            setPage(1);
          }}
          className="w-full sm:w-40"
        />
      </FilterPanel>

      <DataTable
        columns={columns}
        data={ordersQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={ordersQuery.isLoading || !activeCompanyId}
        error={
          ordersQuery.isError
            ? ordersQuery.error instanceof Error
              ? ordersQuery.error.message
              : 'Failed to load purchase orders.'
            : null
        }
        onRetry={() => void ordersQuery.refetch()}
        emptyState={
          <EmptyState
            title="No purchase orders found"
            description="Create a purchase order to replenish warehouse stock."
          />
        }
      />

      {ordersQuery.data?.meta ? (
        <Pagination
          page={ordersQuery.data.meta.page}
          totalPages={ordersQuery.data.meta.totalPages}
          total={ordersQuery.data.meta.total}
          limit={ordersQuery.data.meta.limit}
          onPageChange={setPage}
        />
      ) : null}

      <PurchaseOrderFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
