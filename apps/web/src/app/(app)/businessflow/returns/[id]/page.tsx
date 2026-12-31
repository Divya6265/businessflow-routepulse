'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoneyDisplay, type RefundMethod } from '@workspace/shared';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmationDialog,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  PermissionGuard,
  SelectInput,
  StatusBadge,
  Textarea,
} from '@workspace/ui';
import {
  approveSalesReturn,
  cancelSalesReturn,
  getSalesReturn,
  receiveSalesReturn,
  refundSalesReturn,
  rejectSalesReturn,
} from '../../../../../lib/businessflow-api';
import { useAuth } from '../../../../../providers/auth-provider';

const REFUND_METHOD_OPTIONS: Array<{ value: RefundMethod; label: string }> = [
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CASH', label: 'Cash' },
  { value: 'STORE_CREDIT', label: 'Store Credit' },
  { value: 'OTHER', label: 'Other' },
];

function ReturnDetailContent() {
  const params = useParams<{ id: string }>();
  const returnId = params.id;
  const queryClient = useQueryClient();
  const { activeCompanyId, permissions } = useAuth();

  const canApprove = permissions.includes('sales.return.approve');
  const canCreate = permissions.includes('sales.return.create');
  const canReceive = permissions.includes('sales.return.receive');
  const canRefund = permissions.includes('sales.return.refund');

  const [actionError, setActionError] = React.useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState('');
  const [cancelOpen, setCancelOpen] = React.useState(false);

  const [refundOpen, setRefundOpen] = React.useState(false);
  const [refundMethod, setRefundMethod] = React.useState<RefundMethod>('CARD');
  const [refundReference, setRefundReference] = React.useState('');
  const [refundNotes, setRefundNotes] = React.useState('');
  const refundIdemRef = React.useRef('');

  const returnQuery = useQuery({
    queryKey: ['bf-return', activeCompanyId, returnId],
    enabled: Boolean(activeCompanyId && returnId),
    queryFn: () => getSalesReturn(returnId),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['bf-return', activeCompanyId, returnId] });
    await queryClient.invalidateQueries({ queryKey: ['bf-returns'] });
    await queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
  };

  const approveMutation = useMutation({
    mutationFn: () => approveSalesReturn(returnId),
    onSuccess: async () => {
      setActionError(null);
      await refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Approve failed.'),
  });

  const rejectMutation = useMutation({
    mutationFn: () => rejectSalesReturn(returnId, { reason: rejectReason.trim() || null }),
    onSuccess: async () => {
      setActionError(null);
      setRejectOpen(false);
      await refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Reject failed.'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelSalesReturn(returnId),
    onSuccess: async () => {
      setActionError(null);
      setCancelOpen(false);
      await refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Cancel failed.'),
  });

  const receiveMutation = useMutation({
    mutationFn: () => receiveSalesReturn(returnId),
    onSuccess: async () => {
      setActionError(null);
      await refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Receive failed.'),
  });

  const refundMutation = useMutation({
    mutationFn: () =>
      refundSalesReturn(
        returnId,
        {
          refundMethod,
          refundReference: refundReference.trim() || null,
          notes: refundNotes.trim() || null,
        },
        refundIdemRef.current || undefined,
      ),
    onSuccess: async () => {
      setActionError(null);
      setRefundOpen(false);
      await refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Refund failed.'),
  });

  if (returnQuery.isLoading) {
    return <LoadingState rows={5} label="Loading return details..." />;
  }

  if (returnQuery.isError || !returnQuery.data) {
    return (
      <EmptyState
        title="Return not found"
        description="This return authorization could not be loaded."
        action={
          <Link href="/businessflow/returns">
            <Button variant="outline">Back to Returns</Button>
          </Link>
        }
      />
    );
  }

  const rma = returnQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={rma.returnNumber}
        description={`Order ${rma.salesOrderNumber} • ${rma.customerName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={rma.status} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="print:hidden"
              onClick={() => window.print()}
            >
              Print / PDF
            </Button>
            {canApprove && rma.status === 'REQUESTED' ? (
              <>
                <Button onClick={() => approveMutation.mutate()} disabled={approveMutation.isPending}>
                  Approve
                </Button>
                <Button variant="danger" onClick={() => setRejectOpen(true)}>
                  Reject
                </Button>
              </>
            ) : null}
            {canReceive && rma.status === 'APPROVED' ? (
              <Button onClick={() => receiveMutation.mutate()} disabled={receiveMutation.isPending}>
                Receive & Restock
              </Button>
            ) : null}
            {canRefund && rma.status === 'RECEIVED' ? (
              <Button
                onClick={() => {
                  refundIdemRef.current =
                    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                      ? crypto.randomUUID()
                      : `refund-${Date.now()}`;
                  setRefundOpen(true);
                }}
              >
                Issue Refund
              </Button>
            ) : null}
            {canCreate && (rma.status === 'REQUESTED' || rma.status === 'APPROVED') ? (
              <Button variant="outline" onClick={() => setCancelOpen(true)}>
                Cancel
              </Button>
            ) : null}
          </div>
        }
      />

      {actionError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Return Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Sales Order</span>
              <Link
                href={`/businessflow/sales-orders/${rma.salesOrderId}`}
                className="font-mono text-primary hover:underline"
              >
                {rma.salesOrderNumber}
              </Link>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Warehouse</span>
              <span>{rma.warehouseName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Reason</span>
              <span>{rma.reason.replace(/_/g, ' ')}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Notes</span>
              <span className="text-right">{rma.notes ?? '—'}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Refund Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Refund Amount</span>
              <span className="font-mono font-medium">
                ${formatMoneyDisplay(rma.refundAmount)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Method</span>
              <span>{rma.refundMethod ? rma.refundMethod.replace(/_/g, ' ') : '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Reference</span>
              <span className="font-mono">{rma.refundReference ?? '—'}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Return Items ({rma.items.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="divide-y rounded-md border">
            {rma.items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="font-medium">{item.productNameSnapshot}</div>
                  <div className="text-xs text-muted-foreground">
                    SKU: {item.skuSnapshot} • Restock: {item.restock ? 'Yes' : 'No'}
                  </div>
                </div>
                <div className="text-right text-sm">
                  <div>
                    Qty {item.quantity} × ${formatMoneyDisplay(item.unitPriceSnapshot)}
                  </div>
                  <div className="font-mono font-medium">
                    ${formatMoneyDisplay(item.lineTotal)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Return Request</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="reject-reason" className="text-sm font-medium">
              Reason (optional)
            </label>
            <Textarea
              id="reject-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={rejectMutation.isPending}
              onClick={() => rejectMutation.mutate()}
            >
              Reject Return
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refundOpen} onOpenChange={setRefundOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue Customer Refund</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Full refund value: <strong className="font-mono">${formatMoneyDisplay(rma.refundAmount)}</strong>
            </p>
            <div className="space-y-1.5">
              <label htmlFor="refund-method" className="text-sm font-medium">
                Refund Method
              </label>
              <SelectInput
                id="refund-method"
                value={refundMethod}
                onValueChange={(v) => setRefundMethod(v as RefundMethod)}
                options={REFUND_METHOD_OPTIONS}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="refund-ref" className="text-sm font-medium">
                Reference (optional)
              </label>
              <Input
                id="refund-ref"
                value={refundReference}
                onChange={(e) => setRefundReference(e.target.value)}
                placeholder="Transaction / credit memo ID"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="refund-notes" className="text-sm font-medium">
                Notes (optional)
              </label>
              <Textarea
                id="refund-notes"
                value={refundNotes}
                onChange={(e) => setRefundNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundOpen(false)}>
              Cancel
            </Button>
            <Button disabled={refundMutation.isPending} onClick={() => refundMutation.mutate()}>
              {refundMutation.isPending ? 'Processing...' : 'Confirm Refund'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel return?"
        description="This RMA will be marked CANCELLED and its quantities will become returnable again."
        confirmLabel="Cancel Return"
        onConfirm={() => cancelMutation.mutate()}
      />
    </div>
  );
}

export default function ReturnDetailPage() {
  const { permissions } = useAuth();
  return (
    <PermissionGuard
      userPermissions={permissions}
      required="sales.return.view"
      fallback={
        <EmptyState
          title="Access restricted"
          description="You do not have permission to view this return authorization."
        />
      }
    >
      <ReturnDetailContent />
    </PermissionGuard>
  );
}
