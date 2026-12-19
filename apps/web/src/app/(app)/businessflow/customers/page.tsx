'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CustomerSummary } from '@workspace/shared';
import {
  Button,
  ConfirmationDialog,
  DataTable,
  EmptyState,
  FilterPanel,
  PageHeader,
  Pagination,
  PermissionGuard,
  SearchInput,
  SelectInput,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '@workspace/ui';
import { deleteCustomer, listCustomers } from '../../../../lib/businessflow-api';
import { PartnerDialog } from '../../../../modules/businessflow/partners/partner-dialog';
import { useAuth } from '../../../../providers/auth-provider';

export default function CustomersPage() {
  const { activeCompanyId, permissions } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [page, setPage] = React.useState(1);
  const [sortBy, setSortBy] = React.useState<'name' | 'created_at'>('name');
  const [order, setOrder] = React.useState<'asc' | 'desc'>('asc');

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingCustomer, setEditingCustomer] = React.useState<CustomerSummary | null>(null);
  const [deletingCustomer, setDeletingCustomer] = React.useState<CustomerSummary | null>(null);

  const query = useQuery({
    queryKey: ['bf-customers', activeCompanyId, page, search, statusFilter, sortBy, order],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listCustomers({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        sortBy,
        order,
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCustomer(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-customers'] });
      toast({ title: 'Customer deactivated', variant: 'success' });
      setDeletingCustomer(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to deactivate customer',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const columns: DataTableColumn<CustomerSummary>[] = [
    {
      key: 'name',
      header: 'Customer',
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">{row.name}</p>
          <p className="text-xs text-text-secondary">{row.email ?? 'No email'}</p>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Phone',
      render: (row) => row.phone ?? '—',
    },
    {
      key: 'shipping',
      header: 'Shipping Address',
      render: (row) => (
        <span className="block max-w-xs truncate text-text-secondary">
          {row.shippingAddress ?? '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-2">
          <PermissionGuard userPermissions={permissions} required="customers.customer.update">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingCustomer(row);
                setDialogOpen(true);
              }}
            >
              Edit
            </Button>
          </PermissionGuard>
          <PermissionGuard userPermissions={permissions} required="customers.customer.delete">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeletingCustomer(row)}
            >
              Delete
            </Button>
          </PermissionGuard>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Manage customer profiles for sales orders and deliveries."
        actions={
          <PermissionGuard userPermissions={permissions} required="customers.customer.create">
            <Button
              type="button"
              onClick={() => {
                setEditingCustomer(null);
                setDialogOpen(true);
              }}
            >
              + New Customer
            </Button>
          </PermissionGuard>
        }
      />

      <FilterPanel
        hasActiveFilters={Boolean(search || statusFilter !== 'ALL')}
        onReset={() => {
          setSearch('');
          setStatusFilter('ALL');
          setPage(1);
        }}
      >
        <SearchInput
          value={search}
          onChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          placeholder="Search customers..."
          className="w-full sm:w-72"
        />
        <SelectInput
          aria-label="Filter by status"
          value={statusFilter}
          onValueChange={(value) => {
            setStatusFilter(value as 'ALL' | 'ACTIVE' | 'INACTIVE');
            setPage(1);
          }}
          options={[
            { value: 'ALL', label: 'All statuses' },
            { value: 'ACTIVE', label: 'Active' },
            { value: 'INACTIVE', label: 'Inactive' },
          ]}
          className="w-full sm:w-44"
        />
      </FilterPanel>

      <DataTable
        columns={columns}
        data={query.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={query.isLoading || !activeCompanyId}
        error={
          query.isError
            ? query.error instanceof Error
              ? query.error.message
              : 'Failed to load customers.'
            : null
        }
        onRetry={() => void query.refetch()}
        sortBy={sortBy}
        order={order}
        onSortChange={(nextCol, nextOrder) => {
          setSortBy(nextCol === 'created_at' ? 'created_at' : 'name');
          setOrder(nextOrder);
          setPage(1);
        }}
        emptyState={
          <EmptyState
            title="No customers found"
            description="Add a customer to begin creating sales orders."
          />
        }
      />

      {query.data?.meta ? (
        <Pagination
          page={query.data.meta.page}
          totalPages={query.data.meta.totalPages}
          total={query.data.meta.total}
          limit={query.data.meta.limit}
          onPageChange={setPage}
        />
      ) : null}

      <PartnerDialog
        mode="customer"
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        partner={editingCustomer}
      />

      <ConfirmationDialog
        open={Boolean(deletingCustomer)}
        onOpenChange={(open) => {
          if (!open) setDeletingCustomer(null);
        }}
        title="Deactivate customer?"
        description={`"${deletingCustomer?.name ?? ''}" will be soft-deleted. Historical sales orders referencing this customer remain preserved.`}
        confirmLabel="Deactivate customer"
        variant="danger"
        isLoading={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingCustomer) {
            deleteMutation.mutate(deletingCustomer.id);
          }
        }}
      />
    </div>
  );
}
