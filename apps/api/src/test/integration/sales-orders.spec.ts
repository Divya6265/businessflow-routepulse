import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { AuditLogsModule } from '../../modules/audit-logs/audit-logs.module';
import { AuditLogsService } from '../../modules/audit-logs/audit-logs.service';
import { ProductsService } from '../../modules/businessflow/catalog/products.service';
import { InventoryService } from '../../modules/businessflow/inventory/inventory.service';
import { WarehousesService } from '../../modules/businessflow/inventory/warehouses.service';
import { SalesOrdersModule } from '../../modules/businessflow/orders/sales-orders.module';
import { SalesOrdersService } from '../../modules/businessflow/orders/sales-orders.service';
import { CustomersService } from '../../modules/businessflow/partners/customers.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

describe('SalesOrdersService — Reservation, Atomic Rollback, Cancel Release & Snapshots', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let soService: SalesOrdersService;
  let productsService: ProductsService;
  let warehousesService: WarehousesService;
  let inventoryService: InventoryService;
  let customersService: CustomersService;

  beforeAll(async () => {
    const runtime = createTestRuntimeDatabaseService({ max: 8 });
    pool = runtime.pool;
    dbService = runtime.dbService;

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuditLogsModule, IdempotencyModule, SalesOrdersModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(dbService)
      .compile();

    soService = moduleRef.get(SalesOrdersService);
    inventoryService = moduleRef.get(InventoryService);
    warehousesService = moduleRef.get(WarehousesService);
    const auditLogs = moduleRef.get(AuditLogsService);
    productsService = new ProductsService(dbService, auditLogs);
    customersService = new CustomersService(dbService, auditLogs);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedFixture() {
    const userId = randomUUID();
    const companyId = randomUUID();
    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: userId,
        name: 'SO Seller',
        email: 'so-seller@test.local',
        passwordHash: 'hash',
      });
    });
    await dbService.runInUserTransaction(
      userId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyId,
          name: 'SO Co',
          slug: 'so-co',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId,
          userId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyId, userEmail: 'so-seller@test.local' },
    );

    const wh = await warehousesService.create(companyId, userId, {
      name: 'Main WH',
      code: 'MAIN',
      status: 'ACTIVE',
    });
    const customer = await customersService.create(companyId, userId, {
      name: 'Retail Buyer',
      status: 'ACTIVE',
    });
    const p1 = await productsService.create(companyId, userId, {
      name: 'Widget A',
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: false,
      sku: 'WA-1',
      sellingPrice: '19.99',
      costPrice: '8.00',
    });
    const p2 = await productsService.create(companyId, userId, {
      name: 'Widget B',
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: false,
      sku: 'WB-1',
      sellingPrice: '10.00',
      costPrice: '4.00',
    });

    await inventoryService.adjustStock(companyId, userId, {
      warehouseId: wh.id,
      productVariantId: p1.defaultVariant!.id,
      quantityChange: 10,
      reason: 'Opening stock',
    });
    await inventoryService.adjustStock(companyId, userId, {
      warehouseId: wh.id,
      productVariantId: p2.defaultVariant!.id,
      quantityChange: 2,
      reason: 'Opening stock',
    });

    return {
      userId,
      companyId,
      wh,
      customer,
      p1,
      v1: p1.defaultVariant!,
      v2: p2.defaultVariant!,
    };
  }

  it('rolls back multi-line reservation atomically when line 2 lacks stock', async () => {
    const { userId, companyId, wh, customer, v1, v2 } = await seedFixture();

    const failingSo = await soService.create(companyId, userId, {
      customerId: customer.id,
      warehouseId: wh.id,
      orderDate: '2026-12-19',
      items: [
        { productVariantId: v1.id, quantity: 4, unitPrice: '19.99', discountAmount: '0.00', taxAmount: '0.00' },
        { productVariantId: v2.id, quantity: 5, unitPrice: '10.00', discountAmount: '0.00', taxAmount: '0.00' },
      ],
    });

    await expect(soService.confirm(companyId, userId, failingSo.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'INSUFFICIENT_STOCK',
    });

    // Line 1 must NOT stay reserved after line 2 failure
    const balances = await inventoryService.listBalances(companyId, {
      page: 1,
      limit: 20,
      order: 'asc',
      sortBy: 'updated_at',
      lowStockThreshold: 10,
    });
    expect(balances.data.every((b) => b.quantityReserved === 0)).toBe(true);
  });

  it('reserves idempotently on confirm, preserves snapshots, blocks CONFIRMED edits, and releases on cancel', async () => {
    const { userId, companyId, wh, customer, p1, v1 } = await seedFixture();

    const so = await soService.create(companyId, userId, {
      customerId: customer.id,
      warehouseId: wh.id,
      orderDate: '2026-12-19',
      items: [
        {
          productVariantId: v1.id,
          quantity: 3,
          unitPrice: '19.99',
          discountAmount: '2.00',
          taxAmount: '4.50',
        },
      ],
    });
    expect(so.subtotal).toBe('59.97');
    expect(so.totalAmount).toBe('62.47');

    // Snapshot immutability after product rename/reprice
    await productsService.update(companyId, userId, p1.id, {
      name: 'Widget A v2',
      sellingPrice: '99.00',
    });
    const checked = await soService.getById(companyId, so.id);
    expect(checked.items[0]?.productNameSnapshot).toBe('Widget A');
    expect(checked.items[0]?.unitPrice).toBe('19.99');

    const confirmed = await soService.confirm(companyId, userId, so.id, 'so-confirm-1');
    expect(confirmed.status).toBe('CONFIRMED');

    const replayed = await soService.confirm(companyId, userId, so.id, 'so-confirm-1');
    expect(replayed.status).toBe('CONFIRMED');

    await expect(
      soService.update(companyId, userId, so.id, { notes: 'Illegal edit' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    const balAfterConfirm = await inventoryService.listBalances(companyId, {
      page: 1,
      limit: 20,
      productVariantId: v1.id,
      order: 'asc',
      sortBy: 'updated_at',
      lowStockThreshold: 10,
    });
    expect(balAfterConfirm.data[0]?.quantityReserved).toBe(3);
    expect(balAfterConfirm.data[0]?.quantityAvailable).toBe(7);

    // Deliveries placeholder endpoint returns []
    expect(await soService.listDeliveries(companyId, so.id)).toEqual([]);

    // Cancel releases reservation
    const cancelled = await soService.cancel(companyId, userId, so.id);
    expect(cancelled.status).toBe('CANCELLED');

    const balAfterCancel = await inventoryService.listBalances(companyId, {
      page: 1,
      limit: 20,
      productVariantId: v1.id,
      order: 'asc',
      sortBy: 'updated_at',
      lowStockThreshold: 10,
    });
    expect(balAfterCancel.data[0]?.quantityReserved).toBe(0);
    expect(balAfterCancel.data[0]?.quantityAvailable).toBe(10);
  });
});
