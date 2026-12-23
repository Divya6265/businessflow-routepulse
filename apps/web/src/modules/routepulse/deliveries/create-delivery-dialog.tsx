'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DeliveryDetail,
  DeliveryStatus,
  SalesOrderSummary,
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
import { getSalesOrder, listSalesOrders } from '../../../lib/businessflow-api';
import { createDelivery, getDelivery, listDeliveries } from '../../../lib/routepulse-api';
import { useAuth } from '../../../providers/auth-provider';

const ELIGIBLE_SO_STATUSES = ['CONFIRMED', 'PROCESSING', 'PARTIALLY_DELIVERED'] as const;
const ELIGIBLE_SO_STATUS_SET = new Set<string>(ELIGIBLE_SO_STATUSES);
const NON_ALLOCATING_STATUSES = new Set<DeliveryStatus>(['CANCELLED', 'RETURNED']);

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface CreateDeliveryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSalesOrderId?: string;
  onCreated?: (delivery: DeliveryDetail) => void;
}

export function CreateDeliveryDialog({
  open,
  onOpenChange,
  initialSalesOrderId,
  onCreated,
}: CreateDeliveryDialogProps) {
  const queryClient = useQueryClient();
  const { activeCompanyId } = useAuth();
  const { toast } = useToast();

  const [salesOrderId, setSalesOrderId] = React.useState('');
  const [deliveryDate, setDeliveryDate] = React.useState(getTodayIsoDate);
  const [recipientName, setRecipientName] = React.useState('');
  const [recipientPhone, setRecipientPhone] = React.useState('');
  const [deliveryAddress, setDeliveryAddress] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [quantities, setQuantities] = React.useState<Record<string, number>>({});
  const [error, setError] = React.useState<string | null>(null);
  // Stable Idempotency-Key held for the current submission attempt and rotated only on dialog open, payload edit, or success.
  const [idempotencyKey, setIdempotencyKey] = React.useState(() => crypto.randomUUID());

  const wasOpenRef = React.useRef(false);
  const initializedSoKeyRef = React.useRef<string | null>(null);
  const openSessionRef = React.useRef(0);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      openSessionRef.current += 1;
      initializedSoKeyRef.current = null;
      setSalesOrderId(initialSalesOrderId ?? '');
      setDeliveryDate(getTodayIsoDate());
      setRecipientName('');
      setRecipientPhone('');
      setDeliveryAddress('');
      setNotes('');
      setQuantities({});
      setError(null);
      setIdempotencyKey(crypto.randomUUID());
    }
    wasOpenRef.current = open;
  }, [open, initialSalesOrderId]);

  const eligibleOrdersQuery = useQuery({
    queryKey: ['bf-sales-orders', activeCompanyId, 'delivery-eligible'],
    enabled: Boolean(open && activeCompanyId),
    queryFn: async (): Promise<SalesOrderSummary[]> => {
      const results = await Promise.all(
        ELIGIBLE_SO_STATUSES.map((status) => listSalesOrders({ status, page: 1, limit: 100 })),
      );
      const map = new Map<string, SalesOrderSummary>();
      for (const page of results) {
        for (const order of page.data) {
          map.set(order.id, order);
        }
      }
      return Array.from(map.values()).sort((a, b) => {
        const dateCmp = b.orderDate.localeCompare(a.orderDate);
        return dateCmp !== 0 ? dateCmp : a.orderNumber.localeCompare(b.orderNumber);
      });
    },
  });

  const selectedOrderQuery = useQuery({
    queryKey: ['bf-sales-order', activeCompanyId, salesOrderId],
    enabled: Boolean(open && activeCompanyId && salesOrderId),
    queryFn: () => getSalesOrder(salesOrderId),
  });

  const allocationsQuery = useQuery({
    queryKey: ['rp-so-allocations', activeCompanyId, salesOrderId],
    enabled: Boolean(open && activeCompanyId && salesOrderId),
    queryFn: async (): Promise<Record<string, number>> => {
      const listRes = await listDeliveries({ salesOrderId, page: 1, limit: 100 });
      const activeDeliveries = listRes.data.filter((d) => !NON_ALLOCATING_STATUSES.has(d.status));
      if (activeDeliveries.length === 0) {
        return {};
      }
      const details = await Promise.all(activeDeliveries.map((d) => getDelivery(d.id)));
      const totals: Record<string, number> = {};
      for (const detail of details) {
        for (const item of detail.items) {
          totals[item.salesOrderItemId] = (totals[item.salesOrderItemId] ?? 0) + item.quantity;
        }
      }
      return totals;
    },
  });

  const orderOptions = React.useMemo(() => {
    const list = [...(eligibleOrdersQuery.data ?? [])];
    const selectedOrder = selectedOrderQuery.data;
    if (
      selectedOrder &&
      ELIGIBLE_SO_STATUS_SET.has(selectedOrder.status) &&
      !list.some((o) => o.id === selectedOrder.id)
    ) {
      list.unshift(selectedOrder);
    }
    return list.map((o) => ({
      value: o.id,
      label: `${o.orderNumber} — ${o.customerName} (${o.status.replace(/_/g, ' ')})`,
    }));
  }, [eligibleOrdersQuery.data, selectedOrderQuery.data]);

  const selectedOrder = selectedOrderQuery.data;
  const allocatedMap = allocationsQuery.data;
  const allocationsReady = allocationsQuery.isSuccess || allocationsQuery.isError;

  React.useEffect(() => {
    if (!open || !selectedOrder || !allocationsReady) {
      return;
    }
    const initKey = `${openSessionRef.current}:${selectedOrder.id}`;
    if (initializedSoKeyRef.current === initKey) {
      return;
    }
    initializedSoKeyRef.current = initKey;

    const nextQuantities: Record<string, number> = {};
    for (const item of selectedOrder.items) {
      const allocated = allocatedMap?.[item.id] ?? 0;
      nextQuantities[item.id] = Math.max(0, item.quantity - allocated);
    }
    setQuantities(nextQuantities);
    setRecipientName((prev) => prev || selectedOrder.customerName);
  }, [open, selectedOrder, allocationsReady, allocatedMap]);

  const rotateKey = React.useCallback(() => {
    setIdempotencyKey(crypto.randomUUID());
  }, []);

  const mutation = useMutation({
    mutationFn: () => {
      const items = (selectedOrder?.items ?? [])
        .map((item) => ({
          salesOrderItemId: item.id,
          quantity: quantities[item.id] ?? 0,
        }))
        .filter((entry) => entry.quantity > 0);

      return createDelivery(
        {
          salesOrderId,
          deliveryDate: deliveryDate || undefined,
          deliveryAddressSnapshot: deliveryAddress.trim() ? deliveryAddress.trim() : null,
          recipientName: recipientName.trim() ? recipientName.trim() : null,
          recipientPhone: recipientPhone.trim() ? recipientPhone.trim() : null,
          notes: notes.trim() ? notes.trim() : null,
          items,
        },
        idempotencyKey,
      );
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['rp-deliveries'] });
      void queryClient.invalidateQueries({ queryKey: ['rp-so-allocations'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-order', created.salesOrderId] });
      void queryClient.invalidateQueries({
        queryKey: ['bf-sales-order', activeCompanyId, created.salesOrderId],
      });
      void queryClient.invalidateQueries({ queryKey: ['bf-sales-orders'] });
      toast({
        title: `Delivery ${created.deliveryNumber} created`,
        variant: 'success',
      });
      setIdempotencyKey(crypto.randomUUID());
      onCreated?.(created);
      onOpenChange(false);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Failed to create delivery.');
    },
  });

  const handleSalesOrderChange = (nextSoId: string) => {
    setSalesOrderId(nextSoId);
    setQuantities({});
    setRecipientName('');
    setError(null);
    initializedSoKeyRef.current = null;
    rotateKey();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!salesOrderId) {
      setError('Please select an eligible sales order.');
      return;
    }
    if (!selectedOrder) {
      setError('Sales order details are still loading. Please wait a moment.');
      return;
    }
    if (!ELIGIBLE_SO_STATUS_SET.has(selectedOrder.status)) {
      setError(
        `Sales order ${selectedOrder.orderNumber} is in status ${selectedOrder.status} and is not eligible for delivery.`,
      );
      return;
    }
    if (deliveryDate && !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) {
      setError('Delivery date must be in YYYY-MM-DD format.');
      return;
    }

    const activeLines = selectedOrder.items
      .map((item) => ({
        item,
        qty: quantities[item.id] ?? 0,
        allocated: allocatedMap?.[item.id] ?? 0,
        remaining: Math.max(0, item.quantity - (allocatedMap?.[item.id] ?? 0)),
      }))
      .filter((entry) => entry.qty !== 0);

    if (activeLines.length === 0) {
      setError('Enter a positive quantity for at least one line item.');
      return;
    }

    for (const entry of activeLines) {
      if (!Number.isInteger(entry.qty) || entry.qty < 1) {
        setError(`Quantity for ${entry.item.skuSnapshot} must be a positive whole integer.`);
        return;
      }
      if (allocationsQuery.isSuccess && entry.qty > entry.remaining) {
        setError(
          `Quantity for ${entry.item.skuSnapshot} (${entry.qty}) exceeds remaining allocatable quantity (${entry.remaining}).`,
        );
        return;
      }
      if (!allocationsQuery.isSuccess && entry.qty > entry.item.quantity) {
        setError(
          `Quantity for ${entry.item.skuSnapshot} (${entry.qty}) exceeds ordered quantity (${entry.item.quantity}).`,
        );
        return;
      }
    }

    setError(null);
    mutation.mutate();
  };

  const isLoadingItems =
    Boolean(salesOrderId) && (selectedOrderQuery.isLoading || allocationsQuery.isLoading);

  const selectedSoIneligible =
    Boolean(selectedOrder) && !ELIGIBLE_SO_STATUS_SET.has(selectedOrder!.status);

  const allLinesFullyAllocated =
    Boolean(selectedOrder) &&
    allocationsQuery.isSuccess &&
    selectedOrder!.items.every((item) => item.quantity - (allocatedMap?.[item.id] ?? 0) <= 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!mutation.isPending) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create Delivery</DialogTitle>
          <DialogDescription>
            Allocate full or partial line-item quantities from an eligible sales order. Retries
            reuse the same idempotency key safely.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {error}
            </div>
          ) : null}

          {eligibleOrdersQuery.isError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-3 text-sm text-text-primary"
            >
              Unable to load eligible sales orders:{' '}
              {eligibleOrdersQuery.error instanceof Error
                ? eligibleOrdersQuery.error.message
                : 'Request failed.'}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="create-del-so"
              label="Sales order"
              required
              hint="Only CONFIRMED, PROCESSING, or PARTIALLY DELIVERED orders are eligible."
            >
              <SelectInput
                id="create-del-so"
                value={salesOrderId || undefined}
                onValueChange={handleSalesOrderChange}
                placeholder={
                  eligibleOrdersQuery.isLoading ? 'Loading orders...' : 'Select sales order'
                }
                disabled={eligibleOrdersQuery.isLoading || mutation.isPending}
                options={orderOptions}
              />
            </FormField>

            <FormField id="create-del-date" label="Delivery date">
              <DatePicker
                id="create-del-date"
                value={deliveryDate}
                disabled={mutation.isPending}
                onChange={(e) => {
                  setDeliveryDate(e.target.value);
                  rotateKey();
                }}
              />
            </FormField>
          </div>

          {selectedOrderQuery.isError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              {selectedOrderQuery.error instanceof Error
                ? selectedOrderQuery.error.message
                : 'Failed to load sales order details.'}
            </div>
          ) : null}

          {selectedSoIneligible && selectedOrder ? (
            <div
              role="alert"
              className="rounded-[var(--radius-input)] border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
            >
              Sales order {selectedOrder.orderNumber} is currently{' '}
              <strong>{selectedOrder.status.replace(/_/g, ' ')}</strong> and cannot be scheduled
              for delivery.
            </div>
          ) : null}

          {salesOrderId ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-text-primary">Line-item allocation</p>
                {selectedOrder ? (
                  <p className="text-xs text-text-secondary">
                    Warehouse: {selectedOrder.warehouseName}
                  </p>
                ) : null}
              </div>

              {allocationsQuery.isError ? (
                <div className="rounded-[var(--radius-input)] border border-warning/30 bg-warning/10 p-2.5 text-xs text-text-primary">
                  Could not load existing delivery allocations; showing ordered quantities. Server
                  validation will still enforce remaining allocatable stock.
                </div>
              ) : null}

              {allLinesFullyAllocated ? (
                <div className="rounded-[var(--radius-input)] border border-info/30 bg-info/10 p-3 text-sm text-text-primary">
                  All line items on this sales order are already allocated to existing deliveries.
                </div>
              ) : null}

              {isLoadingItems ? (
                <div className="rounded-[var(--radius-input)] border border-border p-4 text-sm text-text-secondary">
                  Loading order line items and remaining quantities...
                </div>
              ) : selectedOrder ? (
                <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-3">
                  {selectedOrder.items.map((item) => {
                    const allocated = allocatedMap?.[item.id] ?? 0;
                    const hasAllocations = allocationsQuery.isSuccess;
                    const remaining = hasAllocations
                      ? Math.max(0, item.quantity - allocated)
                      : item.quantity;

                    return (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-3 last:border-b-0 last:pb-0"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-text-primary">
                            {item.productNameSnapshot}
                          </p>
                          <p className="text-xs text-text-secondary">{item.variantNameSnapshot}</p>
                          <p className="font-mono text-xs text-text-secondary">
                            {item.skuSnapshot} • Ordered: {item.quantity}
                            {hasAllocations
                              ? ` • Allocated: ${allocated} • Remaining: ${remaining}`
                              : ''}
                          </p>
                        </div>
                        <Input
                          aria-label={`Delivery quantity for ${item.skuSnapshot}`}
                          type="number"
                          min={0}
                          max={remaining}
                          step={1}
                          disabled={mutation.isPending || remaining === 0 || selectedSoIneligible}
                          value={quantities[item.id] ?? 0}
                          onChange={(e) => {
                            const next = Number.parseInt(e.target.value, 10);
                            setQuantities((prev) => ({
                              ...prev,
                              [item.id]: Number.isNaN(next) ? 0 : next,
                            }));
                            rotateKey();
                          }}
                          className="w-24"
                        />
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="create-del-recipient" label="Recipient name">
              <Input
                id="create-del-recipient"
                maxLength={120}
                placeholder="Contact receiving this delivery"
                value={recipientName}
                disabled={mutation.isPending}
                onChange={(e) => {
                  setRecipientName(e.target.value);
                  rotateKey();
                }}
              />
            </FormField>

            <FormField id="create-del-phone" label="Recipient phone">
              <Input
                id="create-del-phone"
                maxLength={40}
                placeholder="e.g. +1 555 0100"
                value={recipientPhone}
                disabled={mutation.isPending}
                onChange={(e) => {
                  setRecipientPhone(e.target.value);
                  rotateKey();
                }}
              />
            </FormField>
          </div>

          <FormField id="create-del-address" label="Delivery address">
            <Textarea
              id="create-del-address"
              maxLength={500}
              rows={2}
              placeholder="Street address, suite, city, postal code"
              value={deliveryAddress}
              disabled={mutation.isPending}
              onChange={(e) => {
                setDeliveryAddress(e.target.value);
                rotateKey();
              }}
            />
          </FormField>

          <FormField id="create-del-notes" label="Delivery notes">
            <Textarea
              id="create-del-notes"
              maxLength={1000}
              rows={2}
              placeholder="Optional drop-off instructions"
              value={notes}
              disabled={mutation.isPending}
              onChange={(e) => {
                setNotes(e.target.value);
                rotateKey();
              }}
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
            <Button
              type="submit"
              disabled={
                mutation.isPending ||
                isLoadingItems ||
                selectedSoIneligible ||
                allLinesFullyAllocated ||
                !salesOrderId
              }
            >
              {mutation.isPending ? 'Creating...' : 'Create Delivery'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
