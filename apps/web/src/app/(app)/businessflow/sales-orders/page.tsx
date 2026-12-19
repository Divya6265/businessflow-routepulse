'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  formatMoneyDisplay,
  type SalesOrderStatus,
  type SalesOrderSummary,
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
import {
  listCustomers,
  listSalesOrders,
  listWarehouses,
} from '../../../../lib/businessflow-api';
import { SalesOrderFormDialog } from '../../../../modules/businessflow/orders/sales-order-form-dialog';
import { useAuth } from '../../../../providers/auth-provider';

export default function SalesOrdersPage() {
  const { activeCompanyId, permissions } = useAuth();
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | SalesOrderStatus>('ALL');
  const [customerFilter, setCustomerFilter] = React.useState('ALL');
  const [warehouseFilter, setWarehouseFilter] = React.useState('ALL');
  const [fromDate, setFromDate] = React.useState('');
  const [toDate, setToDate] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [createOpen, setCreateOpen] = React.useState(false);

  const customersQuery = useQuery({
    queryKey: ['bf-customers', activeCompanyId, 'filter-options'],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listCustomers({ page: 1, limit: 100 }),
  });

  const warehousesQuery = useQuery({
    queryKey: ['bf-warehouses', activeCompanyId, 'filter-options'],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listWarehouses({ page: 1, limit: 100 }),
  });

  const ordersQuery = useQuery({
    queryKey: [
      'bf-sales-orders',
      activeCompanyId,
      page,
      search,
      statusFilter,
      customerFilter,
      warehouseFilter,
      fromDate,
      toDate,
    ],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listSalesOrders({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        customerId: customerFilter === 'ALL' ? undefined : customerFilter,
        warehouseId: warehouseFilter === 'ALL' ? undefined : warehouseFilter,
        from: fromDate || undefined,
        to: toDate || undefined,
      }),
  });

  const columns: DataTableColumn<SalesOrderSummary>[] = [
    {
      key: 'orderNumber',
      header: 'Order #',
      render: (row) => (
        <Link
          href={`/businessflow/sales-orders/${row.id}`}
          className="font-mono text-sm font-medium text-primary hover:underline"
        >
          {row.orderNumber}
        </Link>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (row) => row.customerName,
    },
    {
      key: 'warehouse',
      header: 'Warehouse',
      render: (row) => row.warehouseName,
    },
    {
      key: 'orderDate',
      header: 'Order Date',
      render: (row) => row.orderDate,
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
          <Link href={`/businessflow/sales-orders/${row.id}`}>View</Link>
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Orders"
        description="Create draft customer orders, reserve warehouse inventory on confirm, and prepare for delivery."
        actions={
          <PermissionGuard userPermissions={permissions} required="sales.order.create">
            <Button type="button" onClick={() => setCreateOpen(true)}>
              + New Sales Order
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
            setStatusFilter(val as 'ALL' | SalesOrderStatus);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: 'All statuses' },
            { value: 'DRAFT', label: 'Draft' },
            { value: 'CONFIRMED', label: 'Confirmed' },
            { value: 'PARTIALLY_DELIVERED', label: 'Partially Delivered' },
            { value: 'DELIVERED', label: 'Delivered' },
            { value: 'CANCELLED', label: 'Cancelled' },
          ]}
          className="w-full sm:w-48"
        />
        <SelectInput
          aria-label="Filter by customer"
          value={customerFilter}
          onValueChange={(val) => {
            setCustomerFilter(val);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: 'All customers' },
            ...(customersQuery.data?.data ?? []).map((c) => ({ value: c.id, label: c.name })),
          ]}
          className="w-full sm:w-52"
        />
        <SelectInput
          aria-label="Filter by warehouse"
          value={warehouseFilter}
          onValueChange={(val) => {
            setWarehouseFilter(val);
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: 'All warehouses' },
            ...(warehousesQuery.data?.data ?? []).map((w) => ({
              value: w.id,
              label: `${w.name} (${w.code})`,
            })),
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
              : 'Failed to load sales orders.'
            : null
        }
        onRetry={() => void ordersQuery.refetch()}
        emptyState={
          <EmptyState
            title="No sales orders found"
            description="Create a sales order to reserve stock and fulfill customer demand."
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

      <SalesOrderFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
