'use client';

import * as React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PurchaseOrderDetail, WarehouseSummary } from '@workspace/shared';
import {
  Button,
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
import { receivePurchaseOrder } from '../../../lib/businessflow-api';

interface ReceivePoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: PurchaseOrderDetail;
  warehouses: WarehouseSummary[];
}

export function ReceivePoDialog({ open, onOpenChange, order, warehouses }: ReceivePoDialogProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [warehouseId, setWarehouseId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [quantities, setQuantities] = React.useState<Record<string, number>>({});
  const [error, setError] = React.useState<string | null>(null);
  // Stable Idempotency-Key rotated only when dialog opens, payload changes, or receipt succeeds.
  const [idempotencyKey, setIdempotencyKey] = React.useState(() => crypto.randomUUID());

  const activeWarehouses = React.useMemo(
    () => warehouses.filter((w) => w.status === 'ACTIVE'),
    [warehouses],
  );

  const receivableItems = React.useMemo(
    () => order.items.filter((item) => item.quantity - item.receivedQuantity > 0),
    [order.items],
  );

  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      setWarehouseId(order.defaultWarehouseId ?? '');
      setNotes('');
      const initial: Record<string, number> = {};
      for (const item of receivableItems) {
        initial[item.id] = item.quantity - item.receivedQuantity;
      }
      setQuantities(initial);
      setError(null);
      setIdempotencyKey(crypto.randomUUID());
    }
    wasOpenRef.current = open;
  }, [open, order.defaultWarehouseId, receivableItems]);

  const mutation = useMutation({
    mutationFn: () => {
      const items = receivableItems
        .map((item) => ({
          purchaseOrderItemId: item.id,
          quantity: quantities[item.id] ?? 0,
        }))
        .filter((i) => i.quantity > 0);

      return receivePurchaseOrder(
        order.id,
        {
          warehouseId: warehouseId || undefined,
          notes: notes.trim() ? notes.trim() : null,
          items,
        },
        idempotencyKey,
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bf-purchase-order', order.id] });
      void queryClient.invalidateQueries({ queryKey: ['bf-purchase-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['bf-stock-movements'] });
      toast({ title: 'Goods received into inventory', variant: 'success' });
      setIdempotencyKey(crypto.randomUUID());
      onOpenChange(false);
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Failed to receive goods.');
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!warehouseId) {
      setError('Please select a receiving warehouse.');
      return;
    }
    const items = receivableItems
      .map((item) => ({
        item,
        qty: quantities[item.id] ?? 0,
        remaining: item.quantity - item.receivedQuantity,
      }))
      .filter((entry) => entry.qty > 0);

    if (items.length === 0) {
      setError('Enter a positive quantity for at least one line item.');
      return;
    }
    for (const entry of items) {
      if (!Number.isInteger(entry.qty) || entry.qty > entry.remaining) {
        setError(
          `Receive quantity for ${entry.item.skuSnapshot} must be a whole integer between 1 and ${entry.remaining}.`,
        );
        return;
      }
    }
    setError(null);
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Receive Goods — {order.orderNumber}</DialogTitle>
          <DialogDescription>
            Receive full or partial quantities into a warehouse. Retries reuse the same
            idempotency key safely.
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

          <FormField id="rec-wh" label="Receiving warehouse" required>
            <SelectInput
              id="rec-wh"
              value={warehouseId || undefined}
              onValueChange={(val) => {
                setWarehouseId(val);
                setIdempotencyKey(crypto.randomUUID());
              }}
              placeholder="Select receiving warehouse"
              options={activeWarehouses.map((w) => ({
                value: w.id,
                label: `${w.name} (${w.code})`,
              }))}
            />
          </FormField>

          <div className="space-y-3 rounded-[var(--radius-input)] border border-border p-3">
            {receivableItems.map((item) => {
              const remaining = item.quantity - item.receivedQuantity;
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 border-b border-border pb-3 last:border-b-0 last:pb-0"
                >
                  <div>
                    <p className="text-sm font-medium text-text-primary">
                      {item.productNameSnapshot}
                    </p>
                    <p className="font-mono text-xs text-text-secondary">
                      {item.skuSnapshot} • Remaining: {remaining}
                    </p>
                  </div>
                  <Input
                    aria-label={`Receive quantity for ${item.skuSnapshot}`}
                    type="number"
                    min={0}
                    max={remaining}
                    step={1}
                    value={quantities[item.id] ?? 0}
                    onChange={(e) => {
                      const next = Number.parseInt(e.target.value, 10);
                      setQuantities((prev) => ({
                        ...prev,
                        [item.id]: Number.isNaN(next) ? 0 : next,
                      }));
                      setIdempotencyKey(crypto.randomUUID());
                    }}
                    className="w-24"
                  />
                </div>
              );
            })}
          </div>

          <FormField id="rec-notes" label="Receipt notes">
            <Textarea
              id="rec-notes"
              placeholder="Optional delivery slip reference"
              value={notes}
              onChange={(e) => {
                setNotes(e.target.value);
                setIdempotencyKey(crypto.randomUUID());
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
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Receiving...' : 'Confirm receipt'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
