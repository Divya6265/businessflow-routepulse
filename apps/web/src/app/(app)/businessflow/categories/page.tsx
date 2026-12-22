'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CategorySummary } from '@workspace/shared';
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
import { deleteCategory, listCategories } from '../../../../lib/businessflow-api';
import { CategoryDialog } from '../../../../modules/businessflow/catalog/category-dialog';
import { useAuth } from '../../../../providers/auth-provider';

export default function CategoriesPage() {
  const { activeCompanyId, permissions } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [page, setPage] = React.useState(1);
  const [sortBy, setSortBy] = React.useState<'name' | 'created_at'>('name');
  const [order, setOrder] = React.useState<'asc' | 'desc'>('asc');

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingCategory, setEditingCategory] = React.useState<CategorySummary | null>(null);
  const [deletingCategory, setDeletingCategory] = React.useState<CategorySummary | null>(null);

  const listQuery = useQuery({
    queryKey: ['bf-categories', activeCompanyId, page, search, statusFilter, sortBy, order],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listCategories({
        page,
        limit: 20,
        search: search.trim() || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        sortBy,
        order,
      }),
  });

  const allCategoriesQuery = useQuery({
    queryKey: ['bf-categories', activeCompanyId, 'all-options'],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listCategories({ page: 1, limit: 100 }),
  });

  const categoryNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const c of allCategoriesQuery.data?.data ?? []) {
      map.set(c.id, c.name);
    }
    return map;
  }, [allCategoriesQuery.data]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCategory(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-categories'] });
      toast({ title: 'Category deleted', variant: 'success' });
      setDeletingCategory(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to delete category',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const columns: DataTableColumn<CategorySummary>[] = [
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-medium text-text-primary">{row.name}</p>
          {row.description ? (
            <p className="max-w-xs truncate text-xs text-text-secondary">{row.description}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'parent',
      header: 'Parent Category',
      render: (row) => (row.parentId ? (categoryNameById.get(row.parentId) ?? '—') : 'Root'),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'created_at',
      header: 'Created',
      sortable: true,
      render: (row) => new Date(row.createdAt).toLocaleDateString(),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex items-center gap-2">
          <PermissionGuard userPermissions={permissions} required="products.category.update">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingCategory(row);
                setDialogOpen(true);
              }}
            >
              Edit
            </Button>
          </PermissionGuard>
          <PermissionGuard userPermissions={permissions} required="products.category.delete">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeletingCategory(row)}
            >
              Delete
            </Button>
          </PermissionGuard>
        </div>
      ),
    },
  ];

  const hasFilters = Boolean(search || statusFilter !== 'ALL');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories"
        description="Organize your product catalog with hierarchical categories."
        actions={
          <PermissionGuard userPermissions={permissions} required="products.category.create">
            <Button
              type="button"
              onClick={() => {
                setEditingCategory(null);
                setDialogOpen(true);
              }}
            >
              + New Category
            </Button>
          </PermissionGuard>
        }
      />

      <FilterPanel
        hasActiveFilters={hasFilters}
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
          placeholder="Search categories..."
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
        data={listQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={listQuery.isLoading || !activeCompanyId}
        error={
          listQuery.isError
            ? listQuery.error instanceof Error
              ? listQuery.error.message
              : 'Failed to load categories.'
            : null
        }
        onRetry={() => void listQuery.refetch()}
        sortBy={sortBy}
        order={order}
        onSortChange={(nextCol, nextOrder) => {
          setSortBy(nextCol === 'created_at' ? 'created_at' : 'name');
          setOrder(nextOrder);
          setPage(1);
        }}
        emptyState={
          <EmptyState
            title="No categories found"
            description="Create your first category to group products."
          />
        }
      />

      {listQuery.data?.meta ? (
        <Pagination
          page={listQuery.data.meta.page}
          totalPages={listQuery.data.meta.totalPages}
          total={listQuery.data.meta.total}
          limit={listQuery.data.meta.limit}
          onPageChange={setPage}
        />
      ) : null}

      <CategoryDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        category={editingCategory}
        categories={allCategoriesQuery.data?.data ?? []}
      />

      <ConfirmationDialog
        open={Boolean(deletingCategory)}
        onOpenChange={(open) => {
          if (!open) setDeletingCategory(null);
        }}
        title="Delete category?"
        description={`"${deletingCategory?.name ?? ''}" will be permanently deleted. Categories referenced by child categories or products cannot be deleted.`}
        confirmLabel="Delete category"
        variant="danger"
        isLoading={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingCategory) {
            deleteMutation.mutate(deletingCategory.id);
          }
        }}
      />
    </div>
  );
}
