'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoneyDisplay, type ProductSummary } from '@workspace/shared';
import {
  Badge,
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
import { deleteProduct, listCategories, listProducts } from '../../../../lib/businessflow-api';
import { ProductFormDialog } from '../../../../modules/businessflow/catalog/product-form-dialog';
import { useAuth } from '../../../../providers/auth-provider';

export default function ProductsPage() {
  const { activeCompanyId, permissions } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [search, setSearch] = React.useState('');
  const [categoryFilter, setCategoryFilter] = React.useState('ALL');
  const [statusFilter, setStatusFilter] = React.useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [page, setPage] = React.useState(1);
  const [sortBy, setSortBy] = React.useState<'name' | 'created_at'>('created_at');
  const [order, setOrder] = React.useState<'asc' | 'desc'>('desc');

  const [createOpen, setCreateOpen] = React.useState(false);
  const [deletingProduct, setDeletingProduct] = React.useState<ProductSummary | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['bf-categories', activeCompanyId, 'all-options'],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listCategories({ page: 1, limit: 100 }),
  });

  const productsQuery = useQuery({
    queryKey: [
      'bf-products',
      activeCompanyId,
      page,
      search,
      categoryFilter,
      statusFilter,
      sortBy,
      order,
    ],
    enabled: Boolean(activeCompanyId),
    queryFn: () =>
      listProducts({
        page,
        limit: 20,
        search: search.trim() || undefined,
        categoryId: categoryFilter === 'ALL' ? undefined : categoryFilter,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        sortBy,
        order,
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteProduct(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-products'] });
      toast({ title: 'Product deleted', variant: 'success' });
      setDeletingProduct(null);
    },
    onError: (err) => {
      toast({
        title: 'Unable to delete product',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const columns: DataTableColumn<ProductSummary>[] = [
    {
      key: 'name',
      header: 'Product',
      sortable: true,
      render: (row) => (
        <div>
          <Link
            href={`/businessflow/products/${row.id}`}
            className="font-medium text-text-primary hover:text-primary"
          >
            {row.name}
          </Link>
          <p className="text-xs text-text-secondary">SKU: {row.defaultVariant?.sku ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => row.categoryName ?? 'Uncategorized',
    },
    {
      key: 'variants',
      header: 'Variants',
      render: (row) =>
        row.hasVariants ? (
          <Badge variant="neutral">
            {row.variants.length} variant{row.variants.length === 1 ? '' : 's'}
          </Badge>
        ) : (
          <Badge variant="neutral">Simple</Badge>
        ),
    },
    {
      key: 'price',
      header: 'Default Price',
      render: (row) =>
        row.defaultVariant ? formatMoneyDisplay(row.defaultVariant.sellingPrice) : '—',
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
          <Button asChild variant="outline" size="sm">
            <Link href={`/businessflow/products/${row.id}`}>View details</Link>
          </Button>
          <PermissionGuard userPermissions={permissions} required="products.product.delete">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDeletingProduct(row)}
            >
              Delete
            </Button>
          </PermissionGuard>
        </div>
      ),
    },
  ];

  const categoryOptions = React.useMemo(
    () => [
      { value: 'ALL', label: 'All categories' },
      ...(categoriesQuery.data?.data ?? []).map((c) => ({ value: c.id, label: c.name })),
    ],
    [categoriesQuery.data],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products & Variants"
        description="Manage simple and multi-variant products with atomic default variant enforcement."
        actions={
          <PermissionGuard userPermissions={permissions} required="products.product.create">
            <Button type="button" onClick={() => setCreateOpen(true)}>
              + New Product
            </Button>
          </PermissionGuard>
        }
      />

      <FilterPanel
        hasActiveFilters={Boolean(search || categoryFilter !== 'ALL' || statusFilter !== 'ALL')}
        onReset={() => {
          setSearch('');
          setCategoryFilter('ALL');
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
          placeholder="Search product or SKU..."
          className="w-full sm:w-72"
        />
        <SelectInput
          aria-label="Filter by category"
          value={categoryFilter}
          onValueChange={(value) => {
            setCategoryFilter(value);
            setPage(1);
          }}
          options={categoryOptions}
          className="w-full sm:w-52"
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
        data={productsQuery.data?.data ?? []}
        rowKey={(row) => row.id}
        isLoading={productsQuery.isLoading || !activeCompanyId}
        error={
          productsQuery.isError
            ? productsQuery.error instanceof Error
              ? productsQuery.error.message
              : 'Failed to load products.'
            : null
        }
        onRetry={() => void productsQuery.refetch()}
        sortBy={sortBy}
        order={order}
        onSortChange={(nextCol, nextOrder) => {
          setSortBy(nextCol === 'name' ? 'name' : 'created_at');
          setOrder(nextOrder);
          setPage(1);
        }}
        emptyState={
          <EmptyState
            title="No products found"
            description="Create a product to start tracking inventory and orders."
          />
        }
      />

      {productsQuery.data?.meta ? (
        <Pagination
          page={productsQuery.data.meta.page}
          totalPages={productsQuery.data.meta.totalPages}
          total={productsQuery.data.meta.total}
          limit={productsQuery.data.meta.limit}
          onPageChange={setPage}
        />
      ) : null}

      <ProductFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        categories={categoriesQuery.data?.data ?? []}
      />

      <ConfirmationDialog
        open={Boolean(deletingProduct)}
        onOpenChange={(open) => {
          if (!open) setDeletingProduct(null);
        }}
        title="Delete product?"
        description={`"${deletingProduct?.name ?? ''}" and its variants will be soft-deleted. Historical order snapshots remain preserved.`}
        confirmLabel="Delete product"
        variant="danger"
        isLoading={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingProduct) {
            deleteMutation.mutate(deletingProduct.id);
          }
        }}
      />
    </div>
  );
}
