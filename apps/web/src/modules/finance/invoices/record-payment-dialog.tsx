'use client';

import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  formatMoneyDisplay,
  InvoiceDateSchema,
  normalizeMoneyString,
  parseMoneyToMinorUnits,
  PaymentMethodSchema,
  PositiveMoneyStringSchema,
  type PaymentMethod,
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
import { recordPayment } from '../../../lib/finance-api';

export interface RecordPaymentDialogInvoice {
  id: string;
  invoiceNumber: string;
  amountDue: string;
  totalAmount: string;
  amountPaid: string;
}

export interface RecordPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: RecordPaymentDialogInvoice;
}

const PAYMENT_METHOD_OPTIONS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Card' },
  { value: 'CHECK', label: 'Check' },
  { value: 'OTHER', label: 'Other' },
];

function todayUtcIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function RecordPaymentDialog({
  open,
  onOpenChange,
  invoice,
}: RecordPaymentDialogProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [amount, setAmount] = React.useState(invoice.amountDue);
  const [paymentDate, setPaymentDate] = React.useState(todayUtcIsoDate);
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>('BANK_TRANSFER');
  const [reference, setReference] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [amountError, setAmountError] = React.useState<string | null>(null);
  const [dateError, setDateError] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  // Dialog-scoped stable Idempotency-Key reused verbatim across retries until success.
  const [idempotencyKey, setIdempotencyKey] = React.useState(() => crypto.randomUUID());

  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setAmount(invoice.amountDue);
      setPaymentDate(todayUtcIsoDate());
      setPaymentMethod('BANK_TRANSFER');
      setReference('');
      setNotes('');
      setAmountError(null);
      setDateError(null);
      setSubmitError(null);
      setIdempotencyKey(crypto.randomUUID());
    }
    wasOpenRef.current = open;
  }, [open, invoice.amountDue]);

  const mutation = useMutation({
    mutationFn: (payload: Parameters<typeof recordPayment>[0]) =>
      recordPayment(payload, idempotencyKey),
    onSuccess: (payment) => {
      void queryClient.invalidateQueries({ queryKey: ['finance-invoice', invoice.id] });
      void queryClient.invalidateQueries({ queryKey: ['finance-invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['fin-invoices'] });
      void queryClient.invalidateQueries({ queryKey: ['finance-payments'] });
      void queryClient.invalidateQueries({ queryKey: ['finance-dashboard'] });
      toast({
        title: `Payment ${payment.paymentNumber} recorded`,
        variant: 'success',
      });
      setIdempotencyKey(crypto.randomUUID());
      setSubmitError(null);
      onOpenChange(false);
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Unable to record payment.');
    },
  });

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAmountError(null);
    setDateError(null);
    setSubmitError(null);

    const parsedAmount = PositiveMoneyStringSchema.safeParse(amount);
    if (!parsedAmount.success) {
      setAmountError(parsedAmount.error.issues[0]?.message ?? 'Enter a valid payment amount.');
      return;
    }

    try {
      const paymentMinor = parseMoneyToMinorUnits(parsedAmount.data);
      const dueMinor = parseMoneyToMinorUnits(invoice.amountDue);
      if (paymentMinor > dueMinor) {
        setAmountError(
          `Payment amount cannot exceed balance due (${formatMoneyDisplay(invoice.amountDue)}).`,
        );
        return;
      }
    } catch {
      setAmountError('Enter a valid decimal payment amount.');
      return;
    }

    const parsedDate = InvoiceDateSchema.safeParse(paymentDate);
    if (!parsedDate.success) {
      setDateError(parsedDate.error.issues[0]?.message ?? 'Enter a valid payment date.');
      return;
    }

    const parsedMethod = PaymentMethodSchema.safeParse(paymentMethod);
    if (!parsedMethod.success) {
      setSubmitError('Select a valid payment method.');
      return;
    }

    mutation.mutate({
      invoiceId: invoice.id,
      amount: normalizeMoneyString(parsedAmount.data),
      paymentDate: parsedDate.data,
      paymentMethod: parsedMethod.data,
      reference: reference.trim() ? reference.trim() : null,
      notes: notes.trim() ? notes.trim() : null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record Payment</DialogTitle>
          <DialogDescription>
            Record a full or partial payment against invoice{' '}
            <span className="font-mono">{invoice.invoiceNumber}</span>.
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

          <div className="grid grid-cols-3 gap-3 rounded-[var(--radius-input)] border border-border bg-background/40 p-3 text-sm">
            <div>
              <span className="text-xs text-text-secondary">Total</span>
              <p className="font-medium text-text-primary">
                {formatMoneyDisplay(invoice.totalAmount)}
              </p>
            </div>
            <div>
              <span className="text-xs text-text-secondary">Paid</span>
              <p className="font-medium text-text-primary">
                {formatMoneyDisplay(invoice.amountPaid)}
              </p>
            </div>
            <div>
              <span className="text-xs text-text-secondary">Balance Due</span>
              <p className="font-semibold text-primary">
                {formatMoneyDisplay(invoice.amountDue)}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="pay-amount" label="Payment amount" required error={amountError ?? undefined}>
              <Input
                id="pay-amount"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (amountError) {
                    setAmountError(null);
                  }
                }}
              />
            </FormField>

            <FormField id="pay-date" label="Payment date" required error={dateError ?? undefined}>
              <DatePicker
                id="pay-date"
                value={paymentDate}
                onChange={(e) => {
                  setPaymentDate(e.target.value);
                  if (dateError) {
                    setDateError(null);
                  }
                }}
              />
            </FormField>
          </div>

          <FormField id="pay-method" label="Payment method" required>
            <SelectInput
              id="pay-method"
              value={paymentMethod}
              onValueChange={(value) => setPaymentMethod(value as PaymentMethod)}
              options={PAYMENT_METHOD_OPTIONS}
            />
          </FormField>

          <FormField id="pay-reference" label="Reference (optional)">
            <Input
              id="pay-reference"
              maxLength={120}
              placeholder="Wire ref, check #, receipt ID..."
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </FormField>

          <FormField id="pay-notes" label="Notes (optional)">
            <Textarea
              id="pay-notes"
              maxLength={1000}
              placeholder="Optional payment notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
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
              {mutation.isPending ? 'Recording...' : 'Record payment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
