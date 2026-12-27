import { describe, expect, it } from 'vitest';
import {
  CreateSalesReturnSchema,
  PERMISSION_KEYS,
  RefundSalesReturnSchema,
  SalesReturnQuerySchema,
  SYSTEM_ROLES,
} from '../index';

const uuid1 = '11111111-1111-4111-8111-111111111111';
const uuid2 = '22222222-2222-4222-8222-222222222222';

describe('BusinessFlow RMA returns contracts', () => {
  it('validates CreateSalesReturnSchema and rejects duplicate salesOrderItemIds', () => {
    const ok = CreateSalesReturnSchema.parse({
      salesOrderId: uuid1,
      reason: 'DAMAGED',
      items: [{ salesOrderItemId: uuid2, quantity: 2, restock: true }],
    });
    expect(ok.items[0]?.restock).toBe(true);

    const dup = CreateSalesReturnSchema.safeParse({
      salesOrderId: uuid1,
      reason: 'DEFECTIVE',
      items: [
        { salesOrderItemId: uuid2, quantity: 1 },
        { salesOrderItemId: uuid2, quantity: 1 },
      ],
    });
    expect(dup.success).toBe(false);
  });

  it('validates RefundSalesReturnSchema positive amount', () => {
    expect(
      RefundSalesReturnSchema.safeParse({
        refundMethod: 'CARD',
        refundAmount: '25.50',
        refundReference: 'REF-100',
      }).success,
    ).toBe(true);
    expect(
      RefundSalesReturnSchema.safeParse({
        refundMethod: 'CARD',
        refundAmount: '0.00',
      }).success,
    ).toBe(false);
  });

  it('parses SalesReturnQuerySchema defaults', () => {
    const q = SalesReturnQuerySchema.parse({});
    expect(q.page).toBe(1);
    expect(q.sortBy).toBe('created_at');
  });

  it('registers sales.return.* RBAC permissions and role grants', () => {
    for (const key of [
      'sales.return.view',
      'sales.return.create',
      'sales.return.approve',
      'sales.return.receive',
      'sales.return.refund',
    ] as const) {
      expect(PERMISSION_KEYS).toContain(key);
    }

    const bySlug = new Map(SYSTEM_ROLES.map((r) => [r.slug, r.permissions]));
    expect(bySlug.get('owner')).toContain('sales.return.refund');
    expect(bySlug.get('admin')).toContain('sales.return.refund');
    expect(bySlug.get('accountant')).toContain('sales.return.refund');
    expect(bySlug.get('manager')).toContain('sales.return.approve');
    expect(bySlug.get('manager')).not.toContain('sales.return.refund');
    expect(bySlug.get('sales_staff')).toContain('sales.return.create');
    expect(bySlug.get('warehouse_staff')).toContain('sales.return.receive');
    expect(bySlug.get('driver')).not.toContain('sales.return.view');
  });
});
