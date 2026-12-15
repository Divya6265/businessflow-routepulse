import { describe, expect, it } from 'vitest';
import {
  CreateInventoryTransferSchema,
  CreateProductSchema,
  CreatePurchaseOrderSchema,
  CreateSalesOrderSchema,
  CreateStockAdjustmentSchema,
  IdempotencyKeySchema,
  calculateOrderHeaderTotals,
  calculateOrderLineTotals,
  formatMinorUnitsToMoney,
  formatMoneyDisplay,
  parseMoneyToMinorUnits,
} from '../index';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';

describe('Exact bigint decimal money arithmetic (NUMERIC(12, 2))', () => {
  it('avoids IEEE-754 floating-point drift on decimal additions and large values', () => {
    const sum = parseMoneyToMinorUnits('0.10') + parseMoneyToMinorUnits('0.20');
    expect(sum).toBe(30n);
    expect(formatMinorUnitsToMoney(sum)).toBe('0.30');

    expect(parseMoneyToMinorUnits('9999999999.99')).toBe(999_999_999_999n);
    expect(formatMoneyDisplay('1234567.5')).toBe('1,234,567.50');
    expect(() => parseMoneyToMinorUnits('-1.00')).toThrow();
    expect(() => parseMoneyToMinorUnits('10.123')).toThrow();
  });

  it('computes multi-line order totals with exact subtotal - discount + tax invariance', () => {
    const line1 = calculateOrderLineTotals({
      quantity: 3,
      unitAmount: '19.99',
      discountAmount: '2.00',
      taxAmount: '4.50',
    });
    expect(line1.lineGross).toBe('59.97');
    expect(line1.totalAmount).toBe('62.47');

    const header = calculateOrderHeaderTotals([
      { quantity: 3, unitAmount: '19.99', discountAmount: '2.00', taxAmount: '4.50' },
      { quantity: 2, unitAmount: '0.10', discountAmount: '0.00', taxAmount: '0.05' },
    ]);

    expect(header.subtotal).toBe('60.17');
    expect(header.discountAmount).toBe('2.00');
    expect(header.taxAmount).toBe('4.55');
    expect(header.totalAmount).toBe('62.72');
    expect(header.subtotalMinor - header.discountMinor + header.taxMinor).toBe(header.totalMinor);
  });

  it('rejects line discount exceeding gross subtotal', () => {
    expect(() =>
      calculateOrderLineTotals({
        quantity: 2,
        unitAmount: '5.00',
        discountAmount: '10.01',
        taxAmount: '0.00',
      }),
    ).toThrow(/cannot exceed/i);
  });
});

describe('BusinessFlow Zod schemas', () => {
  it('enforces simple product vs multi-variant default rules', () => {
    const validSimple = CreateProductSchema.safeParse({
      name: 'Thermal Label Roll',
      hasVariants: false,
      sku: 'LBL-001',
      sellingPrice: '15.00',
      costPrice: '8.50',
    });
    expect(validSimple.success).toBe(true);

    const noDefault = CreateProductSchema.safeParse({
      name: 'Cotton T-Shirt',
      hasVariants: true,
      variants: [
        { name: 'Small', sku: 'TS-S', sellingPrice: '20.00', costPrice: '9.00', isDefault: false },
      ],
    });
    expect(noDefault.success).toBe(false);

    const twoDefaults = CreateProductSchema.safeParse({
      name: 'Cotton T-Shirt',
      hasVariants: true,
      variants: [
        { name: 'Small', sku: 'TS-S', sellingPrice: '20.00', costPrice: '9.00', isDefault: true },
        { name: 'Medium', sku: 'TS-M', sellingPrice: '20.00', costPrice: '9.00', isDefault: true },
      ],
    });
    expect(twoDefaults.success).toBe(false);

    const inactiveDefault = CreateProductSchema.safeParse({
      name: 'Cotton T-Shirt',
      hasVariants: true,
      variants: [
        {
          name: 'Small',
          sku: 'TS-S',
          sellingPrice: '20.00',
          costPrice: '9.00',
          isDefault: true,
          status: 'INACTIVE',
        },
      ],
    });
    expect(inactiveDefault.success).toBe(false);
  });

  it('enforces integer stock adjustments and distinct transfer warehouses', () => {
    expect(
      CreateStockAdjustmentSchema.safeParse({
        warehouseId: UUID_1,
        productVariantId: UUID_2,
        quantityChange: 0,
        reason: 'Cycle count',
      }).success,
    ).toBe(false);

    expect(
      CreateStockAdjustmentSchema.safeParse({
        warehouseId: UUID_1,
        productVariantId: UUID_2,
        quantityChange: 1.5,
        reason: 'Cycle count',
      }).success,
    ).toBe(false);

    expect(
      CreateStockAdjustmentSchema.safeParse({
        warehouseId: UUID_1,
        productVariantId: UUID_2,
        quantityChange: -4,
        reason: 'Damaged units write-off',
      }).success,
    ).toBe(true);

    expect(
      CreateInventoryTransferSchema.safeParse({
        sourceWarehouseId: UUID_1,
        destinationWarehouseId: UUID_1,
        items: [{ productVariantId: UUID_2, quantity: 5 }],
      }).success,
    ).toBe(false);
  });

  it('requires warehouseId on SalesOrder while allowing optional defaultWarehouseId on PurchaseOrder', () => {
    expect(
      CreateSalesOrderSchema.safeParse({
        customerId: UUID_1,
        orderDate: '2026-12-15',
        items: [{ productVariantId: UUID_2, quantity: 2, unitPrice: '25.00' }],
      }).success,
    ).toBe(false);

    expect(
      CreateSalesOrderSchema.safeParse({
        customerId: UUID_1,
        warehouseId: UUID_3,
        orderDate: '2026-12-15',
        items: [{ productVariantId: UUID_2, quantity: 2, unitPrice: '25.00' }],
      }).success,
    ).toBe(true);

    expect(
      CreatePurchaseOrderSchema.safeParse({
        supplierId: UUID_1,
        orderDate: '2026-12-15',
        items: [{ productVariantId: UUID_2, quantity: 10, unitCost: '12.50' }],
      }).success,
    ).toBe(true);

    expect(IdempotencyKeySchema.safeParse(UUID_1).success).toBe(true);
    expect(IdempotencyKeySchema.safeParse('   ').success).toBe(false);
  });
});
