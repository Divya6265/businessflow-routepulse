'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoneyDisplay, type ProductVariantSummary } from '@workspace/shared';
import {
  Badge,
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
  deleteProduct,
  getProduct,
  listCategories,
  setDefaultVariant,
} from '../../../../../lib/businessflow-api';
import { ProductFormDialog } from '../../../../../modules/businessflow/catalog/product-form-dialog';
import {
  DeleteVariantDialog,
  VariantFormDialog,
} from '../../../../../modules/businessflow/catalog/variant-dialogs';
import { useAuth } from '../../../../../providers/auth-provider';

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>();
  const productId = params.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const { toast } = useToast();

  const [editProductOpen, setEditProductOpen] = React.useState(false);
  const [deleteProductOpen, setDeleteProductOpen] = React.useState(false);
  const [variantDialogOpen, setVariantDialogOpen] = React.useState(false);
  const [editingVariant, setEditingVariant] = React.useState<ProductVariantSummary | null>(null);
  const [deletingVariant, setDeletingVariant] = React.useState<ProductVariantSummary | null>(null);

  const productQuery = useQuery({
    queryKey: ['bf-product', productId],
    enabled: Boolean(activeCompanyId && productId),
    queryFn: () => getProduct(productId),
  });

  const categoriesQuery = useQuery({
    queryKey: ['bf-categories', activeCompanyId, 'all-options'],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listCategories({ page: 1, limit: 100 }),
  });

  const setDefaultMutation = useMutation({
    mutationFn: (variantId: string) => setDefaultVariant(productId, { variantId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-product', productId] });
      void queryClient.invalidateQueries({ queryKey: ['bf-products'] });
      toast({ title: 'Default variant updated', variant: 'success' });
    },
    onError: (err) => {
      toast({
        title: 'Unable to update default variant',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  const deleteProductMutation = useMutation({
    mutationFn: () => deleteProduct(productId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-products'] });
      toast({ title: 'Product deleted', variant: 'success' });
      router.push('/businessflow/products');
    },
    onError: (err) => {
      toast({
        title: 'Unable to delete product',
        description: err instanceof Error ? err.message : 'Request failed.',
        variant: 'danger',
      });
    },
  });

  if (productQuery.isLoading || !activeCompanyId) {
    return <LoadingState rows={5} label="Loading product details..." />;
  }

  if (productQuery.isError || !productQuery.data) {
    return (
      <ErrorState
        message={
          productQuery.error instanceof Error
            ? productQuery.error.message
            : 'Failed to load product.'
        }
        onRetry={() => void productQuery.refetch()}
      />
    );
  }

  const product = productQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={product.name}
        description={product.description ?? 'No description provided.'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/businessflow/products">Back to products</Link>
            </Button>
            <PermissionGuard userPermissions={permissions} required="products.product.update">
              <Button variant="outline" size="sm" onClick={() => setEditProductOpen(true)}>
                Edit Product
              </Button>
            </PermissionGuard>
            <PermissionGuard userPermissions={permissions} required="products.product.delete">
              <Button variant="danger" size="sm" onClick={() => setDeleteProductOpen(true)}>
                Delete
              </Button>
            </PermissionGuard>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription>Category</CardDescription>
            <CardTitle className="text-base">{product.categoryName ?? 'Uncategorized'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Type</CardDescription>
            <CardTitle className="text-base">{product.productType}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Structure</CardDescription>
            <CardTitle className="text-base">
              {product.hasVariants ? `${product.variants.length} Variants` : 'Simple'}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Status</CardDescription>
            <CardContent className="p-0 pt-1">
              <StatusBadge status={product.status} />
            </CardContent>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle>Variants</CardTitle>
            <CardDescription>
              Exactly one active variant must remain marked as default.
            </CardDescription>
          </div>
          {product.hasVariants ? (
            <PermissionGuard userPermissions={permissions} required="products.product.update">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingVariant(null);
                  setVariantDialogOpen(true);
                }}
              >
                + Add Variant
              </Button>
            </PermissionGuard>
          ) : null}
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Selling Price</TableHead>
                <TableHead>Cost Price</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {product.variants.map((variant) => (
                <TableRow key={variant.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-text-primary">{variant.name}</span>
                      {variant.isDefault ? <Badge variant="primary">Default</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{variant.sku}</TableCell>
                  <TableCell>{formatMoneyDisplay(variant.sellingPrice)}</TableCell>
                  <TableCell>{formatMoneyDisplay(variant.costPrice)}</TableCell>
                  <TableCell>
                    <StatusBadge status={variant.status} />
                  </TableCell>
                  <TableCell>
                    <PermissionGuard
                      userPermissions={permissions}
                      required="products.product.update"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {product.hasVariants && !variant.isDefault && variant.status === 'ACTIVE' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={setDefaultMutation.isPending}
                            onClick={() => setDefaultMutation.mutate(variant.id)}
                          >
                            Set as Default
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingVariant(variant);
                            setVariantDialogOpen(true);
                          }}
                        >
                          Edit
                        </Button>
                        {product.hasVariants ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeletingVariant(variant)}
                          >
                            Delete
                          </Button>
                        ) : null}
                      </div>
                    </PermissionGuard>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <ProductFormDialog
        open={editProductOpen}
        onOpenChange={setEditProductOpen}
        product={product}
        categories={categoriesQuery.data?.data ?? []}
      />

      <VariantFormDialog
        open={variantDialogOpen}
        onOpenChange={setVariantDialogOpen}
        productId={product.id}
        variant={editingVariant}
        allVariants={product.variants}
      />

      <DeleteVariantDialog
        open={Boolean(deletingVariant)}
        onOpenChange={(open) => {
          if (!open) setDeletingVariant(null);
        }}
        productId={product.id}
        variant={deletingVariant}
        allVariants={product.variants}
      />

      <ConfirmationDialog
        open={deleteProductOpen}
        onOpenChange={setDeleteProductOpen}
        title="Delete product?"
        description={`"${product.name}" and its variants will be soft-deleted. Historical order snapshots remain preserved.`}
        confirmLabel="Delete product"
        variant="danger"
        isLoading={deleteProductMutation.isPending}
        onConfirm={() => deleteProductMutation.mutate()}
      />
    </div>
  );
}
