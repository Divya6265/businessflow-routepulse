import { describe, expect, it } from 'vitest';
import {
  AggregateMoneyStringSchema,
  BusinessFlowDashboardQuerySchema,
  BusinessFlowDashboardSummarySchema,
  DeliveryStatusSchema,
  PurchaseOrderStatusSchema,
  RoutePulseDashboardQuerySchema,
  RoutePulseDashboardSummarySchema,
  SalesOrderStatusSchema,
} from '../index';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';
const UUID_5 = '55555555-5555-4555-8555-555555555555';
const ISO_TS = '2026-12-25T12:00:00.000Z';

function buildValidBusinessFlowSummary() {
  return {
    totalProducts: 24,
    activeProducts: 20,
    totalWarehouses: 3,
    activeWarehouses: 2,
    totalOnHandUnits: 1500,
    totalReservedUnits: 120,
    inventoryValue: '999999999999.99',
    lowStockThreshold: 10,
    lowStockCount: 1,
    lowStockItems: [
      {
        inventoryId: UUID_1,
        warehouseId: UUID_2,
        warehouseName: 'Central Depot',
        warehouseCode: 'WH-01',
        productId: UUID_3,
        productName: 'Thermal Label Roll',
        productVariantId: UUID_4,
        variantName: 'Standard',
        sku: 'LBL-001',
        quantityOnHand: 8,
        quantityReserved: 3,
        quantityAvailable: 5,
      },
    ],
    salesByStatus: {
      DRAFT: 2,
      CONFIRMED: 5,
      PROCESSING: 3,
      PARTIALLY_DELIVERED: 1,
      DELIVERED: 14,
      CANCELLED: 1,
    },
    confirmedSalesValue: '12345678901.50',
    pendingPurchasesCount: 4,
    draftPurchasesCount: 2,
    purchasesByStatus: {
      DRAFT: 2,
      CONFIRMED: 3,
      PARTIALLY_RECEIVED: 1,
      RECEIVED: 9,
      CANCELLED: 0,
    },
    recentSalesOrders: [
      {
        id: UUID_5,
        orderNumber: 'SO-2026-0001',
        orderDate: '2026-12-25',
        status: 'CONFIRMED',
        totalAmount: '1234.56',
        customerId: UUID_1,
        customerName: 'Acme Retail',
        createdAt: ISO_TS,
      },
    ],
    recentMovements: [
      {
        id: UUID_2,
        movementType: 'SALE',
        quantity: -4,
        warehouseName: 'Central Depot',
        sku: 'LBL-001',
        productName: 'Thermal Label Roll',
        referenceType: 'SALES_ORDER',
        createdAt: ISO_TS,
      },
    ],
  };
}

function buildValidRoutePulseSummary(completionRatePercent: number | null) {
  const deliveryItem = {
    id: UUID_1,
    deliveryNumber: 'DLV-2026-0001',
    deliveryDate: '2026-12-25',
    status: 'FAILED',
    salesOrderId: UUID_2,
    salesOrderNumber: 'SO-2026-0001',
    customerName: 'Acme Retail',
    driverName: 'Alex Driver',
    vehicleRegistration: 'TRK-900',
    failureReason: 'Recipient unavailable',
    updatedAt: ISO_TS,
    createdAt: ISO_TS,
  };

  return {
    totalDeliveries: 18,
    deliveriesByStatus: {
      PENDING: 2,
      ASSIGNED: 3,
      IN_TRANSIT: 4,
      DELIVERED: 6,
      FAILED: 2,
      RETURNED: 1,
      CANCELLED: 0,
    },
    activeDrivers: 5,
    availableDrivers: 2,
    onDeliveryDrivers: 3,
    activeVehicles: 4,
    vehiclesInTransit: 3,
    completionRatePercent,
    actionNeededDeliveries: [deliveryItem],
    recentDeliveries: [
      {
        ...deliveryItem,
        id: UUID_3,
        deliveryNumber: 'DLV-2026-0002',
        status: 'IN_TRANSIT',
        driverName: null,
        vehicleRegistration: null,
        failureReason: null,
      },
    ],
  };
}

describe('BusinessFlowDashboardQuerySchema', () => {
  it('applies deterministic defaults when query params are omitted', () => {
    const parsed = BusinessFlowDashboardQuerySchema.parse({});
    expect(parsed).toEqual({
      lowStockThreshold: 10,
      recentLimit: 5,
    });
  });

  it('coerces valid numeric query strings', () => {
    const parsed = BusinessFlowDashboardQuerySchema.parse({
      lowStockThreshold: '25',
      recentLimit: '3',
    });
    expect(parsed).toEqual({
      lowStockThreshold: 25,
      recentLimit: 3,
    });
  });

  it('accepts boundary values and rejects out-of-range or non-integer values', () => {
    expect(
      BusinessFlowDashboardQuerySchema.safeParse({ lowStockThreshold: 0, recentLimit: 1 }).success,
    ).toBe(true);
    expect(
      BusinessFlowDashboardQuerySchema.safeParse({ lowStockThreshold: 10_000, recentLimit: 10 })
        .success,
    ).toBe(true);

    expect(BusinessFlowDashboardQuerySchema.safeParse({ lowStockThreshold: -1 }).success).toBe(
      false,
    );
    expect(BusinessFlowDashboardQuerySchema.safeParse({ lowStockThreshold: 10_001 }).success).toBe(
      false,
    );
    expect(BusinessFlowDashboardQuerySchema.safeParse({ recentLimit: 0 }).success).toBe(false);
    expect(BusinessFlowDashboardQuerySchema.safeParse({ recentLimit: 11 }).success).toBe(false);
    expect(BusinessFlowDashboardQuerySchema.safeParse({ lowStockThreshold: 5.5 }).success).toBe(
      false,
    );
    expect(BusinessFlowDashboardQuerySchema.safeParse({ recentLimit: '2.5' }).success).toBe(false);
    expect(BusinessFlowDashboardQuerySchema.safeParse({ lowStockThreshold: 'abc' }).success).toBe(
      false,
    );
  });
});

describe('AggregateMoneyStringSchema', () => {
  it('accepts canonical 2-decimal totals including values exceeding NUMERIC(12,2)', () => {
    expect(AggregateMoneyStringSchema.safeParse('0.00').success).toBe(true);
    expect(AggregateMoneyStringSchema.safeParse('1234.56').success).toBe(true);
    expect(AggregateMoneyStringSchema.safeParse('999999999999.99').success).toBe(true);
    expect(AggregateMoneyStringSchema.safeParse('9999999999999999.99').success).toBe(true);
  });

  it('rejects negative, malformed, non-canonical, and out-of-precision values', () => {
    expect(AggregateMoneyStringSchema.safeParse('-10.00').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse('-0.00').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse('12.5').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse('100').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse('100.123').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse('01.00').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse('00.00').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse('10000000000000000.00').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse(' 12.34 ').success).toBe(false);
    expect(AggregateMoneyStringSchema.safeParse('not-money').success).toBe(false);
  });
});

describe('BusinessFlowDashboardSummarySchema', () => {
  it('parses a complete summary covering every sales and purchase status key', () => {
    const payload = buildValidBusinessFlowSummary();
    const result = BusinessFlowDashboardSummarySchema.safeParse(payload);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(Object.keys(result.data.salesByStatus).sort()).toEqual(
        [...SalesOrderStatusSchema.options].sort(),
      );
      expect(Object.keys(result.data.purchasesByStatus).sort()).toEqual(
        [...PurchaseOrderStatusSchema.options].sort(),
      );
    }
  });

  it('rejects summaries missing a sales or purchase status key or zero-quantity movements', () => {
    const missingSalesKey = buildValidBusinessFlowSummary();
    const { PROCESSING: _omittedSales, ...incompleteSales } = missingSalesKey.salesByStatus;
    void _omittedSales;
    expect(
      BusinessFlowDashboardSummarySchema.safeParse({
        ...missingSalesKey,
        salesByStatus: incompleteSales,
      }).success,
    ).toBe(false);

    const missingPurchaseKey = buildValidBusinessFlowSummary();
    const { PARTIALLY_RECEIVED: _omittedPurchase, ...incompletePurchases } =
      missingPurchaseKey.purchasesByStatus;
    void _omittedPurchase;
    expect(
      BusinessFlowDashboardSummarySchema.safeParse({
        ...missingPurchaseKey,
        purchasesByStatus: incompletePurchases,
      }).success,
    ).toBe(false);

    const zeroMovement = buildValidBusinessFlowSummary();
    zeroMovement.recentMovements = [{ ...zeroMovement.recentMovements[0], quantity: 0 }];
    expect(BusinessFlowDashboardSummarySchema.safeParse(zeroMovement).success).toBe(false);
  });
});

describe('RoutePulse dashboard schemas', () => {
  it('applies defaults and validates recentLimit bounds on RoutePulseDashboardQuerySchema', () => {
    expect(RoutePulseDashboardQuerySchema.parse({})).toEqual({ recentLimit: 5 });
    expect(RoutePulseDashboardQuerySchema.parse({ recentLimit: '8' })).toEqual({ recentLimit: 8 });

    expect(RoutePulseDashboardQuerySchema.safeParse({ recentLimit: 1 }).success).toBe(true);
    expect(RoutePulseDashboardQuerySchema.safeParse({ recentLimit: 10 }).success).toBe(true);
    expect(RoutePulseDashboardQuerySchema.safeParse({ recentLimit: 0 }).success).toBe(false);
    expect(RoutePulseDashboardQuerySchema.safeParse({ recentLimit: 11 }).success).toBe(false);
    expect(RoutePulseDashboardQuerySchema.safeParse({ recentLimit: 3.2 }).success).toBe(false);
  });

  it('accepts null and valid percentages for completionRatePercent and covers all delivery statuses', () => {
    const nullRate = RoutePulseDashboardSummarySchema.safeParse(buildValidRoutePulseSummary(null));
    expect(nullRate.success).toBe(true);
    if (nullRate.success) {
      expect(nullRate.data.completionRatePercent).toBeNull();
      expect(Object.keys(nullRate.data.deliveriesByStatus).sort()).toEqual(
        [...DeliveryStatusSchema.options].sort(),
      );
    }

    const numericRate = RoutePulseDashboardSummarySchema.safeParse(
      buildValidRoutePulseSummary(66.7),
    );
    expect(numericRate.success).toBe(true);
    if (numericRate.success) {
      expect(numericRate.data.completionRatePercent).toBe(66.7);
    }

    expect(
      RoutePulseDashboardSummarySchema.safeParse(buildValidRoutePulseSummary(-0.1)).success,
    ).toBe(false);
    expect(
      RoutePulseDashboardSummarySchema.safeParse(buildValidRoutePulseSummary(100.1)).success,
    ).toBe(false);

    const missingDeliveryKey = buildValidRoutePulseSummary(50);
    const { RETURNED: _omittedDelivery, ...incompleteDeliveries } =
      missingDeliveryKey.deliveriesByStatus;
    void _omittedDelivery;
    expect(
      RoutePulseDashboardSummarySchema.safeParse({
        ...missingDeliveryKey,
        deliveriesByStatus: incompleteDeliveries,
      }).success,
    ).toBe(false);
  });
});
