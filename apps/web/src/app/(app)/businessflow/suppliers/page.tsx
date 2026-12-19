'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SupplierSummary } from '@workspace/shared';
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
import { deleteSupplier, listSuppliers } from '../../../../lib/businessflow-api';
import { PartnerDialog } from '../../../../modules/businessflow/partners/partner-dialog';
import { useAuth } from '../../../../providers/auth-provider';

export default function SuppliersPage() {
  const { activeCompanyId, permissions } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [page, setPage] = React.useState(1);
  const [sortBy, setSortBy] = React.useState<'name' | 'created_at'>('name');
  const [order, setOrder] = React.useState<'asc' | 'desc'>('asc');

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingSupplier, setEditingSupplier] = React.useState<SupplierSummary | null>(null);
  const [deletingSupplier, setDeletingSupplier] = React.useState<SupplierSummary | null>(null);

  const query = useQuery({
    queryKey: ['bf-suppliers', activeCompanyId, page, search, statusFilter, sortBy, order],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listSuppliers({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        sortBy,
        order,
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteSupplier(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-suppliers'] });
      toast({ title: 'Supplier deactivated', variant: 'success' });
      setDeletingSupplier(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to deactivate supplier',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const columns: DataTableColumn<SupplierSummary>[] = [
    {
      key: 'name',
      header: 'Supplier',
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
      key: 'address',
      header: 'Address',
      render: (row) => (
        <span className="block max-w-xs truncate text-text-secondary">{row.address ?? '—'}</span>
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
          <PermissionGuard userPermissions={permissions} required="suppliers.supplier.update">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingSupplier(row);
                setDialogOpen(true);
              }}
            >
              Edit
            </Button>
          </PermissionGuard>
          <PermissionGuard userPermissions={permissions} required="suppliers.supplier.delete">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeletingSupplier(row)}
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
        title="Suppliers"
        description="Manage vendor records for purchase orders and goods receiving."
        actions={
          <PermissionGuard userPermissions={permissions} required="suppliers.supplier.create">
            <Button
              type="button"
              onClick={() => {
                setEditingSupplier(null);
                setDialogOpen(true);
              }}
            >
              + New Supplier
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
          placeholder="Search suppliers..."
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
              : 'Failed to load suppliers.'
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
            title="No suppliers found"
            description="Add a supplier to begin creating purchase orders."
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
        mode="supplier"
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        partner={editingSupplier}
      />

      <ConfirmationDialog
        open={Boolean(deletingSupplier)}
        onOpenChange={(open) => {
          if (!open) setDeletingSupplier(null);
        }}
        title="Deactivate supplier?"
        description={`"${deletingSupplier?.name ?? ''}" will be soft-deleted. Historical purchase orders referencing this supplier remain preserved.`}
        confirmLabel="Deactivate supplier"
        variant="danger"
        isLoading={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingSupplier) {
            deleteMutation.mutate(deletingSupplier.id);
          }
        }}
      />
    </div>
  );
}
