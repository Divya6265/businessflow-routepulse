'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoneyDisplay, type BillingCycle } from '@workspace/shared';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmationDialog,
  EmptyState,
  LoadingState,
  PageHeader,
  PermissionGuard,
  StatusBadge,
} from '@workspace/ui';
import {
  cancelCompanySubscription,
  changeSubscriptionPlan,
  createRazorpayOrder,
  getCompanySubscription,
  listBillingPlans,
  resumeCompanySubscription,
  verifyRazorpayPayment,
} from '../../../lib/billing-api';
import { useAuth } from '../../../providers/auth-provider';

interface RazorpayCheckoutResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpayCheckoutResponse) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function QuotaBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-medium">
          {used} / {limit}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={pct >= 90 ? 'h-full bg-danger' : 'h-full bg-primary'}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function BillingContent() {
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();
  const canManage = permissions.includes('billing.subscription.manage');

  const [cycle, setCycle] = React.useState<BillingCycle>('MONTHLY');
  const [confirmCancelOpen, setConfirmCancelOpen] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const subQuery = useQuery({
    queryKey: ['billing-subscription', activeCompanyId],
    enabled: Boolean(activeCompanyId),
    queryFn: () => getCompanySubscription(),
  });

  const plansQuery = useQuery({
    queryKey: ['billing-plans', activeCompanyId],
    enabled: Boolean(activeCompanyId),
    queryFn: () => listBillingPlans(),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['billing-subscription', activeCompanyId] });
  };

  const changeMutation = useMutation({
    mutationFn: (planSlug: string) => changeSubscriptionPlan({ planSlug, billingCycle: cycle }),
    onSuccess: async () => {
      setActionError(null);
      await refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Plan change failed.'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelCompanySubscription(),
    onSuccess: async () => {
      setActionError(null);
      setConfirmCancelOpen(false);
      await refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Cancel failed.'),
  });

  const resumeMutation = useMutation({
    mutationFn: () => resumeCompanySubscription(),
    onSuccess: async () => {
      setActionError(null);
      await refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Resume failed.'),
  });

  const razorpayMutation = useMutation({
    mutationFn: async (planSlug: string) => {
      const order = await createRazorpayOrder({ planSlug, billingCycle: cycle });
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay checkout script.');
      }
      await new Promise<void>((resolve, reject) => {
        const checkout = new window.Razorpay!({
          key: order.keyId,
          amount: order.amountMinorUnits,
          currency: order.currency,
          name: 'BusinessFlow + RoutePulse',
          description: `${order.planName} (${order.billingCycle})`,
          order_id: order.orderId,
          handler: async (resp) => {
            try {
              await verifyRazorpayPayment({
                razorpayOrderId: resp.razorpay_order_id,
                razorpayPaymentId: resp.razorpay_payment_id,
                razorpaySignature: resp.razorpay_signature,
              });
              resolve();
            } catch (err) {
              reject(err);
            }
          },
        });
        checkout.open();
      });
    },
    onSuccess: async () => {
      setActionError(null);
      await refresh();
    },
    onError: (err) =>
      setActionError(err instanceof Error ? err.message : 'Razorpay checkout failed.'),
  });

  if (subQuery.isLoading || plansQuery.isLoading) {
    return <LoadingState rows={4} label="Loading billing details..." />;
  }

  if (subQuery.isError || !subQuery.data) {
    return (
      <EmptyState
        title="Could not load subscription"
        description="Please try again."
        action={<Button onClick={() => subQuery.refetch()}>Retry</Button>}
      />
    );
  }

  const sub = subQuery.data;
  const plans = plansQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing & Plans"
        description="Manage your subscription plan, billing cycle, and tenant resource quotas."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant={cycle === 'MONTHLY' ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setCycle('MONTHLY')}
            >
              Monthly
            </Button>
            <Button
              variant={cycle === 'YEARLY' ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setCycle('YEARLY')}
            >
              Yearly
            </Button>
          </div>
        }
      />

      {actionError ? (
        <div
          role="alert"
          className="rounded-md border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          {actionError}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-base">Current Plan</CardTitle>
            <StatusBadge status={sub.status} />
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-semibold">{sub.plan.name}</span>
              <span className="font-mono text-muted-foreground">{sub.billingCycle}</span>
            </div>
            <div className="text-xs text-muted-foreground">
              Current period ends {new Date(sub.currentPeriodEnd).toLocaleDateString()}
            </div>
            {sub.cancelAtPeriodEnd ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5 text-xs">
                <span>Cancellation scheduled at period end.</span>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={resumeMutation.isPending}
                    onClick={() => resumeMutation.mutate()}
                  >
                    Resume
                  </Button>
                ) : null}
              </div>
            ) : canManage ? (
              <Button variant="outline" size="sm" onClick={() => setConfirmCancelOpen(true)}>
                Cancel at period end
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Resource Quotas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <QuotaBar
              label="Active Team Members"
              used={sub.usage.usersCount}
              limit={sub.plan.maxUsers}
            />
            <QuotaBar
              label="Warehouses"
              used={sub.usage.warehousesCount}
              limit={sub.plan.maxWarehouses}
            />
            <QuotaBar
              label="Drivers"
              used={sub.usage.driversCount}
              limit={sub.plan.maxDrivers}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((plan) => {
          const isCurrent = plan.slug === sub.plan.slug && sub.billingCycle === cycle;
          const price = cycle === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice;
          return (
            <Card key={plan.id} className={isCurrent ? 'border-primary' : undefined}>
              <CardHeader className="space-y-1">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg">{plan.name}</CardTitle>
                  {isCurrent ? <Badge variant="primary">Current</Badge> : null}
                </div>
                <div className="font-mono text-2xl font-semibold">
                  ${formatMoneyDisplay(price)}
                  <span className="text-xs font-normal text-muted-foreground">
                    /{cycle === 'YEARLY' ? 'yr' : 'mo'}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <p className="text-muted-foreground">{plan.description}</p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  <li>Up to {plan.maxUsers} team members</li>
                  <li>Up to {plan.maxWarehouses} warehouses</li>
                  <li>Up to {plan.maxDrivers} drivers</li>
                </ul>
                {canManage ? (
                  <div className="space-y-2">
                    <Button
                      className="w-full"
                      variant={isCurrent ? 'outline' : 'primary'}
                      disabled={isCurrent || changeMutation.isPending || razorpayMutation.isPending}
                      onClick={() => changeMutation.mutate(plan.slug)}
                    >
                      {isCurrent ? 'Active Plan' : `Switch to ${plan.name}`}
                    </Button>
                    {!isCurrent ? (
                      <Button
                        className="w-full"
                        variant="outline"
                        size="sm"
                        disabled={razorpayMutation.isPending || changeMutation.isPending}
                        onClick={() => razorpayMutation.mutate(plan.slug)}
                      >
                        {razorpayMutation.isPending ? 'Opening Razorpay...' : 'Pay with Razorpay'}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <ConfirmationDialog
        open={confirmCancelOpen}
        onOpenChange={setConfirmCancelOpen}
        title="Cancel subscription?"
        description="Your company will keep full access until the end of the current billing period."
        confirmLabel="Schedule Cancellation"
        onConfirm={() => cancelMutation.mutate()}
      />
    </div>
  );
}

export default function BillingPage() {
  const { permissions } = useAuth();
  return (
    <PermissionGuard
      userPermissions={permissions}
      required="billing.subscription.view"
      fallback={
        <EmptyState
          title="Access restricted"
          description="You do not have permission to view billing and subscription details."
        />
      }
    >
      <BillingContent />
    </PermissionGuard>
  );
}
