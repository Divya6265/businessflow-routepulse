'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CreateInventoryTransferSchema,
  type CreateInventoryTransferInput,
  type WarehouseSummary,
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
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { createTransfer, listInventory, listProducts } from '../../../lib/businessflow-api';
import { useAuth } from '../../../providers/auth-provider';

interface CreateTransferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warehouses: WarehouseSummary[];
}

export function CreateTransferDialog({
  open,
  onOpenChange,
  warehouses,
}: CreateTransferDialogProps) {
  const { activeCompanyId } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  const form = useForm<CreateInventoryTransferInput>({
    resolver: zodResolver(CreateInventoryTransferSchema),
    defaultValues: {
      sourceWarehouseId: '',
      destinationWarehouseId: '',
      notes: '',
      items: [{ productVariantId: '', quantity: 1 }],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'items',
  });

  const activeWarehouses = React.useMemo(
    () => warehouses.filter((w) => w.status === 'ACTIVE'),
    [warehouses],
  );

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      form.reset({
        sourceWarehouseId: activeWarehouses[0]?.id ?? '',
        destinationWarehouseId: activeWarehouses[1]?.id ?? '',
        notes: '',
        items: [{ productVariantId: '', quantity: 1 }],
      });
    }
    wasOpenRef.current = open;
  }, [open, activeWarehouses, form]);

  const sourceWarehouseId = form.watch('sourceWarehouseId');
  const destinationWarehouseId = form.watch('destinationWarehouseId');

  const productsQuery = useQuery({
    queryKey: ['bf-products', activeCompanyId, 'active-options'],
    enabled: Boolean(activeCompanyId && open),
    queryFn: () => listProducts({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const sourceInventoryQuery = useQuery({
    queryKey: ['bf-inventory', activeCompanyId, 'source-hints', sourceWarehouseId],
    enabled: Boolean(activeCompanyId && open && sourceWarehouseId),
    queryFn: () => listInventory({ warehouseId: sourceWarehouseId, page: 1, limit: 100 }),
  });

  const availableByVariant = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const row of sourceInventoryQuery.data?.data ?? []) {
      map.set(row.productVariantId, row.quantityAvailable);
    }
    return map;
  }, [sourceInventoryQuery.data]);

  const variantOptions = React.useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    for (const product of productsQuery.data?.data ?? []) {
      for (const variant of product.variants) {
        if (variant.status === 'ACTIVE') {
          const avail = availableByVariant.get(variant.id);
          opts.push({
            value: variant.id,
            label:
              avail !== undefined
                ? `${product.name} — ${variant.name} (${variant.sku}) • Avail: ${avail}`
                : `${product.name} — ${variant.name} (${variant.sku})`,
          });
        }
      }
    }
    return opts;
  }, [productsQuery.data, availableByVariant]);

  const mutation = useMutation({
    mutationFn: (values: CreateInventoryTransferInput) =>
      createTransfer({
        ...values,
        notes: values.notes?.trim() ? values.notes.trim() : null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-transfers'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-stock-movements'] });
      toast({ title: 'Stock transfer completed', variant: 'success' });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to create stock transfer.');
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setSubmitError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New Stock Transfer</DialogTitle>
          <DialogDescription>
            Move stock atomically between two distinct warehouses without creating or losing units.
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
              id="tr-source"
              label="Source warehouse"
              required
              error={form.formState.errors.sourceWarehouseId?.message}
            >
              <Controller
                control={form.control}
                name="sourceWarehouseId"
                render={({ field }) => (
                  <SelectInput
                    id="tr-source"
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                    placeholder="Select source"
                    options={activeWarehouses.map((w) => ({
                      value: w.id,
                      label: `${w.name} (${w.code})`,
                      disabled: w.id === destinationWarehouseId,
                    }))}
                  />
                )}
              />
            </FormField>

            <FormField
              id="tr-dest"
              label="Destination warehouse"
              required
              error={form.formState.errors.destinationWarehouseId?.message}
            >
              <Controller
                control={form.control}
                name="destinationWarehouseId"
                render={({ field }) => (
                  <SelectInput
                    id="tr-dest"
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                    placeholder="Select destination"
                    options={activeWarehouses.map((w) => ({
                      value: w.id,
                      label: `${w.name} (${w.code})`,
                      disabled: w.id === sourceWarehouseId,
                    }))}
                  />
                )}
              />
            </FormField>
          </div>

          <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-text-primary">Transfer Items</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => append({ productVariantId: '', quantity: 1 })}
              >
                + Add Line
              </Button>
            </div>

            {fields.map((fieldItem, idx) => (
              <div key={fieldItem.id} className="grid gap-3 sm:grid-cols-[1fr_110px_auto] sm:items-end">
                <FormField
                  id={`tr-var-${idx}`}
                  label={idx === 0 ? 'Product variant' : `Product variant ${idx + 1}`}
                  error={form.formState.errors.items?.[idx]?.productVariantId?.message}
                >
                  <Controller
                    control={form.control}
                    name={`items.${idx}.productVariantId`}
                    render={({ field }) => (
                      <SelectInput
                        id={`tr-var-${idx}`}
                        value={field.value || undefined}
                        onValueChange={field.onChange}
                        placeholder="Select variant"
                        options={variantOptions}
                      />
                    )}
                  />
                </FormField>

                <FormField
                  id={`tr-qty-${idx}`}
                  label={idx === 0 ? 'Qty' : `Qty ${idx + 1}`}
                  error={form.formState.errors.items?.[idx]?.quantity?.message}
                >
                  <Input
                    id={`tr-qty-${idx}`}
                    type="number"
                    min={1}
                    step={1}
                    {...form.register(`items.${idx}.quantity`, { valueAsNumber: true })}
                  />
                </FormField>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={fields.length === 1}
                  onClick={() => remove(idx)}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>

          <FormField id="tr-notes" label="Notes">
            <Textarea id="tr-notes" placeholder="Optional transfer notes" {...form.register('notes')} />
          </FormField>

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
              {mutation.isPending ? 'Transferring...' : 'Create transfer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
