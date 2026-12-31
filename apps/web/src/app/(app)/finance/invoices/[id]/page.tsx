'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMoneyDisplay,
  type InvoicePaymentSummary,
  type PaymentMethod,
} from '@workspace/shared';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmationDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorState,
  FormField,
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
  Textarea,
  useToast,
} from '@workspace/ui';
import { getInvoice, issueInvoice, voidInvoice, voidPayment } from '../../../../../lib/finance-api';
import { InvoiceFormDialog } from '../../../../../modules/finance/invoices/invoice-form-dialog';
import { RecordPaymentDialog } from '../../../../../modules/finance/invoices/record-payment-dialog';
import { useAuth } from '../../../../../providers/auth-provider';

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank Transfer',
  CARD: 'Card',
  CHECK: 'Check',
  OTHER: 'Other',
};

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const invoiceId = params.id;
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const { toast } = useToast();

  const canView = permissions.includes('finance.invoice.view');
  const canViewSalesOrders = permissions.includes('sales.order.view');

  const [editOpen, setEditOpen] = React.useState(false);
  const [issueOpen, setIssueOpen] = React.useState(false);
  const [issueError, setIssueError] = React.useState<string | null>(null);
  // Dialog-scoped stable Idempotency-Key reused verbatim across retries until success.
  const [issueIdempotencyKey, setIssueIdempotencyKey] = React.useState(() => crypto.randomUUID());

  const [recordPaymentOpen, setRecordPaymentOpen] = React.useState(false);

  const [voidInvoiceOpen, setVoidInvoiceOpen] = React.useState(false);
  const [voidInvoiceReason, setVoidInvoiceReason] = React.useState('');
  const [voidInvoiceError, setVoidInvoiceError] = React.useState<string | null>(null);

  const [paymentToVoid, setPaymentToVoid] = React.useState<InvoicePaymentSummary | null>(null);
  const [voidPaymentReason, setVoidPaymentReason] = React.useState('');
  const [voidPaymentError, setVoidPaymentError] = React.useState<string | null>(null);

  const invoiceQuery = useQuery({
    queryKey: ['finance-invoice', invoiceId],
    enabled: Boolean(activeCompanyId && invoiceId && canView),
    queryFn: () => getInvoice(invoiceId),
  });

  const invalidateRelated = (salesOrderId: string | null) => {
    void queryClient.invalidateQueries({ queryKey: ['finance-invoice', invoiceId] });
    void queryClient.invalidateQueries({ queryKey: ['finance-invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['fin-invoices'] });
    void queryClient.invalidateQueries({ queryKey: ['finance-payments'] });
    void queryClient.invalidateQueries({ queryKey: ['finance-dashboard'] });
    if (salesOrderId) {
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-order', salesOrderId] });
    }
  };

  const openIssueDialog = () => {
    setIssueError(null);
    setIssueIdempotencyKey(crypto.randomUUID());
    setIssueOpen(true);
  };

  const openVoidInvoiceDialog = () => {
    setVoidInvoiceReason('');
    setVoidInvoiceError(null);
    setVoidInvoiceOpen(true);
  };

  const openVoidPaymentDialog = (payment: InvoicePaymentSummary) => {
    setPaymentToVoid(payment);
    setVoidPaymentReason('');
    setVoidPaymentError(null);
  };

  const issueMutation = useMutation({
    mutationFn: () => issueInvoice(invoiceId, issueIdempotencyKey),
    onSuccess: (updated) => {
      invalidateRelated(updated.salesOrderId);
      toast({ title: `Invoice ${updated.invoiceNumber} issued`, variant: 'success' });
      setIssueError(null);
      setIssueOpen(false);
      setIssueIdempotencyKey(crypto.randomUUID());
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : 'Unable to issue invoice.';
      setIssueError(message);
      toast({ title: 'Unable to issue invoice', description: message, variant: 'danger' });
    },
  });

  const voidInvoiceMutation = useMutation({
    mutationFn: () =>
      voidInvoice(invoiceId, {
        reason: voidInvoiceReason.trim() ? voidInvoiceReason.trim() : null,
      }),
    onSuccess: (updated) => {
      invalidateRelated(updated.salesOrderId);
      toast({ title: `Invoice ${updated.invoiceNumber} voided`, variant: 'success' });
      setVoidInvoiceReason('');
      setVoidInvoiceError(null);
      setVoidInvoiceOpen(false);
    },
    onError: (err) => {
      setVoidInvoiceError(err instanceof Error ? err.message : 'Unable to void invoice.');
    },
  });

  const voidPaymentMutation = useMutation({
    mutationFn: (paymentId: string) =>
      voidPayment(paymentId, {
        reason: voidPaymentReason.trim() ? voidPaymentReason.trim() : null,
      }),
    onSuccess: (voidedPayment) => {
      invalidateRelated(invoiceQuery.data?.salesOrderId ?? null);
      toast({
        title: `Payment ${voidedPayment.paymentNumber} voided`,
        variant: 'success',
      });
      setPaymentToVoid(null);
      setVoidPaymentReason('');
      setVoidPaymentError(null);
    },
    onError: (err) => {
      setVoidPaymentError(err instanceof Error ? err.message : 'Unable to void payment.');
    },
  });

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Invoice Details"
          actions={
            <Button asChild variant="outline" size="sm">
              <Link href="/finance/invoices">Back to invoices</Link>
            </Button>
          }
        />
        <ErrorState
          title="Restricted access"
          message="You do not have permission to view finance invoices."
        />
      </div>
    );
  }

  if (invoiceQuery.isLoading || !activeCompanyId) {
    return <LoadingState rows={6} label="Loading invoice..." />;
  }

  if (invoiceQuery.isError || !invoiceQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Invoice Details"
          actions={
            <Button asChild variant="outline" size="sm">
              <Link href="/finance/invoices">Back to invoices</Link>
            </Button>
          }
        />
        <ErrorState
          message={
            invoiceQuery.error instanceof Error
              ? invoiceQuery.error.message
              : 'Invoice not found or failed to load.'
          }
          onRetry={() => void invoiceQuery.refetch()}
        />
      </div>
    );
  }

  const invoice = invoiceQuery.data;
  const hasActivePayments = invoice.payments.some((payment) => payment.status === 'ACTIVE');
  const canVoidInvoice =
    (invoice.status === 'DRAFT' || invoice.status === 'ISSUED') && !hasActivePayments;
  const canRecordPayment = invoice.status === 'ISSUED' || invoice.status === 'PARTIALLY_PAID';

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Invoice ${invoice.invoiceNumber}`}
        description={`Customer: ${invoice.customerNameSnapshot}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={invoice.effectiveStatus} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="print:hidden"
              onClick={() => window.print()}
            >
              Print / PDF
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/finance/invoices">Back to list</Link>
            </Button>
            {invoice.status === 'DRAFT' ? (
              <>
                <PermissionGuard userPermissions={permissions} required="finance.invoice.update">
                  <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                    Edit Draft
                  </Button>
                </PermissionGuard>
                <PermissionGuard userPermissions={permissions} required="finance.invoice.issue">
                  <Button size="sm" onClick={openIssueDialog}>
                    Issue Invoice
                  </Button>
                </PermissionGuard>
              </>
            ) : null}
            {canRecordPayment ? (
              <PermissionGuard userPermissions={permissions} required="finance.payment.create">
                <Button size="sm" onClick={() => setRecordPaymentOpen(true)}>
                  Record Payment
                </Button>
              </PermissionGuard>
            ) : null}
            {canVoidInvoice ? (
              <PermissionGuard userPermissions={permissions} required="finance.invoice.void">
                <Button variant="danger" size="sm" onClick={openVoidInvoiceDialog}>
                  Void Invoice
                </Button>
              </PermissionGuard>
            ) : null}
          </div>
        }
      />

      {issueError ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
        >
          {issueError}
        </div>
      ) : null}

      {invoice.isOverdue ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
        >
          This invoice is overdue. Payment was due on <strong>{invoice.dueDate}</strong> with an
          outstanding balance of <strong>{formatMoneyDisplay(invoice.amountDue)}</strong>.
        </div>
      ) : null}

      {invoice.status === 'VOID' ? (
        <div className="rounded-[var(--radius-input)] border border-border bg-background/60 p-3 text-sm text-text-primary">
          This invoice has been voided and is excluded from receivables and revenue totals.
          {invoice.voidReason ? (
            <p className="mt-1 text-text-secondary">
              Reason: <span className="text-text-primary">{invoice.voidReason}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      {invoice.salesOrderId && invoice.salesOrderNumber ? (
        <div className="rounded-[var(--radius-input)] border border-info/30 bg-info/10 p-3 text-sm text-text-primary">
          Linked to Sales Order{' '}
          {canViewSalesOrders ? (
            <Link
              href={`/businessflow/sales-orders/${invoice.salesOrderId}`}
              className="font-mono font-semibold text-primary hover:underline"
            >
              {invoice.salesOrderNumber}
            </Link>
          ) : (
            <strong className="font-mono">{invoice.salesOrderNumber}</strong>
          )}
          .
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <Card>
          <CardHeader>
            <CardDescription>Status</CardDescription>
            <CardContent className="p-0 pt-1">
              <StatusBadge status={invoice.effectiveStatus} />
            </CardContent>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Issue Date</CardDescription>
            <CardTitle className="text-base">{invoice.issueDate}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Due Date</CardDescription>
            <CardTitle className={invoice.isOverdue ? 'text-base text-danger' : 'text-base'}>
              {invoice.dueDate}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Total Amount</CardDescription>
            <CardTitle className="text-base">{formatMoneyDisplay(invoice.totalAmount)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Amount Paid</CardDescription>
            <CardTitle className="text-base">{formatMoneyDisplay(invoice.amountPaid)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Balance Due</CardDescription>
            <CardTitle className={invoice.isOverdue ? 'text-base text-danger' : 'text-base'}>
              {formatMoneyDisplay(invoice.amountDue)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {invoice.customerEmailSnapshot || invoice.billingAddressSnapshot || invoice.notes ? (
        <Card>
          <CardHeader>
            <CardTitle>Invoice Snapshots &amp; Notes</CardTitle>
            <CardDescription>
              Customer billing details and notes captured on this invoice.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <p className="text-xs text-text-secondary">Customer Email</p>
              <p className="text-text-primary">{invoice.customerEmailSnapshot || '—'}</p>
            </div>
            <div>
              <p className="text-xs text-text-secondary">Billing Address</p>
              <p className="whitespace-pre-line text-text-primary">
                {invoice.billingAddressSnapshot || '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-text-secondary">Notes</p>
              <p className="whitespace-pre-line text-text-primary">{invoice.notes || '—'}</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Line Item Snapshots</CardTitle>
          <CardDescription>
            Historical descriptions, SKUs, quantities, pricing, discounts, and taxes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Description</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead>Unit Price</TableHead>
                <TableHead>Discount</TableHead>
                <TableHead>Tax</TableHead>
                <TableHead className="text-right">Line Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoice.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium text-text-primary">
                    {item.description}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{item.skuSnapshot || '—'}</TableCell>
                  <TableCell>{item.quantity}</TableCell>
                  <TableCell>{formatMoneyDisplay(item.unitPrice)}</TableCell>
                  <TableCell>{formatMoneyDisplay(item.discountAmount)}</TableCell>
                  <TableCell>{formatMoneyDisplay(item.taxAmount)}</TableCell>
                  <TableCell className="text-right font-medium">
                    {formatMoneyDisplay(item.totalAmount)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="ml-auto max-w-xs space-y-1 border-t border-border pt-3 text-sm">
            <div className="flex justify-between">
              <span className="text-text-secondary">Subtotal</span>
              <span>{formatMoneyDisplay(invoice.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-secondary">Discount</span>
              <span>{formatMoneyDisplay(invoice.discountAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-secondary">Tax</span>
              <span>{formatMoneyDisplay(invoice.taxAmount)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-1 font-semibold text-text-primary">
              <span>Total</span>
              <span>{formatMoneyDisplay(invoice.totalAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-secondary">Paid</span>
              <span>{formatMoneyDisplay(invoice.amountPaid)}</span>
            </div>
            <div
              className={`flex justify-between border-t border-border pt-1 font-semibold ${
                invoice.isOverdue ? 'text-danger' : 'text-text-primary'
              }`}
            >
              <span>Balance Due</span>
              <span>{formatMoneyDisplay(invoice.amountDue)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Payments History</CardTitle>
              <CardDescription>
                Recorded collections and voided payment reversals for this invoice.
              </CardDescription>
            </div>
            {canRecordPayment ? (
              <PermissionGuard userPermissions={permissions} required="finance.payment.create">
                <Button size="sm" variant="outline" onClick={() => setRecordPaymentOpen(true)}>
                  Record Payment
                </Button>
              </PermissionGuard>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {invoice.payments.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Payment #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Void Reason</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoice.payments.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="font-mono text-xs font-medium">
                      {payment.paymentNumber}
                    </TableCell>
                    <TableCell>{payment.paymentDate}</TableCell>
                    <TableCell>{PAYMENT_METHOD_LABELS[payment.paymentMethod]}</TableCell>
                    <TableCell className="text-text-secondary">
                      {payment.reference || '—'}
                    </TableCell>
                    <TableCell className="font-medium">
                      {formatMoneyDisplay(payment.amount)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={payment.status} />
                    </TableCell>
                    <TableCell className="max-w-xs text-xs text-text-secondary">
                      {payment.voidReason || '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {payment.status === 'ACTIVE' ? (
                        <PermissionGuard
                          userPermissions={permissions}
                          required="finance.payment.void"
                        >
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openVoidPaymentDialog(payment)}
                          >
                            Void Payment
                          </Button>
                        </PermissionGuard>
                      ) : (
                        <span className="text-xs text-text-secondary">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-text-secondary">No payments recorded for this invoice yet.</p>
          )}
        </CardContent>
      </Card>

      <InvoiceFormDialog open={editOpen} onOpenChange={setEditOpen} invoice={invoice} />

      <ConfirmationDialog
        open={issueOpen}
        onOpenChange={(open) => {
          setIssueOpen(open);
          if (!open && issueError) {
            setIssueError(null);
          }
        }}
        title="Issue invoice?"
        description={`Issuing ${invoice.invoiceNumber} finalizes its line items and recognizes ${formatMoneyDisplay(invoice.totalAmount)} in accounts receivable.`}
        confirmLabel="Issue Invoice"
        isLoading={issueMutation.isPending}
        onConfirm={() => issueMutation.mutate()}
      />

      <RecordPaymentDialog
        open={recordPaymentOpen}
        onOpenChange={setRecordPaymentOpen}
        invoice={{
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          amountDue: invoice.amountDue,
          totalAmount: invoice.totalAmount,
          amountPaid: invoice.amountPaid,
        }}
      />

      <Dialog
        open={voidInvoiceOpen}
        onOpenChange={(open) => {
          if (!voidInvoiceMutation.isPending) {
            setVoidInvoiceOpen(open);
            if (!open) {
              setVoidInvoiceError(null);
            }
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Void Invoice {invoice.invoiceNumber}?</DialogTitle>
            <DialogDescription>
              This marks the invoice as void and excludes it from receivables and revenue totals.
              This action cannot be undone.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {voidInvoiceError ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                {voidInvoiceError}
              </div>
            ) : null}

            <FormField id="void-invoice-reason" label="Reason (optional)">
              <Textarea
                id="void-invoice-reason"
                maxLength={500}
                placeholder="Explain why this invoice is being voided..."
                value={voidInvoiceReason}
                onChange={(e) => setVoidInvoiceReason(e.target.value)}
              />
            </FormField>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={voidInvoiceMutation.isPending}
              onClick={() => setVoidInvoiceOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={voidInvoiceMutation.isPending}
              disabled={voidInvoiceMutation.isPending}
              onClick={() => voidInvoiceMutation.mutate()}
            >
              Void Invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(paymentToVoid)}
        onOpenChange={(open) => {
          if (!open && !voidPaymentMutation.isPending) {
            setPaymentToVoid(null);
            setVoidPaymentError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Void Payment {paymentToVoid?.paymentNumber ?? ''}?
            </DialogTitle>
            <DialogDescription>
              Voiding this payment of{' '}
              {paymentToVoid ? formatMoneyDisplay(paymentToVoid.amount) : '—'} restores the balance
              due on invoice <span className="font-mono">{invoice.invoiceNumber}</span>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {voidPaymentError ? (
              <div
                role="alert"
                className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                {voidPaymentError}
              </div>
            ) : null}

            <FormField id="void-payment-reason" label="Reason (optional)">
              <Textarea
                id="void-payment-reason"
                maxLength={500}
                placeholder="Explain why this payment is being voided..."
                value={voidPaymentReason}
                onChange={(e) => setVoidPaymentReason(e.target.value)}
              />
            </FormField>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={voidPaymentMutation.isPending}
              onClick={() => setPaymentToVoid(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={voidPaymentMutation.isPending}
              disabled={voidPaymentMutation.isPending || !paymentToVoid}
              onClick={() => {
                if (paymentToVoid) {
                  voidPaymentMutation.mutate(paymentToVoid.id);
                }
              }}
            >
              Void Payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
