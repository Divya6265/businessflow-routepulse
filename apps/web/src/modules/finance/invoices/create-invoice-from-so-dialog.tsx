'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMoneyDisplay,
  INVOICE_ELIGIBLE_SO_STATUSES,
  InvoiceDateSchema,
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
  ErrorState,
  FormField,
  Input,
  LoadingState,
  SelectInput,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  useToast,
} from '@workspace/ui';
import { listSalesOrders } from '../../../lib/businessflow-api';
import {
  createInvoiceFromSalesOrder,
  getInvoiceableSalesOrderItems,
} from '../../../lib/finance-api';
import { useAuth } from '../../../providers/auth-provider';

export interface CreateInvoiceFromSoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSalesOrderId?: string;
  onCreated?: (invoice: InvoiceDetail) => void;
}

const ELIGIBLE_STATUS_SET = new Set<string>(INVOICE_ELIGIBLE_SO_STATUSES);

function todayUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysUtcIsoDate(baseIsoDate: string, days: number): string {
  const [year, month, day] = baseIsoDate.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day + days));
  return utcDate.toISOString().slice(0, 10);
}

export function CreateInvoiceFromSoDialog({
  open,
  onOpenChange,
  initialSalesOrderId,
  onCreated,
}: CreateInvoiceFromSoDialogProps) {
  const { activeCompanyId, permissions } = useAuth();
  const canViewSalesOrders = permissions.includes('sales.order.view');
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [selectedSalesOrderId, setSelectedSalesOrderId] = React.useState(
    initialSalesOrderId ?? '',
  );
  const [invoiceNumber, setInvoiceNumber] = React.useState('');
  const [issueDate, setIssueDate] = React.useState(todayUtcIsoDate);
  const [dueDate, setDueDate] = React.useState(() => addDaysUtcIsoDate(todayUtcIsoDate(), 30));
  const [notes, setNotes] = React.useState('');
  const [lineQuantities, setLineQuantities] = React.useState<Record<string, string>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  // Dialog-scoped stable Idempotency-Key reused verbatim across retries until success.
  const [idempotencyKey, setIdempotencyKey] = React.useState(() => crypto.randomUUID());

  const wasOpenRef = React.useRef(false);
  const initializedForSoRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      const today = todayUtcIsoDate();
      setSelectedSalesOrderId(initialSalesOrderId ?? '');
      setInvoiceNumber('');
      setIssueDate(today);
      setDueDate(addDaysUtcIsoDate(today, 30));
      setNotes('');
      setLineQuantities({});
      setSubmitError(null);
      setIdempotencyKey(crypto.randomUUID());
      initializedForSoRef.current = null;
    }
    wasOpenRef.current = open;
  }, [open, initialSalesOrderId]);

  const salesOrdersQuery = useQuery({
    queryKey: ['bf-sales-orders', activeCompanyId, 'invoice-eligible-options'],
    enabled: Boolean(activeCompanyId && open && canViewSalesOrders && !initialSalesOrderId),
    queryFn: () => listSalesOrders({ page: 1, limit: 100 }),
  });

  const eligibleSalesOrders = React.useMemo(
    () => (salesOrdersQuery.data?.data ?? []).filter((so) => ELIGIBLE_STATUS_SET.has(so.status)),
    [salesOrdersQuery.data],
  );

  const invoiceableQuery = useQuery({
    queryKey: ['finance-invoiceable-so', activeCompanyId, selectedSalesOrderId],
    enabled: Boolean(activeCompanyId && open && selectedSalesOrderId),
    queryFn: () => getInvoiceableSalesOrderItems(selectedSalesOrderId),
  });

  React.useEffect(() => {
    const data = invoiceableQuery.data;
    if (!data || !open) {
      return;
    }
    if (initializedForSoRef.current === data.salesOrderId) {
      return;
    }
    const defaults: Record<string, string> = {};
    for (const item of data.items) {
      defaults[item.salesOrderItemId] = String(item.remainingQuantity);
    }
    setLineQuantities(defaults);
    initializedForSoRef.current = data.salesOrderId;
  }, [invoiceableQuery.data, open]);

  const createMutation = useMutation({
    mutationFn: (payload: Parameters<typeof createInvoiceFromSalesOrder>[0]) =>
      createInvoiceFromSalesOrder(payload, idempotencyKey),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['finance-invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['fin-invoices'] });
      void queryClient.invalidateQueries({
        queryKey: ['bf-sales-order', saved.salesOrderId ?? selectedSalesOrderId],
      });
      void queryClient.invalidateQueries({ queryKey: ['finance-dashboard'] });
      void queryClient.invalidateQueries({
        queryKey: ['finance-invoiceable-so', activeCompanyId, selectedSalesOrderId],
      });
      toast({
        title: `Draft invoice ${saved.invoiceNumber} created`,
        variant: 'success',
      });
      setIdempotencyKey(crypto.randomUUID());
      setSubmitError(null);
      onOpenChange(false);
      onCreated?.(saved);
    },
    onError: (err) => {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to create invoice from sales order.',
      );
    },
  });

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    if (!selectedSalesOrderId) {
      setSubmitError('Please select a sales order.');
      return;
    }
    if (!InvoiceDateSchema.safeParse(issueDate).success) {
      setSubmitError('Issue date must be a valid YYYY-MM-DD date.');
      return;
    }
    if (!InvoiceDateSchema.safeParse(dueDate).success) {
      setSubmitError('Due date must be a valid YYYY-MM-DD date.');
      return;
    }
    if (dueDate < issueDate) {
      setSubmitError('Due date must be on or after issue date.');
      return;
    }

    const invoiceable = invoiceableQuery.data;
    if (!invoiceable) {
      setSubmitError('Sales order line items have not finished loading.');
      return;
    }

    const selectedLines: Array<{ salesOrderItemId: string; quantity: number }> = [];
    for (const item of invoiceable.items) {
      const rawValue = (lineQuantities[item.salesOrderItemId] ?? '').trim();
      const parsedQty = rawValue === '' ? 0 : Number(rawValue);
      if (!Number.isInteger(parsedQty) || parsedQty < 0) {
        setSubmitError(`Quantity for ${item.skuSnapshot} must be a whole integer of 0 or more.`);
        return;
      }
      if (parsedQty > item.remainingQuantity) {
        setSubmitError(
          `Quantity for ${item.skuSnapshot} cannot exceed remaining invoiceable quantity (${item.remainingQuantity}).`,
        );
        return;
      }
      if (parsedQty > 0) {
        selectedLines.push({
          salesOrderItemId: item.salesOrderItemId,
          quantity: parsedQty,
        });
      }
    }

    if (selectedLines.length === 0) {
      setSubmitError('Enter a quantity greater than 0 for at least one line item.');
      return;
    }

    createMutation.mutate({
      salesOrderId: selectedSalesOrderId,
      invoiceNumber: invoiceNumber.trim() || undefined,
      issueDate,
      dueDate,
      notes: notes.trim() ? notes.trim() : null,
      items: selectedLines,
    });
  };

  const hasRemainingLines = Boolean(
    invoiceableQuery.data?.items.some((item) => item.remainingQuantity > 0),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Create Invoice from Sales Order</DialogTitle>
          <DialogDescription>
            Allocate full or partial remaining quantities from an eligible sales order into a new
            draft invoice.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {submitError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {submitError}
            </div>
          ) : null}

          {initialSalesOrderId ? (
            <div className="rounded-[var(--radius-input)] border border-border bg-background/40 p-3 text-sm">
              <p className="text-xs text-text-secondary">Selected Sales Order</p>
              <p className="font-medium text-text-primary">
                {invoiceableQuery.data
                  ? `${invoiceableQuery.data.salesOrderNumber} — ${invoiceableQuery.data.customerName}`
                  : initialSalesOrderId}
              </p>
            </div>
          ) : !canViewSalesOrders ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-3 text-sm text-text-primary"
            >
              You need <span className="font-mono">sales.order.view</span> to browse sales orders,
              or open this dialog directly from a sales order detail page.
            </div>
          ) : (
            <FormField id="inv-from-so-select" label="Sales order" required>
              <SelectInput
                id="inv-from-so-select"
                value={selectedSalesOrderId || undefined}
                onValueChange={(value) => {
                  setSelectedSalesOrderId(value);
                  setLineQuantities({});
                  setSubmitError(null);
                  initializedForSoRef.current = null;
                }}
                placeholder={
                  salesOrdersQuery.isLoading ? 'Loading sales orders...' : 'Select sales order'
                }
                options={eligibleSalesOrders.map((so) => ({
                  value: so.id,
                  label: `${so.orderNumber} — ${so.customerName} (${so.status.replace(/_/g, ' ')})`,
                }))}
              />
            </FormField>
          )}

          {salesOrdersQuery.isError && !initialSalesOrderId && canViewSalesOrders ? (
            <ErrorState
              message={
                salesOrdersQuery.error instanceof Error
                  ? salesOrdersQuery.error.message
                  : 'Failed to load eligible sales orders.'
              }
              onRetry={() => void salesOrdersQuery.refetch()}
            />
          ) : null}

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="inv-from-so-issue-date" label="Issue date" required>
              <DatePicker
                id="inv-from-so-issue-date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
              />
            </FormField>
            <FormField id="inv-from-so-due-date" label="Due date" required>
              <DatePicker
                id="inv-from-so-due-date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </FormField>
            <FormField id="inv-from-so-number" label="Invoice # (optional)">
              <Input
                id="inv-from-so-number"
                placeholder="Auto-generated if blank"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
              />
            </FormField>
          </div>

          {selectedSalesOrderId ? (
            <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-text-primary">Invoiceable Line Items</p>
                  <p className="text-xs text-text-secondary">
                    Set quantity to <span className="font-mono">0</span> to skip a line.
                  </p>
                </div>
                {invoiceableQuery.data ? (
                  <p className="text-xs text-text-secondary">
                    Order Total:{' '}
                    <span className="font-semibold text-text-primary">
                      {formatMoneyDisplay(invoiceableQuery.data.totalAmount)}
                    </span>
                  </p>
                ) : null}
              </div>

              {invoiceableQuery.isLoading ? (
                <LoadingState rows={3} label="Loading invoiceable items..." />
              ) : invoiceableQuery.isError ? (
                <ErrorState
                  message={
                    invoiceableQuery.error instanceof Error
                      ? invoiceableQuery.error.message
                      : 'Failed to load invoiceable items for this sales order.'
                  }
                  onRetry={() => void invoiceableQuery.refetch()}
                />
              ) : invoiceableQuery.data ? (
                <>
                  {!hasRemainingLines ? (
                    <div className="rounded-[var(--radius-input)] border border-info/30 bg-info/10 p-3 text-sm text-text-primary">
                      All lines on sales order{' '}
                      <strong className="font-mono">
                        {invoiceableQuery.data.salesOrderNumber}
                      </strong>{' '}
                      have already been fully invoiced.
                    </div>
                  ) : null}

                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead>SKU</TableHead>
                        <TableHead>Unit Price</TableHead>
                        <TableHead>Ordered</TableHead>
                        <TableHead>Invoiced</TableHead>
                        <TableHead>Remaining</TableHead>
                        <TableHead className="w-28">Invoice Qty</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invoiceableQuery.data.items.map((item) => (
                        <TableRow key={item.salesOrderItemId}>
                          <TableCell>
                            <p className="font-medium text-text-primary">
                              {item.productNameSnapshot}
                            </p>
                            <p className="text-xs text-text-secondary">
                              {item.variantNameSnapshot}
                            </p>
                          </TableCell>
                          <TableCell className="font-mono text-xs">{item.skuSnapshot}</TableCell>
                          <TableCell>{formatMoneyDisplay(item.unitPrice)}</TableCell>
                          <TableCell>{item.orderedQuantity}</TableCell>
                          <TableCell>{item.invoicedQuantity}</TableCell>
                          <TableCell className="font-medium">{item.remainingQuantity}</TableCell>
                          <TableCell>
                            <Input
                              aria-label={`Invoice quantity for ${item.skuSnapshot}`}
                              type="number"
                              min={0}
                              max={item.remainingQuantity}
                              step={1}
                              disabled={item.remainingQuantity === 0}
                              value={lineQuantities[item.salesOrderItemId] ?? '0'}
                              onChange={(e) => {
                                const next = e.target.value;
                                setLineQuantities((prev) => ({
                                  ...prev,
                                  [item.salesOrderItemId]: next,
                                }));
                              }}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              ) : null}
            </div>
          ) : null}

          <FormField id="inv-from-so-notes" label="Notes">
            <Textarea
              id="inv-from-so-notes"
              placeholder="Optional invoice notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </FormField>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                createMutation.isPending ||
                !selectedSalesOrderId ||
                invoiceableQuery.isLoading ||
                invoiceableQuery.isError ||
                !hasRemainingLines
              }
            >
              {createMutation.isPending ? 'Creating...' : 'Create draft invoice'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
