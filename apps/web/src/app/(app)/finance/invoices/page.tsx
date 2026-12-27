'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  formatMoneyDisplay,
  type InvoiceEffectiveStatus,
  type InvoiceSummary,
} from '@workspace/shared';
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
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
import { listCustomers } from '../../../../lib/businessflow-api';
import { listInvoices } from '../../../../lib/finance-api';
import { CreateInvoiceFromSoDialog } from '../../../../modules/finance/invoices/create-invoice-from-so-dialog';
import { InvoiceFormDialog } from '../../../../modules/finance/invoices/invoice-form-dialog';
import { useAuth } from '../../../../providers/auth-provider';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const INVOICE_STATUS_OPTIONS: Array<{ value: 'ALL' | InvoiceEffectiveStatus; label: string }> = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'ISSUED', label: 'Issued' },
  { value: 'PARTIALLY_PAID', label: 'Partially Paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'VOID', label: 'Void' },
];

function InvoicesListContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawSalesOrderId = searchParams.get('salesOrderId');
  const initialSalesOrderIdParam =
    rawSalesOrderId && UUID_REGEX.test(rawSalesOrderId) ? rawSalesOrderId : undefined;

  const { activeCompanyId, permissions } = useAuth();
  const canView = permissions.includes('finance.invoice.view');
  const canCreate = permissions.includes('finance.invoice.create');
  const canViewCustomers = permissions.includes('customers.customer.view');
  const canViewSalesOrders = permissions.includes('sales.order.view');

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | InvoiceEffectiveStatus>('ALL');
  const [customerFilter, setCustomerFilter] = React.useState<string>('ALL');
  const [page, setPage] = React.useState(1);
  const [createStandaloneOpen, setCreateStandaloneOpen] = React.useState(false);
  const [createFromSoOpen, setCreateFromSoOpen] = React.useState(false);
  const [activeFromSoId, setActiveFromSoId] = React.useState<string | undefined>(undefined);

  const autoOpenedParamRef = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (
      initialSalesOrderIdParam &&
      canView &&
      canCreate &&
      autoOpenedParamRef.current !== initialSalesOrderIdParam
    ) {
      autoOpenedParamRef.current = initialSalesOrderIdParam;
      setActiveFromSoId(initialSalesOrderIdParam);
      setCreateFromSoOpen(true);
    }
  }, [initialSalesOrderIdParam, canView, canCreate]);

  const customersQuery = useQuery({
    queryKey: ['bf-customers', activeCompanyId, 'invoice-filter-options'],
    enabled: Boolean(activeCompanyId && canView && canViewCustomers),
    queryFn: () => listCustomers({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const customerOptions = React.useMemo(
    () => [
      { value: 'ALL', label: 'All customers' },
      ...(customersQuery.data?.data ?? []).map((customer) => ({
        value: customer.id,
        label: customer.name,
      })),
    ],
    [customersQuery.data],
  );

  const invoicesQuery = useQuery({
    queryKey: ['finance-invoices', activeCompanyId, page, search, statusFilter, customerFilter],
    enabled: Boolean(activeCompanyId && canView),
    queryFn: () =>
      listInvoices({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        customerId: customerFilter === 'ALL' ? undefined : customerFilter,
      }),
  });

  const columns: DataTableColumn<InvoiceSummary>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice #',
      render: (row) => (
        <Link
          href={`/finance/invoices/${row.id}`}
          className="font-mono text-sm font-medium text-primary hover:underline"
        >
          {row.invoiceNumber}
        </Link>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (row) => (
        <span className="text-sm text-text-primary">{row.customerNameSnapshot}</span>
      ),
    },
    {
      key: 'salesOrder',
      header: 'Sales Order #',
      render: (row) => {
        if (!row.salesOrderId || !row.salesOrderNumber) {
          return <span className="text-sm text-text-secondary">—</span>;
        }
        return canViewSalesOrders ? (
          <Link
            href={`/businessflow/sales-orders/${row.salesOrderId}`}
            className="font-mono text-xs font-medium text-primary hover:underline"
          >
            {row.salesOrderNumber}
          </Link>
        ) : (
          <span className="font-mono text-xs text-text-secondary">{row.salesOrderNumber}</span>
        );
      },
    },
    {
      key: 'issueDate',
      header: 'Issue Date',
      render: (row) => row.issueDate,
    },
    {
      key: 'dueDate',
      header: 'Due Date',
      render: (row) => (
        <span className={row.isOverdue ? 'font-medium text-danger' : undefined}>{row.dueDate}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.effectiveStatus} />,
    },
    {
      key: 'totalAmount',
      header: 'Total',
      render: (row) => formatMoneyDisplay(row.totalAmount),
    },
    {
      key: 'amountDue',
      header: 'Balance Due',
      render: (row) => (
        <span className={row.isOverdue ? 'font-semibold text-danger' : 'font-medium'}>
          {formatMoneyDisplay(row.amountDue)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      render: (row) => (
        <Button asChild variant="outline" size="sm">
          <Link href={`/finance/invoices/${row.id}`}>View</Link>
        </Button>
      ),
    },
  ];

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Invoices"
          description="Manage customer invoices, sales order billing, overdue tracking, and payments."
        />
        <ErrorState
          title="Restricted access"
          message="You do not have permission to view finance invoices."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices"
        description="Manage customer invoices, sales order billing, overdue tracking, and payments."
        actions={
          <PermissionGuard userPermissions={permissions} required="finance.invoice.create">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setActiveFromSoId(undefined);
                  setCreateFromSoOpen(true);
                }}
              >
                Create from Sales Order
              </Button>
              <Button type="button" onClick={() => setCreateStandaloneOpen(true)}>
                New Invoice
              </Button>
            </div>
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
          placeholder="Search invoice #, SO #, or customer..."
          className="w-full sm:w-80"
        />
        <SelectInput
          aria-label="Filter by status"
          value={statusFilter}
          onValueChange={(val) => {
            setStatusFilter(val as 'ALL' | InvoiceEffectiveStatus);
            setPage(1);
          }}
          options={INVOICE_STATUS_OPTIONS}
          className="w-full sm:w-48"
        />
        {canViewCustomers ? (
          <SelectInput
            aria-label="Filter by customer"
            value={customerFilter}
            onValueChange={(val) => {
              setCustomerFilter(val);
              setPage(1);
            }}
            options={customerOptions}
            className="w-full sm:w-56"
          />
        ) : null}
      </FilterPanel>

      <DataTable
        columns={columns}
        data={invoicesQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={invoicesQuery.isLoading || !activeCompanyId}
        error={
          invoicesQuery.isError
            ? invoicesQuery.error instanceof Error
              ? invoicesQuery.error.message
              : 'Failed to load invoices.'
            : null
        }
        onRetry={() => void invoicesQuery.refetch()}
        emptyState={
          <EmptyState
            title="No invoices found"
            description="Create a standalone invoice or generate one from an eligible sales order."
          />
        }
      />

      {invoicesQuery.data?.meta ? (
        <Pagination
          page={invoicesQuery.data.meta.page}
          totalPages={invoicesQuery.data.meta.totalPages}
          total={invoicesQuery.data.meta.total}
          limit={invoicesQuery.data.meta.limit}
          onPageChange={setPage}
        />
      ) : null}

      <InvoiceFormDialog
        open={createStandaloneOpen}
        onOpenChange={setCreateStandaloneOpen}
        onCreated={(invoice) => router.push(`/finance/invoices/${invoice.id}`)}
      />

      <CreateInvoiceFromSoDialog
        open={createFromSoOpen}
        onOpenChange={(open) => {
          setCreateFromSoOpen(open);
          if (!open) {
            setActiveFromSoId(undefined);
          }
        }}
        initialSalesOrderId={activeFromSoId}
        onCreated={(invoice) => router.push(`/finance/invoices/${invoice.id}`)}
      />
    </div>
  );
}

export default function FinanceInvoicesPage() {
  return (
    <React.Suspense fallback={<LoadingState rows={5} label="Loading invoices..." />}>
      <InvoicesListContent />
    </React.Suspense>
  );
}
