'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  calculateOrderHeaderTotals,
  CreateSalesOrderSchema,
  formatMoneyDisplay,
  type CreateSalesOrderInput,
  type SalesOrderDetail,
} from '@workspace/shared';
import {
  Button,
  DatePicker,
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
import {
  createSalesOrder,
  listCustomers,
  listProducts,
  listWarehouses,
  updateSalesOrder,
} from '../../../lib/businessflow-api';
import { useAuth } from '../../../providers/auth-provider';

interface SalesOrderFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order?: SalesOrderDetail | null;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function SalesOrderFormDialog({ open, onOpenChange, order }: SalesOrderFormDialogProps) {
  const isEditing = Boolean(order);
  const { activeCompanyId } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  const form = useForm<CreateSalesOrderInput>({
    resolver: zodResolver(CreateSalesOrderSchema) as Resolver<CreateSalesOrderInput>,
    defaultValues: {
      customerId: '',
      warehouseId: '',
      orderNumber: undefined,
      orderDate: todayIsoDate(),
      notes: '',
      items: [
        {
          productVariantId: '',
          quantity: 1,
          unitPrice: '0.00',
          discountAmount: '0.00',
          taxAmount: '0.00',
        },
      ],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'items',
  });

  const customersQuery = useQuery({
    queryKey: ['bf-customers', activeCompanyId, 'active-options'],
    enabled: Boolean(activeCompanyId && open),
    queryFn: () => listCustomers({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const warehousesQuery = useQuery({
    queryKey: ['bf-warehouses', activeCompanyId, 'active-options'],
    enabled: Boolean(activeCompanyId && open),
    queryFn: () => listWarehouses({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const productsQuery = useQuery({
    queryKey: ['bf-products', activeCompanyId, 'active-options'],
    enabled: Boolean(activeCompanyId && open),
    queryFn: () => listProducts({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const variantMap = React.useMemo(() => {
    const map = new Map<string, { label: string; sellingPrice: string }>();
    for (const product of productsQuery.data?.data ?? []) {
      for (const variant of product.variants) {
        if (variant.status === 'ACTIVE') {
          map.set(variant.id, {
            label: `${product.name} — ${variant.name} (${variant.sku})`,
            sellingPrice: variant.sellingPrice,
          });
        }
      }
    }
    return map;
  }, [productsQuery.data]);

  const variantOptions = React.useMemo(
    () => Array.from(variantMap.entries()).map(([value, meta]) => ({ value, label: meta.label })),
    [variantMap],
  );

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      if (order) {
        form.reset({
          customerId: order.customerId,
          warehouseId: order.warehouseId,
          orderNumber: order.orderNumber,
          orderDate: order.orderDate,
          notes: order.notes ?? '',
          items: order.items.map((item) => ({
            productVariantId: item.productVariantId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountAmount: item.discountAmount,
            taxAmount: item.taxAmount,
          })),
        });
      } else {
        form.reset({
          customerId: '',
          warehouseId: '',
          orderNumber: undefined,
          orderDate: todayIsoDate(),
          notes: '',
          items: [
            {
              productVariantId: '',
              quantity: 1,
              unitPrice: '0.00',
              discountAmount: '0.00',
              taxAmount: '0.00',
            },
          ],
        });
      }
    }
    wasOpenRef.current = open;
  }, [open, order, form]);

  const watchedItems = form.watch('items');
  const previewTotals = React.useMemo(() => {
    try {
      return calculateOrderHeaderTotals(
        (watchedItems ?? []).map((item) => ({
          quantity: Number(item.quantity),
          unitAmount: item.unitPrice || '0.00',
          discountAmount: item.discountAmount || '0.00',
          taxAmount: item.taxAmount || '0.00',
        })),
      );
    } catch {
      return null;
    }
  }, [watchedItems]);

  const mutation = useMutation({
    mutationFn: async (values: CreateSalesOrderInput) => {
      const cleaned = {
        customerId: values.customerId,
        warehouseId: values.warehouseId,
        orderNumber: values.orderNumber?.trim() || undefined,
        orderDate: values.orderDate,
        notes: values.notes?.trim() ? values.notes.trim() : null,
        items: values.items.map((item) => ({
          productVariantId: item.productVariantId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountAmount: item.discountAmount || '0.00',
          taxAmount: item.taxAmount || '0.00',
        })),
      };
      return order ? updateSalesOrder(order.id, cleaned) : createSalesOrder(cleaned);
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-order', saved.id] });
      toast({
        title: isEditing ? 'Sales order updated' : 'Sales order created',
        variant: 'success',
      });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save sales order.');
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setSubmitError(null);
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Edit Draft Sales Order' : 'New Sales Order'}</DialogTitle>
          <DialogDescription>
            Stock will be reserved from the selected warehouse when the order is confirmed.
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
              id="so-customer"
              label="Customer"
              required
              error={form.formState.errors.customerId?.message}
            >
              <Controller
                control={form.control}
                name="customerId"
                render={({ field }) => (
                  <SelectInput
                    id="so-customer"
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                    placeholder="Select customer"
                    options={(customersQuery.data?.data ?? []).map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                )}
              />
            </FormField>

            <FormField
              id="so-warehouse"
              label="Fulfillment warehouse"
              required
              error={form.formState.errors.warehouseId?.message}
            >
              <Controller
                control={form.control}
                name="warehouseId"
                render={({ field }) => (
                  <SelectInput
                    id="so-warehouse"
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                    placeholder="Select warehouse"
                    options={(warehousesQuery.data?.data ?? []).map((w) => ({
                      value: w.id,
                      label: `${w.name} (${w.code})`,
                    }))}
                  />
                )}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="so-order-date"
              label="Order date"
              required
              error={form.formState.errors.orderDate?.message}
            >
              <DatePicker id="so-order-date" {...form.register('orderDate')} />
            </FormField>
            <FormField id="so-number" label="Order # (optional)">
              <Input
                id="so-number"
                placeholder="Auto-generated if blank"
                {...form.register('orderNumber', {
                  setValueAs: (v: unknown) =>
                    typeof v === 'string' && v.trim() === '' ? undefined : v,
                })}
              />
            </FormField>
          </div>

          <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-text-primary">Line Items</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  append({
                    productVariantId: '',
                    quantity: 1,
                    unitPrice: '0.00',
                    discountAmount: '0.00',
                    taxAmount: '0.00',
                  })
                }
              >
                + Add Line
              </Button>
            </div>

            {fields.map((fieldItem, idx) => (
              <div
                key={fieldItem.id}
                className="space-y-2 rounded-[var(--radius-control)] border border-border bg-background/40 p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-secondary">Line {idx + 1}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-text-primary">
                      {previewTotals?.lines[idx]
                        ? formatMoneyDisplay(previewTotals.lines[idx].totalAmount)
                        : '—'}
                    </span>
                    {fields.length > 1 ? (
                      <Button type="button" size="sm" variant="ghost" onClick={() => remove(idx)}>
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField
                    id={`so-var-${idx}`}
                    label="Product variant"
                    required
                    error={form.formState.errors.items?.[idx]?.productVariantId?.message}
                  >
                    <Controller
                      control={form.control}
                      name={`items.${idx}.productVariantId`}
                      render={({ field }) => (
                        <SelectInput
                          id={`so-var-${idx}`}
                          value={field.value || undefined}
                          onValueChange={(val) => {
                            field.onChange(val);
                            const meta = variantMap.get(val);
                            if (meta) {
                              form.setValue(`items.${idx}.unitPrice`, meta.sellingPrice);
                            }
                          }}
                          placeholder="Select variant"
                          options={variantOptions}
                        />
                      )}
                    />
                  </FormField>
                  <div className="grid grid-cols-2 gap-2">
                    <FormField
                      id={`so-qty-${idx}`}
                      label="Qty"
                      required
                      error={form.formState.errors.items?.[idx]?.quantity?.message}
                    >
                      <Input
                        id={`so-qty-${idx}`}
                        type="number"
                        min={1}
                        step={1}
                        {...form.register(`items.${idx}.quantity`, { valueAsNumber: true })}
                      />
                    </FormField>
                    <FormField
                      id={`so-price-${idx}`}
                      label="Unit price"
                      required
                      error={form.formState.errors.items?.[idx]?.unitPrice?.message}
                    >
                      <Input
                        id={`so-price-${idx}`}
                        type="text"
                        inputMode="decimal"
                        {...form.register(`items.${idx}.unitPrice`)}
                      />
                    </FormField>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    id={`so-disc-${idx}`}
                    label="Discount"
                    error={form.formState.errors.items?.[idx]?.discountAmount?.message}
                  >
                    <Input
                      id={`so-disc-${idx}`}
                      type="text"
                      inputMode="decimal"
                      {...form.register(`items.${idx}.discountAmount`)}
                    />
                  </FormField>
                  <FormField
                    id={`so-tax-${idx}`}
                    label="Tax"
                    error={form.formState.errors.items?.[idx]?.taxAmount?.message}
                  >
                    <Input
                      id={`so-tax-${idx}`}
                      type="text"
                      inputMode="decimal"
                      {...form.register(`items.${idx}.taxAmount`)}
                    />
                  </FormField>
                </div>
              </div>
            ))}

            {previewTotals ? (
              <div className="grid grid-cols-2 gap-2 border-t border-border pt-3 text-sm sm:grid-cols-4">
                <div>
                  <span className="text-xs text-text-secondary">Subtotal</span>
                  <p className="font-medium text-text-primary">
                    {formatMoneyDisplay(previewTotals.subtotal)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-text-secondary">Discount</span>
                  <p className="font-medium text-text-primary">
                    {formatMoneyDisplay(previewTotals.discountAmount)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-text-secondary">Tax</span>
                  <p className="font-medium text-text-primary">
                    {formatMoneyDisplay(previewTotals.taxAmount)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-text-secondary">Total</span>
                  <p className="font-semibold text-primary">
                    {formatMoneyDisplay(previewTotals.totalAmount)}
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          <FormField id="so-notes" label="Notes">
            <Textarea id="so-notes" placeholder="Optional notes" {...form.register('notes')} />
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
              {mutation.isPending
                ? 'Saving...'
                : isEditing
                  ? 'Save draft'
                  : 'Create sales order'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
