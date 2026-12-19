'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CreateVariantSchema,
  type CreateVariantInput,
  type ProductVariantSummary,
} from '@workspace/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  SelectInput,
  useToast,
} from '@workspace/ui';
import { Controller, useForm, type Resolver } from 'react-hook-form';
import {
  createVariant,
  deleteVariant,
  updateVariant,
} from '../../../lib/businessflow-api';

interface VariantFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productId: string;
  variant?: ProductVariantSummary | null;
  allVariants: ProductVariantSummary[];
}

export function VariantFormDialog({
  open,
  onOpenChange,
  productId,
  variant,
  allVariants,
}: VariantFormDialogProps) {
  const isEditing = Boolean(variant);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [replacementDefaultVariantId, setReplacementDefaultVariantId] = React.useState<string>('');
  const wasOpenRef = React.useRef(false);

  const form = useForm<CreateVariantInput>({
    resolver: zodResolver(CreateVariantSchema) as Resolver<CreateVariantInput>,
    defaultValues: {
      name: '',
      sku: '',
      barcode: '',
      sellingPrice: '',
      costPrice: '',
      isDefault: false,
      status: 'ACTIVE',
    },
  });

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      setReplacementDefaultVariantId('');
      form.reset({
        name: variant?.name ?? '',
        sku: variant?.sku ?? '',
        barcode: variant?.barcode ?? '',
        sellingPrice: variant?.sellingPrice ?? '',
        costPrice: variant?.costPrice ?? '',
        isDefault: variant?.isDefault ?? false,
        status: variant?.status ?? 'ACTIVE',
      });
    }
    wasOpenRef.current = open;
  }, [open, variant, form]);

  const watchedStatus = form.watch('status');
  const needsReplacement = Boolean(
    isEditing && variant?.isDefault && variant.status === 'ACTIVE' && watchedStatus === 'INACTIVE',
  );
  const otherActiveVariants = React.useMemo(
    () => allVariants.filter((v) => v.id !== variant?.id && v.status === 'ACTIVE'),
    [allVariants, variant?.id],
  );

  const mutation = useMutation({
    mutationFn: async (values: CreateVariantInput) => {
      if (variant) {
        return updateVariant(productId, variant.id, {
          name: values.name,
          sku: values.sku,
          barcode: values.barcode?.trim() ? values.barcode.trim() : null,
          sellingPrice: values.sellingPrice,
          costPrice: values.costPrice,
          status: values.status,
          ...(needsReplacement && replacementDefaultVariantId
            ? { replacementDefaultVariantId }
            : {}),
        });
      }
      return createVariant(productId, {
        ...values,
        barcode: values.barcode?.trim() ? values.barcode.trim() : null,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-product', productId] });
      void queryClient.invalidateQueries({ queryKey: ['bf-products'] });
      toast({
        title: isEditing ? 'Variant updated' : 'Variant added',
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save variant.');
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setSubmitError(null);
    if (needsReplacement && !replacementDefaultVariantId) {
      setSubmitError('Select an active replacement default variant before deactivating.');
      return;
    }
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Variant' : 'Add Variant'}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Update variant pricing, SKU, or active status.'
              : 'Add a new sellable variant to this product.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
          {submitError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {submitError}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="vf-name"
              label="Variant name"
              required
              error={form.formState.errors.name?.message}
            >
              <Input id="vf-name" placeholder="e.g. Medium / Red" {...form.register('name')} />
            </FormField>
            <FormField
              id="vf-sku"
              label="SKU"
              required
              error={form.formState.errors.sku?.message}
            >
              <Input id="vf-sku" placeholder="e.g. SKU-MD-RED" {...form.register('sku')} />
            </FormField>
          </div>

          <FormField id="vf-barcode" label="Barcode">
            <Input id="vf-barcode" placeholder="Optional barcode" {...form.register('barcode')} />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="vf-selling"
              label="Selling price"
              required
              error={form.formState.errors.sellingPrice?.message}
            >
              <Input
                id="vf-selling"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                {...form.register('sellingPrice')}
              />
            </FormField>
            <FormField
              id="vf-cost"
              label="Cost price"
              required
              error={form.formState.errors.costPrice?.message}
            >
              <Input
                id="vf-cost"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                {...form.register('costPrice')}
              />
            </FormField>
          </div>

          <FormField id="vf-status" label="Status">
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <SelectInput
                  id="vf-status"
                  value={field.value}
                  onValueChange={field.onChange}
                  options={[
                    { value: 'ACTIVE', label: 'Active' },
                    { value: 'INACTIVE', label: 'Inactive' },
                  ]}
                />
              )}
            />
          </FormField>

          {needsReplacement ? (
            <div className="space-y-3 rounded-[var(--radius-input)] border border-warning/40 bg-warning/10 p-3 text-sm">
              <p className="font-medium text-text-primary">
                Replacement default variant required
              </p>
              <p className="text-xs text-text-secondary">
                An inactive variant cannot remain the default. Choose another active variant to
                promote atomically.
              </p>
              {otherActiveVariants.length === 0 ? (
                <p className="text-xs font-medium text-danger">
                  No other active variants exist. Activate or create another variant first.
                </p>
              ) : (
                <FormField id="vf-replacement" label="Replacement default variant" required>
                  <SelectInput
                    id="vf-replacement"
                    value={replacementDefaultVariantId || undefined}
                    onValueChange={setReplacementDefaultVariantId}
                    placeholder="Select replacement variant"
                    options={otherActiveVariants.map((v) => ({
                      value: v.id,
                      label: `${v.name} (${v.sku})`,
                    }))}
                  />
                </FormField>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                mutation.isPending || (needsReplacement && otherActiveVariants.length === 0)
              }
            >
              {mutation.isPending ? 'Saving...' : isEditing ? 'Save changes' : 'Add variant'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteVariantDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productId: string;
  variant: ProductVariantSummary | null;
  allVariants: ProductVariantSummary[];
}

export function DeleteVariantDialog({
  open,
  onOpenChange,
  productId,
  variant,
  allVariants,
}: DeleteVariantDialogProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [replacementId, setReplacementId] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setReplacementId('');
      setError(null);
    }
  }, [open, variant?.id]);

  const isDefault = Boolean(variant?.isDefault);
  const otherActiveVariants = React.useMemo(
    () => allVariants.filter((v) => v.id !== variant?.id && v.status === 'ACTIVE'),
    [allVariants, variant?.id],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      if (!variant) return;
      await deleteVariant(
        productId,
        variant.id,
        isDefault && replacementId ? { replacementDefaultVariantId: replacementId } : undefined,
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-product', productId] });
      void queryClient.invalidateQueries({ queryKey: ['bf-products'] });
      toast({ title: 'Variant deleted', variant: 'success' });
      onOpenChange(false);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Unable to delete variant.');
    },
  });

  const handleConfirm = () => {
    if (isDefault && !replacementId) {
      setError('Select an active replacement default variant before deleting.');
      return;
    }
    setError(null);
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete variant?</DialogTitle>
          <DialogDescription>
            {variant ? `"${variant.name}" (${variant.sku}) will be soft-deleted.` : ''}
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <div
            role="alert"
            className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
          >
            {error}
          </div>
        ) : null}

        {isDefault ? (
          <div className="space-y-3 rounded-[var(--radius-input)] border border-warning/40 bg-warning/10 p-3 text-sm">
            <p className="font-medium text-text-primary">This is the active default variant</p>
            {otherActiveVariants.length === 0 ? (
              <p className="text-xs font-medium text-danger">
                You must have at least one other active variant to replace the default before
                deleting.
              </p>
            ) : (
              <FormField id="del-var-replacement" label="Replacement default variant" required>
                <SelectInput
                  id="del-var-replacement"
                  value={replacementId || undefined}
                  onValueChange={setReplacementId}
                  placeholder="Select replacement variant"
                  options={otherActiveVariants.map((v) => ({
                    value: v.id,
                    label: `${v.name} (${v.sku})`,
                  }))}
                />
              </FormField>
            )}
          </div>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={handleConfirm}
            disabled={mutation.isPending || (isDefault && otherActiveVariants.length === 0)}
          >
            {mutation.isPending ? 'Deleting...' : 'Delete variant'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
