'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  ErrorState,
  LoadingState,
  PageHeader,
  PermissionGuard,
} from '@workspace/ui';
import { getFinanceDashboard } from '../../../lib/finance-api';
import { FinanceDashboardView } from '../../../modules/finance/finance-dashboard-view';
import { useAuth } from '../../../providers/auth-provider';

export default function FinanceOverviewPage() {
  const { activeCompanyId, permissions } = useAuth();
  const [appliedFrom, setAppliedFrom] = useState('');
  const [appliedTo, setAppliedTo] = useState('');

  const canViewReport = permissions.includes('finance.report.view');
  const canViewInvoices = permissions.includes('finance.invoice.view');
  const canViewExpenses = permissions.includes('finance.expense.view');

  const dashboardQuery = useQuery({
    queryKey: ['finance-dashboard', activeCompanyId, appliedFrom, appliedTo],
    enabled: Boolean(activeCompanyId && canViewReport),
    queryFn: () =>
      getFinanceDashboard({
        from: appliedFrom || undefined,
        to: appliedTo || undefined,
      }),
  });

  const headerActions =
    canViewInvoices || canViewExpenses ? (
      <>
        <PermissionGuard userPermissions={permissions} required="finance.invoice.view">
          <Button asChild variant="outline" size="sm">
            <Link href="/finance/invoices">Invoices</Link>
          </Button>
        </PermissionGuard>
        <PermissionGuard userPermissions={permissions} required="finance.expense.view">
          <Button asChild variant="outline" size="sm">
            <Link href="/finance/expenses">Expenses</Link>
          </Button>
        </PermissionGuard>
      </>
    ) : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finance Overview & P&L"
        description="Revenue, collections, receivables aging, recorded expenses, and accrual vs cash net profit."
        actions={headerActions}
      />

      {!canViewReport ? (
        <ErrorState
          title="Restricted access"
          message="You do not have permission to view the finance overview and P&L report."
        />
      ) : !activeCompanyId || dashboardQuery.isLoading ? (
        <LoadingState rows={6} label="Loading finance overview..." />
      ) : dashboardQuery.isError ? (
        <ErrorState
          title="Unable to load finance overview"
          message={
            dashboardQuery.error instanceof Error
              ? dashboardQuery.error.message
              : 'Failed to load finance dashboard metrics.'
          }
          onRetry={() => void dashboardQuery.refetch()}
        />
      ) : dashboardQuery.data ? (
        <FinanceDashboardView
          data={dashboardQuery.data}
          from={appliedFrom}
          to={appliedTo}
          onDateRangeChange={(nextFrom, nextTo) => {
            setAppliedFrom(nextFrom);
            setAppliedTo(nextTo);
          }}
          onClearDates={() => {
            setAppliedFrom('');
            setAppliedTo('');
          }}
          canViewInvoices={canViewInvoices}
          canViewExpenses={canViewExpenses}
        />
      ) : null}
    </div>
  );
}
