'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CreateProductSchema,
  UpdateProductSchema,
  type CategorySummary,
  type CreateProductInput,
  type ProductDetail,
  type UpdateProductInput,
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
  Textarea,
  useToast,
} from '@workspace/ui';
import { Controller, useFieldArray, useForm, type Resolver } from 'react-hook-form';
import { createProduct, updateProduct } from '../../../lib/businessflow-api';

interface ProductFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product?: ProductDetail | null;
  categories: CategorySummary[];
}

export function ProductFormDialog({
  open,
  onOpenChange,
  product,
  categories,
}: ProductFormDialogProps) {
  const isEditing = Boolean(product);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  const form = useForm<CreateProductInput>({
    resolver: zodResolver(
      isEditing ? UpdateProductSchema : CreateProductSchema,
    ) as unknown as Resolver<CreateProductInput>,
    defaultValues: {
      name: '',
      description: '',
      categoryId: null,
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: false,
      sku: undefined,
      barcode: undefined,
      sellingPrice: undefined,
      costPrice: undefined,
      variants: [],
    },
  });

  const { fields, append, remove, update } = useFieldArray({
    control: form.control,
    name: 'variants',
  });

  const hasVariants = form.watch('hasVariants');

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      if (product) {
        const defaultVar = product.defaultVariant ?? product.variants[0] ?? null;
        form.reset({
          name: product.name,
          description: product.description ?? '',
          categoryId: product.categoryId ?? null,
          productType: product.productType,
          status: product.status,
          hasVariants: product.hasVariants,
          sku: product.hasVariants ? undefined : defaultVar?.sku ?? '',
          barcode: product.hasVariants ? undefined : defaultVar?.barcode ?? '',
          sellingPrice: product.hasVariants ? undefined : defaultVar?.sellingPrice ?? '',
          costPrice: product.hasVariants ? undefined : defaultVar?.costPrice ?? '',
          variants: [],
        });
      } else {
        form.reset({
          name: '',
          description: '',
          categoryId: null,
          productType: 'STOCKED',
          status: 'ACTIVE',
          hasVariants: false,
          sku: undefined,
          barcode: undefined,
          sellingPrice: undefined,
          costPrice: undefined,
          variants: [],
        });
      }
    }
    wasOpenRef.current = open;
  }, [open, product, form]);

  const categoryOptions = React.useMemo(
    () => [
      { value: 'NONE', label: 'Uncategorized' },
      ...categories.map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories],
  );

  const mutation = useMutation({
    mutationFn: async (values: CreateProductInput) => {
      if (product) {
        const payload: UpdateProductInput = {
          name: values.name,
          description: values.description?.trim() ? values.description.trim() : null,
          categoryId: values.categoryId ?? null,
          productType: values.productType,
          status: values.status,
          ...(!product.hasVariants
            ? {
                sku: values.sku?.trim() || undefined,
                barcode: values.barcode?.trim() ? values.barcode.trim() : null,
                sellingPrice: values.sellingPrice?.trim() || undefined,
                costPrice: values.costPrice?.trim() || undefined,
              }
            : {}),
        };
        return updateProduct(product.id, payload);
      }

      if (!values.hasVariants) {
        return createProduct({
          name: values.name,
          description: values.description?.trim() ? values.description.trim() : null,
          categoryId: values.categoryId ?? null,
          productType: values.productType,
          status: values.status,
          hasVariants: false,
          sku: values.sku?.trim(),
          barcode: values.barcode?.trim() ? values.barcode.trim() : null,
          sellingPrice: values.sellingPrice?.trim(),
          costPrice: values.costPrice?.trim(),
        });
      }

      return createProduct({
        name: values.name,
        description: values.description?.trim() ? values.description.trim() : null,
        categoryId: values.categoryId ?? null,
        productType: values.productType,
        status: values.status,
        hasVariants: true,
        variants: (values.variants ?? []).map((v) => ({
          name: v.name,
          sku: v.sku,
          barcode: v.barcode?.trim() ? v.barcode.trim() : null,
          sellingPrice: v.sellingPrice,
          costPrice: v.costPrice,
          isDefault: v.isDefault,
          status: v.status,
        })),
      });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['bf-products'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-product', saved.id] });
      toast({
        title: isEditing ? 'Product updated' : 'Product created',
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save product.');
    },
  });

  const handleToggleHasVariants = (checked: boolean) => {
    form.setValue('hasVariants', checked);
    if (checked) {
      form.setValue('sku', undefined);
      form.setValue('barcode', undefined);
      form.setValue('sellingPrice', undefined);
      form.setValue('costPrice', undefined);
      form.clearErrors(['sku', 'barcode', 'sellingPrice', 'costPrice']);
      if (fields.length === 0) {
        append({
          name: '',
          sku: '',
          barcode: undefined,
          sellingPrice: '',
          costPrice: '',
          isDefault: true,
          status: 'ACTIVE',
        });
      }
    } else {
      form.setValue('variants', []);
      form.clearErrors('variants');
    }
  };

  const handleSelectDefault = (selectedIndex: number) => {
    const current = form.getValues('variants') ?? [];
    current.forEach((v, idx) => {
      if (v.isDefault !== (idx === selectedIndex)) {
        update(idx, { ...v, isDefault: idx === selectedIndex });
      }
    });
  };

  const onSubmit = form.handleSubmit((values) => {
    setSubmitError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Product' : 'New Product'}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Update product metadata. For multi-variant products, manage variants on the detail page.'
              : 'Create a simple product with an internal default variant, or define multiple variants.'}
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
              id="prod-name"
              label="Product name"
              required
              error={form.formState.errors.name?.message}
            >
              <Input
                id="prod-name"
                placeholder="e.g. Shipping Carton"
                hasError={Boolean(form.formState.errors.name)}
                {...form.register('name')}
              />
            </FormField>

            <FormField id="prod-category" label="Category">
              <Controller
                control={form.control}
                name="categoryId"
                render={({ field }) => (
                  <SelectInput
                    id="prod-category"
                    value={field.value ?? 'NONE'}
                    onValueChange={(val) => field.onChange(val === 'NONE' ? null : val)}
                    options={categoryOptions}
                  />
                )}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="prod-type" label="Product type">
              <Controller
                control={form.control}
                name="productType"
                render={({ field }) => (
                  <SelectInput
                    id="prod-type"
                    value={field.value}
                    onValueChange={field.onChange}
                    options={[
                      { value: 'STOCKED', label: 'Stocked good' },
                      { value: 'SERVICE', label: 'Service' },
                    ]}
                  />
                )}
              />
            </FormField>

            <FormField id="prod-status" label="Status">
              <Controller
                control={form.control}
                name="status"
                render={({ field }) => (
                  <SelectInput
                    id="prod-status"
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
          </div>

          <FormField id="prod-description" label="Description">
            <Textarea
              id="prod-description"
              placeholder="Optional description"
              {...form.register('description')}
            />
          </FormField>

          {!isEditing ? (
            <label className="flex items-center gap-2 rounded-[var(--radius-input)] border border-border bg-background/60 p-3 text-sm">
              <input
                type="checkbox"
                checked={hasVariants}
                onChange={(e) => handleToggleHasVariants(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span className="font-medium text-text-primary">This product has multiple variants</span>
            </label>
          ) : null}

          {!hasVariants ? (
            <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-4">
              <p className="text-xs text-text-secondary">
                Simple products automatically maintain one internal default variant.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="prod-sku"
                  label="SKU"
                  required
                  error={form.formState.errors.sku?.message}
                >
                  <Input
                    id="prod-sku"
                    placeholder="e.g. CTN-STD-01"
                    hasError={Boolean(form.formState.errors.sku)}
                    {...form.register('sku')}
                  />
                </FormField>
                <FormField id="prod-barcode" label="Barcode">
                  <Input id="prod-barcode" placeholder="Optional barcode" {...form.register('barcode')} />
                </FormField>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="prod-selling"
                  label="Selling price"
                  required
                  error={form.formState.errors.sellingPrice?.message}
                >
                  <Input
                    id="prod-selling"
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    hasError={Boolean(form.formState.errors.sellingPrice)}
                    {...form.register('sellingPrice')}
                  />
                </FormField>
                <FormField
                  id="prod-cost"
                  label="Cost price"
                  required
                  error={form.formState.errors.costPrice?.message}
                >
                  <Input
                    id="prod-cost"
                    type="text"
                    inputMode="decimal"
                    placeholder="0.00"
                    hasError={Boolean(form.formState.errors.costPrice)}
                    {...form.register('costPrice')}
                  />
                </FormField>
              </div>
            </div>
          ) : !isEditing ? (
            <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-text-primary">Variants</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    append({
                      name: '',
                      sku: '',
                      barcode: undefined,
                      sellingPrice: '',
                      costPrice: '',
                      isDefault: false,
                      status: 'ACTIVE',
                    })
                  }
                >
                  + Add Variant
                </Button>
              </div>

              {form.formState.errors.variants?.message ? (
                <p className="text-xs text-danger">{form.formState.errors.variants.message}</p>
              ) : null}

              {fields.map((fieldItem, idx) => (
                <div
                  key={fieldItem.id}
                  className="space-y-3 rounded-[var(--radius-control)] border border-border bg-background/40 p-3"
                >
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-xs font-medium text-text-primary">
                      <input
                        type="radio"
                        name="default-variant-radio"
                        checked={Boolean(form.watch(`variants.${idx}.isDefault`))}
                        onChange={() => handleSelectDefault(idx)}
                      />
                      Default variant
                    </label>
                    {fields.length > 1 ? (
                      <Button type="button" size="sm" variant="ghost" onClick={() => remove(idx)}>
                        Remove
                      </Button>
                    ) : null}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField
                      id={`var-name-${idx}`}
                      label="Variant name"
                      required
                      error={form.formState.errors.variants?.[idx]?.name?.message}
                    >
                      <Input
                        id={`var-name-${idx}`}
                        placeholder="e.g. Large / Blue"
                        {...form.register(`variants.${idx}.name`)}
                      />
                    </FormField>
                    <FormField
                      id={`var-sku-${idx}`}
                      label="SKU"
                      required
                      error={form.formState.errors.variants?.[idx]?.sku?.message}
                    >
                      <Input
                        id={`var-sku-${idx}`}
                        placeholder="e.g. SKU-LG-BLU"
                        {...form.register(`variants.${idx}.sku`)}
                      />
                    </FormField>
                    <FormField
                      id={`var-sell-${idx}`}
                      label="Selling price"
                      required
                      error={form.formState.errors.variants?.[idx]?.sellingPrice?.message}
                    >
                      <Input
                        id={`var-sell-${idx}`}
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        {...form.register(`variants.${idx}.sellingPrice`)}
                      />
                    </FormField>
                    <FormField
                      id={`var-cost-${idx}`}
                      label="Cost price"
                      required
                      error={form.formState.errors.variants?.[idx]?.costPrice?.message}
                    >
                      <Input
                        id={`var-cost-${idx}`}
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        {...form.register(`variants.${idx}.costPrice`)}
                      />
                    </FormField>
                  </div>
                </div>
              ))}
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
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending
                ? 'Saving...'
                : isEditing
                  ? 'Save changes'
                  : 'Create product'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
