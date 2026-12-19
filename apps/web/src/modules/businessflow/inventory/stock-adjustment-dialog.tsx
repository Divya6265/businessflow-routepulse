'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CreateStockAdjustmentSchema,
  type CreateStockAdjustmentInput,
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
import { Controller, useForm } from 'react-hook-form';
import {
  createStockAdjustment,
  listInventory,
  listProducts,
} from '../../../lib/businessflow-api';
import { useAuth } from '../../../providers/auth-provider';

interface StockAdjustmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warehouses: WarehouseSummary[];
  initialWarehouseId?: string;
  initialVariantId?: string;
}

export function StockAdjustmentDialog({
  open,
  onOpenChange,
  warehouses,
  initialWarehouseId,
  initialVariantId,
}: StockAdjustmentDialogProps) {
  const { activeCompanyId } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  const form = useForm<CreateStockAdjustmentInput>({
    resolver: zodResolver(CreateStockAdjustmentSchema),
    defaultValues: {
      warehouseId: '',
      productVariantId: '',
      quantityChange: 1,
      reason: '',
      notes: '',
    },
  });

  const productsQuery = useQuery({
    queryKey: ['bf-products', activeCompanyId, 'active-options'],
    enabled: Boolean(activeCompanyId && open),
    queryFn: () => listProducts({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const variantOptions = React.useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    for (const product of productsQuery.data?.data ?? []) {
      for (const variant of product.variants) {
        if (variant.status === 'ACTIVE') {
          opts.push({
            value: variant.id,
            label: `${product.name} — ${variant.name} (${variant.sku})`,
          });
        }
      }
    }
    return opts;
  }, [productsQuery.data]);

  const activeWarehouses = React.useMemo(
    () => warehouses.filter((w) => w.status === 'ACTIVE'),
    [warehouses],
  );

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      form.reset({
        warehouseId: initialWarehouseId ?? activeWarehouses[0]?.id ?? '',
        productVariantId: initialVariantId ?? '',
        quantityChange: 1,
        reason: '',
        notes: '',
      });
    }
    wasOpenRef.current = open;
  }, [open, initialWarehouseId, initialVariantId, activeWarehouses, form]);

  const selectedWarehouseId = form.watch('warehouseId');
  const selectedVariantId = form.watch('productVariantId');
  const watchedDelta = form.watch('quantityChange');

  const balanceQuery = useQuery({
    queryKey: ['bf-inventory-pair', activeCompanyId, selectedWarehouseId, selectedVariantId],
    enabled: Boolean(activeCompanyId && open && selectedWarehouseId && selectedVariantId),
    queryFn: () =>
      listInventory({
        warehouseId: selectedWarehouseId,
        productVariantId: selectedVariantId,
        page: 1,
        limit: 1,
      }),
  });

  const currentBalance = balanceQuery.data?.data[0] ?? null;

  const mutation = useMutation({
    mutationFn: (values: CreateStockAdjustmentInput) =>
      createStockAdjustment({
        ...values,
        notes: values.notes?.trim() ? values.notes.trim() : null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-stock-movements'] });
      toast({ title: 'Stock adjustment recorded', variant: 'success' });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to adjust stock.');
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setSubmitError(null);
    mutation.mutate(values);
  });

  const projectedAvailable =
    currentBalance && Number.isInteger(watchedDelta)
      ? currentBalance.quantityAvailable + watchedDelta
      : Number.isInteger(watchedDelta)
        ? watchedDelta
        : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Adjust Stock</DialogTitle>
          <DialogDescription>
            Every stock change is recorded as an immutable movement with a mandatory reason.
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

          <FormField
            id="adj-warehouse"
            label="Warehouse"
            required
            error={form.formState.errors.warehouseId?.message}
          >
            <Controller
              control={form.control}
              name="warehouseId"
              render={({ field }) => (
                <SelectInput
                  id="adj-warehouse"
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                  placeholder="Select warehouse"
                  options={activeWarehouses.map((w) => ({
                    value: w.id,
                    label: `${w.name} (${w.code})`,
                  }))}
                />
              )}
            />
          </FormField>

          <FormField
            id="adj-variant"
            label="Product Variant"
            required
            error={form.formState.errors.productVariantId?.message}
          >
            <Controller
              control={form.control}
              name="productVariantId"
              render={({ field }) => (
                <SelectInput
                  id="adj-variant"
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                  placeholder="Select variant"
                  options={variantOptions}
                />
              )}
            />
          </FormField>

          {selectedWarehouseId && selectedVariantId ? (
            <div className="grid grid-cols-3 gap-2 rounded-[var(--radius-input)] border border-border bg-background/60 p-3 text-center text-xs">
              <div>
                <p className="text-text-secondary">On Hand</p>
                <p className="font-semibold text-text-primary">
                  {currentBalance?.quantityOnHand ?? 0}
                </p>
              </div>
              <div>
                <p className="text-text-secondary">Reserved</p>
                <p className="font-semibold text-text-primary">
                  {currentBalance?.quantityReserved ?? 0}
                </p>
              </div>
              <div>
                <p className="text-text-secondary">Available</p>
                <p className="font-semibold text-text-primary">
                  {currentBalance?.quantityAvailable ?? 0}
                </p>
              </div>
            </div>
          ) : null}

          <FormField
            id="adj-qty"
            label="Quantity change (signed integer)"
            required
            hint="Use positive numbers to add stock or negative numbers to deduct."
            error={form.formState.errors.quantityChange?.message}
          >
            <Input
              id="adj-qty"
              type="number"
              step={1}
              {...form.register('quantityChange', { valueAsNumber: true })}
            />
          </FormField>

          {projectedAvailable !== null && selectedWarehouseId && selectedVariantId ? (
            <p className="text-xs text-text-secondary">
              Projected available after adjustment:{' '}
              <span
                className={
                  projectedAvailable < 0
                    ? 'font-semibold text-danger'
                    : 'font-semibold text-text-primary'
                }
              >
                {projectedAvailable}
              </span>
            </p>
          ) : null}

          <FormField
            id="adj-reason"
            label="Reason"
            required
            error={form.formState.errors.reason?.message}
          >
            <Input
              id="adj-reason"
              placeholder="e.g. Cycle count reconciliation"
              hasError={Boolean(form.formState.errors.reason)}
              {...form.register('reason')}
            />
          </FormField>

          <FormField id="adj-notes" label="Notes">
            <Textarea id="adj-notes" placeholder="Optional details" {...form.register('notes')} />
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
              {mutation.isPending ? 'Recording...' : 'Record adjustment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
