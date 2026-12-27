'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { FinanceDashboardSummary, PaymentMethod } from '@workspace/shared';
import { formatSignedMoneyDisplay } from '@workspace/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DatePicker,
  EmptyState,
  FormField,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@workspace/ui';
import { formatAggregateMoneyDisplay } from '../../lib/dashboard-api';

export interface FinanceDashboardViewProps {
  data: FinanceDashboardSummary;
  from: string;
  to: string;
  onDateRangeChange: (from: string, to: string) => void;
  onClearDates: () => void;
  canViewInvoices: boolean;
  canViewExpenses: boolean;
}

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank Transfer',
  CARD: 'Card',
  CHECK: 'Check',
  OTHER: 'Other',
};

function formatSignedCurrency(value: string): string {
  const formatted = formatSignedMoneyDisplay(value);
  return formatted.startsWith('-') ? `-$${formatted.slice(1)}` : `$${formatted}`;
}

function formatPeriodSubtitle(periodFrom: string | null, periodTo: string | null): string {
  if (periodFrom && periodTo) {
    return `${periodFrom} to ${periodTo}`;
  }
  if (periodFrom) {
    return `From ${periodFrom}`;
  }
  if (periodTo) {
    return `Through ${periodTo}`;
  }
  return 'All time';
}

function parseIsoDateToUtcDay(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return null;
  }
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function computeDaysOverdue(dueDate: string): number | null {
  const dueDay = parseIsoDateToUtcDay(dueDate);
  if (dueDay === null) {
    return null;
  }
  const now = new Date();
  const todayUtcDay = Math.floor(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86_400_000,
  );
  const diff = todayUtcDay - dueDay;
  return diff > 0 ? diff : 0;
}

export function FinanceDashboardView({
  data,
  from,
  to,
  onDateRangeChange,
  onClearDates,
  canViewInvoices,
  canViewExpenses,
}: FinanceDashboardViewProps) {
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [dateError, setDateError] = useState<string | null>(null);

  useEffect(() => {
    setDraftFrom(from);
    setDraftTo(to);
    setDateError(null);
  }, [from, to]);

  const periodSubtitle = formatPeriodSubtitle(data.periodFrom, data.periodTo);
  const accrualDisplay = formatSignedMoneyDisplay(data.netProfitAccrual);
  const cashDisplay = formatSignedMoneyDisplay(data.netProfitCash);
  const isAccrualNegative = accrualDisplay.startsWith('-');
  const isCashNegative = cashDisplay.startsWith('-');

  const hasActiveFilter = Boolean(from || to);
  const hasDraftInput = Boolean(draftFrom || draftTo);

  const agingRows = [
    { key: 'current', label: 'Current', bucket: data.arAging.current, tone: 'neutral' as const },
    {
      key: 'days1To30',
      label: '1–30 Days',
      bucket: data.arAging.days1To30,
      tone: 'warning' as const,
    },
    {
      key: 'days31To60',
      label: '31–60 Days',
      bucket: data.arAging.days31To60,
      tone: 'warning' as const,
    },
    {
      key: 'days61To90',
      label: '61–90 Days',
      bucket: data.arAging.days61To90,
      tone: 'danger' as const,
    },
    {
      key: 'days90Plus',
      label: '90+ Days',
      bucket: data.arAging.days90Plus,
      tone: 'danger' as const,
    },
  ];

  function handleApplyDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draftFrom && draftTo && draftFrom > draftTo) {
      setDateError('End date must be on or after start date.');
      return;
    }
    setDateError(null);
    onDateRangeChange(draftFrom, draftTo);
  }

  function handleClear() {
    setDraftFrom('');
    setDraftTo('');
    setDateError(null);
    onClearDates();
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-6">
          <form
            onSubmit={handleApplyDates}
            noValidate
            className="flex flex-col gap-4 md:flex-row md:items-end"
          >
            <div className="grid flex-1 gap-4 sm:grid-cols-2">
              <FormField label="From" id="finance-period-from">
                <DatePicker
                  id="finance-period-from"
                  value={draftFrom}
                  hasError={Boolean(dateError)}
                  onChange={(event) => {
                    setDraftFrom(event.target.value);
                    if (dateError) {
                      setDateError(null);
                    }
                  }}
                />
              </FormField>

              <FormField
                label="To"
                id="finance-period-to"
                error={dateError ?? undefined}
              >
                <DatePicker
                  id="finance-period-to"
                  value={draftTo}
                  hasError={Boolean(dateError)}
                  onChange={(event) => {
                    setDraftTo(event.target.value);
                    if (dateError) {
                      setDateError(null);
                    }
                  }}
                />
              </FormField>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Button type="submit" size="sm">
                Apply
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hasActiveFilter && !hasDraftInput}
                onClick={handleClear}
              >
                Clear
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <section aria-labelledby="finance-kpis-heading" className="space-y-4">
        <h2 id="finance-kpis-heading" className="sr-only">
          Key financial metrics
        </h2>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader>
              <CardDescription>Total Invoiced</CardDescription>
              <CardTitle className="text-2xl font-semibold tabular-nums">
                ${formatAggregateMoneyDisplay(data.totalInvoiced)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-text-secondary">{periodSubtitle}</CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription>Total Collected</CardDescription>
              <CardTitle className="text-2xl font-semibold tabular-nums">
                ${formatAggregateMoneyDisplay(data.totalCollected)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-text-secondary">
              Active payments · {periodSubtitle}
            </CardContent>
          </Card>

          <Card className={data.overdueCount > 0 ? 'border-danger/40' : undefined}>
            <CardHeader>
              <CardDescription>AR Outstanding</CardDescription>
              <CardTitle className="text-2xl font-semibold tabular-nums">
                ${formatAggregateMoneyDisplay(data.arOutstanding)}
              </CardTitle>
            </CardHeader>
            <CardContent
              className={`text-xs tabular-nums ${
                data.overdueCount > 0 ? 'text-danger' : 'text-text-secondary'
              }`}
            >
              {data.overdueCount} overdue · ${formatAggregateMoneyDisplay(data.overdueAmount)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription>Recorded Expenses</CardDescription>
              <CardTitle className="text-2xl font-semibold tabular-nums">
                ${formatAggregateMoneyDisplay(data.totalRecordedExpenses)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-text-secondary">{periodSubtitle}</CardContent>
          </Card>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card className={isAccrualNegative ? 'border-danger/40' : undefined}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardDescription>Net Operating Profit (Accrual Basis)</CardDescription>
                <Badge variant={isAccrualNegative ? 'danger' : 'info'}>Accrual</Badge>
              </div>
              <CardTitle
                className={`text-2xl font-semibold tabular-nums ${
                  isAccrualNegative ? 'text-danger' : 'text-text-primary'
                }`}
              >
                {formatSignedCurrency(data.netProfitAccrual)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-text-secondary">
              {data.profitBasisLabels.accrual} · {periodSubtitle}
            </CardContent>
          </Card>

          <Card className={isCashNegative ? 'border-danger/40' : undefined}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardDescription>Net Operating Profit (Cash Basis)</CardDescription>
                <Badge variant={isCashNegative ? 'danger' : 'success'}>Cash</Badge>
              </div>
              <CardTitle
                className={`text-2xl font-semibold tabular-nums ${
                  isCashNegative ? 'text-danger' : 'text-text-primary'
                }`}
              >
                {formatSignedCurrency(data.netProfitCash)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-text-secondary">
              {data.profitBasisLabels.cash} · {periodSubtitle}
            </CardContent>
          </Card>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>AR Aging Summary</CardTitle>
            <CardDescription>
              Open receivables grouped by days past invoice due date.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bucket</TableHead>
                  <TableHead className="text-right">Invoices</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {agingRows.map(({ key, label, bucket, tone }) => (
                  <TableRow key={key}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <span>{label}</span>
                        {bucket.count > 0 && key !== 'current' ? (
                          <Badge variant={tone}>Overdue</Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{bucket.count}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      ${formatAggregateMoneyDisplay(bucket.amount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div className="space-y-1">
              <CardTitle>Top Overdue Invoices</CardTitle>
              <CardDescription>
                Highest-priority past-due invoices requiring collection follow-up.
              </CardDescription>
            </div>
            {canViewInvoices ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/finance/invoices">View invoices</Link>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {data.topOverdueInvoices.length === 0 ? (
              <EmptyState
                title="No overdue invoices"
                description="All open invoices are within their payment terms."
              />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.topOverdueInvoices.map((inv) => {
                  const daysOverdue = computeDaysOverdue(inv.dueDate);
                  const overdueLabel =
                    daysOverdue !== null && daysOverdue > 0
                      ? `${daysOverdue} ${daysOverdue === 1 ? 'day' : 'days'} overdue`
                      : 'Overdue';

                  return (
                    <li
                      key={inv.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 space-y-0.5">
                        {canViewInvoices ? (
                          <Link
                            href={`/finance/invoices/${inv.id}`}
                            className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-sm"
                          >
                            {inv.invoiceNumber}
                          </Link>
                        ) : (
                          <span className="font-medium text-text-primary">{inv.invoiceNumber}</span>
                        )}
                        <p className="text-xs text-text-secondary">
                          {inv.customerNameSnapshot} · Due {inv.dueDate}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant="danger">{overdueLabel}</Badge>
                        <span className="font-medium text-text-primary tabular-nums">
                          ${formatAggregateMoneyDisplay(inv.amountDue)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent Payments</CardTitle>
            <CardDescription>Latest recorded invoice payments in this workspace.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.recentPayments.length === 0 ? (
              <EmptyState
                title="No recent payments"
                description="Payments recorded against invoices will appear here."
              />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.recentPayments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {canViewInvoices ? (
                          <Link
                            href={`/finance/invoices/${payment.invoiceId}`}
                            className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-sm"
                          >
                            {payment.invoiceNumber}
                          </Link>
                        ) : (
                          <span className="font-medium text-text-primary">
                            {payment.invoiceNumber}
                          </span>
                        )}
                        <Badge variant="neutral">
                          {PAYMENT_METHOD_LABELS[payment.paymentMethod]}
                        </Badge>
                      </div>
                      <p className="text-xs text-text-secondary">
                        {payment.customerName} · {payment.paymentDate}
                      </p>
                    </div>
                    <span className="font-medium text-text-primary tabular-nums">
                      ${formatAggregateMoneyDisplay(payment.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div className="space-y-1">
              <CardTitle>Recent Expenses</CardTitle>
              <CardDescription>Latest operating expenses in this workspace.</CardDescription>
            </div>
            {canViewExpenses ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/finance/expenses">View expenses</Link>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {data.recentExpenses.length === 0 ? (
              <EmptyState
                title="No recent expenses"
                description="Operating expenses logged in Finance will appear here."
              />
            ) : (
              <ul className="divide-y divide-border text-sm">
                {data.recentExpenses.map((expense) => (
                  <li
                    key={expense.id}
                    className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {canViewExpenses ? (
                          <Link
                            href="/finance/expenses"
                            className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-sm"
                          >
                            {expense.expenseNumber}
                          </Link>
                        ) : (
                          <span className="font-medium text-text-primary">
                            {expense.expenseNumber}
                          </span>
                        )}
                        <StatusBadge status={expense.status} />
                      </div>
                      <p className="text-xs text-text-secondary">
                        {expense.vendorName} · {expense.categoryName} · {expense.expenseDate}
                      </p>
                    </div>
                    <span className="font-medium text-text-primary tabular-nums">
                      ${formatAggregateMoneyDisplay(expense.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
