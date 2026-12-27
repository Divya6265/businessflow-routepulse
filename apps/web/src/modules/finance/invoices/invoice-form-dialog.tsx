'use client';

import * as React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  calculateOrderHeaderTotals,
  CreateInvoiceSchema,
  formatMoneyDisplay,
  InvoiceDateSchema,
  type CreateInvoiceInput,
  type InvoiceDetail,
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
import { z } from 'zod';
import { listCustomers } from '../../../lib/businessflow-api';
import { createInvoice, updateInvoice } from '../../../lib/finance-api';
import { useAuth } from '../../../providers/auth-provider';

export interface InvoiceFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice?: InvoiceDetail | null;
  onCreated?: (invoice: InvoiceDetail) => void;
}

const SoLinkedDraftUpdateSchema = z
  .object({
    issueDate: InvoiceDateSchema,
    dueDate: InvoiceDateSchema,
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.dueDate < data.issueDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueDate'],
        message: 'Due date must be on or after issue date',
      });
    }
  });

type SoLinkedDraftUpdateInput = z.infer<typeof SoLinkedDraftUpdateSchema>;

function todayUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUtcIsoDate(baseIsoDate: string, days: number): string {
  const [year, month, day] = baseIsoDate.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day + days));
  return utcDate.toISOString().slice(0, 10);
}

function emptyLineItem(): CreateInvoiceInput['items'][number] {
  return {
    productVariantId: null,
    description: '',
    skuSnapshot: '',
    quantity: 1,
    unitPrice: '0.00',
    discountAmount: '0.00',
    taxAmount: '0.00',
  };
}

export function InvoiceFormDialog({
  open,
  onOpenChange,
  invoice,
  onCreated,
}: InvoiceFormDialogProps) {
  const isEditing = Boolean(invoice);
  const isSoLinkedEdit = Boolean(invoice?.salesOrderId);
  const { activeCompanyId, permissions } = useAuth();
  const canViewCustomers = permissions.includes('customers.customer.view');
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const wasOpenRef = React.useRef(false);

  const standaloneForm = useForm<CreateInvoiceInput>({
    resolver: zodResolver(CreateInvoiceSchema) as Resolver<CreateInvoiceInput>,
    defaultValues: {
      customerId: '',
      invoiceNumber: undefined,
      issueDate: todayUtcIsoDate(),
      dueDate: addDaysUtcIsoDate(todayUtcIsoDate(), 30),
      notes: '',
      items: [emptyLineItem()],
    },
  });

  const soLinkedForm = useForm<SoLinkedDraftUpdateInput>({
    resolver: zodResolver(SoLinkedDraftUpdateSchema) as Resolver<SoLinkedDraftUpdateInput>,
    defaultValues: {
      issueDate: todayUtcIsoDate(),
      dueDate: addDaysUtcIsoDate(todayUtcIsoDate(), 30),
      notes: '',
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: standaloneForm.control,
    name: 'items',
  });

  const customersQuery = useQuery({
    queryKey: ['bf-customers', activeCompanyId, 'active-options'],
    enabled: Boolean(activeCompanyId && open && !isSoLinkedEdit && canViewCustomers),
    queryFn: () => listCustomers({ status: 'ACTIVE', page: 1, limit: 100 }),
  });

  const customerOptions = React.useMemo(() => {
    const options = (customersQuery.data?.data ?? []).map((c) => ({
      value: c.id,
      label: c.name,
    }));
    if (
      invoice &&
      !isSoLinkedEdit &&
      !options.some((option) => option.value === invoice.customerId)
    ) {
      options.unshift({
        value: invoice.customerId,
        label: `${invoice.customerNameSnapshot} (current)`,
      });
    }
    return options;
  }, [customersQuery.data, invoice, isSoLinkedEdit]);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSubmitError(null);
      if (invoice && invoice.salesOrderId) {
        soLinkedForm.reset({
          issueDate: invoice.issueDate,
          dueDate: invoice.dueDate,
          notes: invoice.notes ?? '',
        });
      } else if (invoice) {
        standaloneForm.reset({
          customerId: invoice.customerId,
          invoiceNumber: invoice.invoiceNumber,
          issueDate: invoice.issueDate,
          dueDate: invoice.dueDate,
          notes: invoice.notes ?? '',
          items: invoice.items.map((item) => ({
            productVariantId: item.productVariantId,
            description: item.description,
            skuSnapshot: item.skuSnapshot ?? '',
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountAmount: item.discountAmount,
            taxAmount: item.taxAmount,
          })),
        });
      } else {
        const today = todayUtcIsoDate();
        standaloneForm.reset({
          customerId: '',
          invoiceNumber: undefined,
          issueDate: today,
          dueDate: addDaysUtcIsoDate(today, 30),
          notes: '',
          items: [emptyLineItem()],
        });
      }
    }
    wasOpenRef.current = open;
  }, [open, invoice, standaloneForm, soLinkedForm]);

  const watchedItems = standaloneForm.watch('items');
  const previewTotals = React.useMemo(() => {
    if (isSoLinkedEdit) {
      return null;
    }
    try {
      return calculateOrderHeaderTotals(
        (watchedItems ?? []).map((item) => ({
          quantity: Number(item.quantity),
          unitAmount: item.unitPrice?.trim() || '0.00',
          discountAmount: item.discountAmount?.trim() || '0.00',
          taxAmount: item.taxAmount?.trim() || '0.00',
        })),
      );
    } catch {
      return null;
    }
  }, [watchedItems, isSoLinkedEdit]);

  const invalidateRelated = (saved: InvoiceDetail) => {
    void queryClient.invalidateQueries({ queryKey: ['finance-invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['fin-invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['finance-invoice', saved.id] });
    void queryClient.invalidateQueries({ queryKey: ['finance-dashboard'] });
    if (saved.salesOrderId) {
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-order', saved.salesOrderId] });
    }
  };

  const standaloneMutation = useMutation({
    mutationFn: async (values: CreateInvoiceInput) => {
      const cleanedItems = values.items.map((item) => ({
        productVariantId: item.productVariantId ?? null,
        description: item.description.trim(),
        skuSnapshot: item.skuSnapshot?.trim() ? item.skuSnapshot.trim() : null,
        quantity: item.quantity,
        unitPrice: item.unitPrice.trim(),
        discountAmount: item.discountAmount?.trim() || '0.00',
        taxAmount: item.taxAmount?.trim() || '0.00',
      }));
      const notes = values.notes?.trim() ? values.notes.trim() : null;

      if (invoice) {
        return updateInvoice(invoice.id, {
          customerId: values.customerId,
          issueDate: values.issueDate,
          dueDate: values.dueDate,
          notes,
          items: cleanedItems,
        });
      }

      return createInvoice({
        customerId: values.customerId,
        invoiceNumber: values.invoiceNumber?.trim() || undefined,
        issueDate: values.issueDate,
        dueDate: values.dueDate,
        notes,
        items: cleanedItems,
      });
    },
    onSuccess: (saved) => {
      invalidateRelated(saved);
      toast({
        title: isEditing ? 'Draft invoice updated' : 'Draft invoice created',
        variant: 'success',
      });
      onOpenChange(false);
      if (!isEditing) {
        onCreated?.(saved);
      }
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save invoice.');
    },
  });

  const soLinkedMutation = useMutation({
    mutationFn: async (values: SoLinkedDraftUpdateInput) => {
      if (!invoice) {
        throw new Error('Invoice record is missing.');
      }
      return updateInvoice(invoice.id, {
        issueDate: values.issueDate,
        dueDate: values.dueDate,
        notes: values.notes?.trim() ? values.notes.trim() : null,
      });
    },
    onSuccess: (saved) => {
      invalidateRelated(saved);
      toast({ title: 'Draft invoice updated', variant: 'success' });
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Failed to update invoice.');
    },
  });

  const onSubmitStandalone = standaloneForm.handleSubmit((values) => {
    setSubmitError(null);
    standaloneMutation.mutate(values);
  });

  const onSubmitSoLinked = soLinkedForm.handleSubmit((values) => {
    setSubmitError(null);
    soLinkedMutation.mutate(values);
  });

  const isPending = standaloneMutation.isPending || soLinkedMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {isSoLinkedEdit
              ? `Edit Draft Invoice ${invoice?.invoiceNumber ?? ''}`
              : isEditing
                ? `Edit Draft Invoice ${invoice?.invoiceNumber ?? ''}`
                : 'New Standalone Invoice'}
          </DialogTitle>
          <DialogDescription>
            {isSoLinkedEdit
              ? 'Update dates and notes for this sales-order-linked draft invoice.'
              : 'Draft invoices remain editable until issued. Totals are computed using exact decimal arithmetic.'}
          </DialogDescription>
        </DialogHeader>

        {isSoLinkedEdit && invoice ? (
          <form onSubmit={(e) => void onSubmitSoLinked(e)} className="space-y-4">
            {submitError ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                {submitError}
              </div>
            ) : null}

            <div className="rounded-[var(--radius-input)] border border-info/30 bg-info/10 p-3 text-sm text-text-primary">
              This draft invoice is linked to Sales Order{' '}
              <strong className="font-mono">{invoice.salesOrderNumber ?? invoice.salesOrderId}</strong>{' '}
              for <strong>{invoice.customerNameSnapshot}</strong>. Customer and line items are locked
              to the sales order snapshot; only issue date, due date, and notes can be modified.
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="inv-so-issue-date"
                label="Issue date"
                required
                error={soLinkedForm.formState.errors.issueDate?.message}
              >
                <DatePicker id="inv-so-issue-date" {...soLinkedForm.register('issueDate')} />
              </FormField>
              <FormField
                id="inv-so-due-date"
                label="Due date"
                required
                error={soLinkedForm.formState.errors.dueDate?.message}
              >
                <DatePicker id="inv-so-due-date" {...soLinkedForm.register('dueDate')} />
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-input)] border border-border bg-background/40 p-3 text-sm sm:grid-cols-4">
              <div>
                <span className="text-xs text-text-secondary">Subtotal</span>
                <p className="font-medium text-text-primary">
                  {formatMoneyDisplay(invoice.subtotal)}
                </p>
              </div>
              <div>
                <span className="text-xs text-text-secondary">Discount</span>
                <p className="font-medium text-text-primary">
                  {formatMoneyDisplay(invoice.discountAmount)}
                </p>
              </div>
              <div>
                <span className="text-xs text-text-secondary">Tax</span>
                <p className="font-medium text-text-primary">
                  {formatMoneyDisplay(invoice.taxAmount)}
                </p>
              </div>
              <div>
                <span className="text-xs text-text-secondary">Total</span>
                <p className="font-semibold text-primary">
                  {formatMoneyDisplay(invoice.totalAmount)}
                </p>
              </div>
            </div>

            <FormField
              id="inv-so-notes"
              label="Notes"
              error={soLinkedForm.formState.errors.notes?.message}
            >
              <Textarea
                id="inv-so-notes"
                placeholder="Optional invoice notes"
                {...soLinkedForm.register('notes')}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? 'Saving...' : 'Save draft'}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={(e) => void onSubmitStandalone(e)} className="space-y-4">
            {submitError ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                {submitError}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              {canViewCustomers ? (
                <FormField
                  id="inv-customer"
                  label="Customer"
                  required
                  error={standaloneForm.formState.errors.customerId?.message}
                >
                  <Controller
                    control={standaloneForm.control}
                    name="customerId"
                    render={({ field }) => (
                      <SelectInput
                        id="inv-customer"
                        value={field.value || undefined}
                        onValueChange={field.onChange}
                        placeholder={
                          customersQuery.isLoading ? 'Loading customers...' : 'Select customer'
                        }
                        options={customerOptions}
                      />
                    )}
                  />
                </FormField>
              ) : (
                <FormField id="inv-customer-readonly" label="Customer" required>
                  {invoice ? (
                    <div className="space-y-1">
                      <Input
                        id="inv-customer-readonly"
                        value={invoice.customerNameSnapshot}
                        disabled
                      />
                      <p className="text-xs text-text-secondary">
                        Showing current customer snapshot (requires{' '}
                        <span className="font-mono">customers.customer.view</span> to change).
                      </p>
                    </div>
                  ) : (
                    <div
                      role="alert"
                      className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-2.5 text-xs text-text-primary"
                    >
                      You need <span className="font-mono">customers.customer.view</span> to select a
                      customer for a standalone invoice, or create an invoice from a Sales Order.
                    </div>
                  )}
                </FormField>
              )}

              {!isEditing ? (
                <FormField
                  id="inv-number"
                  label="Invoice # (optional)"
                  error={standaloneForm.formState.errors.invoiceNumber?.message}
                >
                  <Input
                    id="inv-number"
                    placeholder="Auto-generated if blank"
                    {...standaloneForm.register('invoiceNumber', {
                      setValueAs: (v: unknown) =>
                        typeof v === 'string' && v.trim() === '' ? undefined : v,
                    })}
                  />
                </FormField>
              ) : (
                <FormField id="inv-number-readonly" label="Invoice #">
                  <Input id="inv-number-readonly" value={invoice?.invoiceNumber ?? ''} disabled />
                </FormField>
              )}
            </div>

            {customersQuery.isError && canViewCustomers ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                {customersQuery.error instanceof Error
                  ? customersQuery.error.message
                  : 'Unable to load active customers.'}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="inv-issue-date"
                label="Issue date"
                required
                error={standaloneForm.formState.errors.issueDate?.message}
              >
                <DatePicker id="inv-issue-date" {...standaloneForm.register('issueDate')} />
              </FormField>
              <FormField
                id="inv-due-date"
                label="Due date"
                required
                error={standaloneForm.formState.errors.dueDate?.message}
              >
                <DatePicker id="inv-due-date" {...standaloneForm.register('dueDate')} />
              </FormField>
            </div>

            <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-text-primary">Line Items</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => append(emptyLineItem())}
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
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => remove(idx)}
                        >
                          Remove
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <FormField
                        id={`inv-desc-${idx}`}
                        label="Description"
                        required
                        error={standaloneForm.formState.errors.items?.[idx]?.description?.message}
                      >
                        <Input
                          id={`inv-desc-${idx}`}
                          placeholder="Service or item description"
                          {...standaloneForm.register(`items.${idx}.description`)}
                        />
                      </FormField>
                    </div>
                    <FormField
                      id={`inv-sku-${idx}`}
                      label="SKU (optional)"
                      error={standaloneForm.formState.errors.items?.[idx]?.skuSnapshot?.message}
                    >
                      <Input
                        id={`inv-sku-${idx}`}
                        placeholder="Optional SKU"
                        {...standaloneForm.register(`items.${idx}.skuSnapshot`)}
                      />
                    </FormField>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <FormField
                      id={`inv-qty-${idx}`}
                      label="Qty"
                      required
                      error={standaloneForm.formState.errors.items?.[idx]?.quantity?.message}
                    >
                      <Input
                        id={`inv-qty-${idx}`}
                        type="number"
                        min={1}
                        step={1}
                        {...standaloneForm.register(`items.${idx}.quantity`, {
                          valueAsNumber: true,
                        })}
                      />
                    </FormField>
                    <FormField
                      id={`inv-price-${idx}`}
                      label="Unit price"
                      required
                      error={standaloneForm.formState.errors.items?.[idx]?.unitPrice?.message}
                    >
                      <Input
                        id={`inv-price-${idx}`}
                        type="text"
                        inputMode="decimal"
                        {...standaloneForm.register(`items.${idx}.unitPrice`)}
                      />
                    </FormField>
                    <FormField
                      id={`inv-disc-${idx}`}
                      label="Discount"
                      error={standaloneForm.formState.errors.items?.[idx]?.discountAmount?.message}
                    >
                      <Input
                        id={`inv-disc-${idx}`}
                        type="text"
                        inputMode="decimal"
                        {...standaloneForm.register(`items.${idx}.discountAmount`)}
                      />
                    </FormField>
                    <FormField
                      id={`inv-tax-${idx}`}
                      label="Tax"
                      error={standaloneForm.formState.errors.items?.[idx]?.taxAmount?.message}
                    >
                      <Input
                        id={`inv-tax-${idx}`}
                        type="text"
                        inputMode="decimal"
                        {...standaloneForm.register(`items.${idx}.taxAmount`)}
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
              ) : (
                <p className="border-t border-border pt-3 text-xs text-text-secondary">
                  Enter valid integer quantities and non-negative decimal amounts (discount cannot
                  exceed line subtotal) to preview totals.
                </p>
              )}
            </div>

            <FormField
              id="inv-notes"
              label="Notes"
              error={standaloneForm.formState.errors.notes?.message}
            >
              <Textarea
                id="inv-notes"
                placeholder="Optional invoice notes"
                {...standaloneForm.register('notes')}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isPending || (!isEditing && !canViewCustomers)}
              >
                {isPending ? 'Saving...' : isEditing ? 'Save draft' : 'Create invoice'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
