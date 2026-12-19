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
import { PurchaseOrdersModule } from '../../modules/businessflow/orders/purchase-orders.module';
import { PurchaseOrdersService } from '../../modules/businessflow/orders/purchase-orders.service';
import { SuppliersService } from '../../modules/businessflow/partners/suppliers.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

describe('PurchaseOrdersService — Exact Totals, Snapshots, Partial Receipts & Idempotency', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let poService: PurchaseOrdersService;
  let productsService: ProductsService;
  let warehousesService: WarehousesService;
  let inventoryService: InventoryService;
  let suppliersService: SuppliersService;

  beforeAll(async () => {
    const runtime = createTestRuntimeDatabaseService({ max: 8 });
    pool = runtime.pool;
    dbService = runtime.dbService;

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuditLogsModule, IdempotencyModule, PurchaseOrdersModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(dbService)
      .compile();

    poService = moduleRef.get(PurchaseOrdersService);
    inventoryService = moduleRef.get(InventoryService);
    warehousesService = moduleRef.get(WarehousesService);
    const auditLogs = moduleRef.get(AuditLogsService);
    productsService = new ProductsService(dbService, auditLogs);
    suppliersService = new SuppliersService(dbService, auditLogs);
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
        name: 'PO Buyer',
        email: 'po-buyer@test.local',
        passwordHash: 'hash',
      });
    });
    await dbService.runInUserTransaction(
      userId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyId,
          name: 'PO Co',
          slug: 'po-co',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId,
          userId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyId, userEmail: 'po-buyer@test.local' },
    );

    const wh1 = await warehousesService.create(companyId, userId, {
      name: 'WH One',
      code: 'WH1',
      status: 'ACTIVE',
    });
    const wh2 = await warehousesService.create(companyId, userId, {
      name: 'WH Two',
      code: 'WH2',
      status: 'ACTIVE',
    });
    const supplier = await suppliersService.create(companyId, userId, {
      name: 'Acme Supply',
      status: 'ACTIVE',
    });
    const product = await productsService.create(companyId, userId, {
      name: 'Packing Tape',
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: false,
      sku: 'TAPE-01',
      sellingPrice: '30.00',
      costPrice: '19.99',
    });

    return { userId, companyId, wh1, wh2, supplier, product, variant: product.defaultVariant! };
  }

  it('computes exact bigint totals, preserves snapshots, supports multi-warehouse partial receiving, and enforces idempotency', async () => {
    const { userId, companyId, wh1, wh2, supplier, product, variant } = await seedFixture();

    const po = await poService.create(companyId, userId, {
      supplierId: supplier.id,
      orderDate: '2026-12-19',
      items: [
        {
          productVariantId: variant.id,
          quantity: 10,
          unitCost: '19.99',
          discountAmount: '5.00',
          taxAmount: '2.48',
        },
      ],
    });
    expect(po.subtotal).toBe('199.90');
    expect(po.discountAmount).toBe('5.00');
    expect(po.taxAmount).toBe('2.48');
    expect(po.totalAmount).toBe('197.38');
    expect(po.items[0]?.productNameSnapshot).toBe('Packing Tape');
    expect(po.items[0]?.skuSnapshot).toBe('TAPE-01');

    // Rename product & change cost price -> snapshot stays immutable
    await productsService.update(companyId, userId, product.id, {
      name: 'Renamed Tape',
      costPrice: '25.00',
    });
    const afterRename = await poService.getById(companyId, po.id);
    expect(afterRename.items[0]?.productNameSnapshot).toBe('Packing Tape');
    expect(afterRename.items[0]?.unitCost).toBe('19.99');

    // Confirm -> cannot edit once CONFIRMED
    await poService.confirm(companyId, userId, po.id);
    await expect(
      poService.update(companyId, userId, po.id, { notes: 'Edit blocked' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    const poItemId = po.items[0]!.id;

    // Missing warehouseId and defaultWarehouseId -> 422
    await expect(
      poService.receive(companyId, userId, po.id, {
        items: [{ purchaseOrderItemId: poItemId, quantity: 4 }],
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'VALIDATION_ERROR' });

    // Partial receive 4 into WH1 with Idempotency-Key
    const rec1 = await poService.receive(
      companyId,
      userId,
      po.id,
      {
        warehouseId: wh1.id,
        items: [{ purchaseOrderItemId: poItemId, quantity: 4 }],
      },
      'po-rec-key-1',
    );
    expect(rec1.status).toBe('PARTIALLY_RECEIVED');
    expect(rec1.items[0]?.receivedQuantity).toBe(4);

    // Replay same Idempotency-Key -> no duplicate stock
    const rec1Replay = await poService.receive(
      companyId,
      userId,
      po.id,
      {
        warehouseId: wh1.id,
        items: [{ purchaseOrderItemId: poItemId, quantity: 4 }],
      },
      'po-rec-key-1',
    );
    expect(rec1Replay.items[0]?.receivedQuantity).toBe(4);

    // Same key with mismatched quantity -> 409 DUPLICATE_IDEMPOTENCY_KEY
    await expect(
      poService.receive(
        companyId,
        userId,
        po.id,
        {
          warehouseId: wh1.id,
          items: [{ purchaseOrderItemId: poItemId, quantity: 5 }],
        },
        'po-rec-key-1',
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_IDEMPOTENCY_KEY' });

    // Cannot cancel partially received PO
    await expect(poService.cancel(companyId, userId, po.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'INVALID_STATUS_TRANSITION',
    });

    // Over-receive rejected (7 > remaining 6)
    await expect(
      poService.receive(companyId, userId, po.id, {
        warehouseId: wh2.id,
        items: [{ purchaseOrderItemId: poItemId, quantity: 7 }],
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    // Receive remaining 6 into WH2 -> RECEIVED
    const rec2 = await poService.receive(companyId, userId, po.id, {
      warehouseId: wh2.id,
      items: [{ purchaseOrderItemId: poItemId, quantity: 6 }],
    });
    expect(rec2.status).toBe('RECEIVED');
    expect(rec2.items[0]?.receivedQuantity).toBe(10);

    const balances = await inventoryService.listBalances(companyId, {
      page: 1,
      limit: 20,
      order: 'asc',
      sortBy: 'updated_at',
      lowStockThreshold: 10,
    });
    const wh1Bal = balances.data.find((b) => b.warehouseId === wh1.id);
    const wh2Bal = balances.data.find((b) => b.warehouseId === wh2.id);
    expect(wh1Bal?.quantityOnHand).toBe(4);
    expect(wh2Bal?.quantityOnHand).toBe(6);

    const movements = await inventoryService.listMovements(companyId, {
      page: 1,
      limit: 20,
      order: 'asc',
      sortBy: 'created_at',
    });
    expect(movements.data).toHaveLength(2);
    expect(movements.data.every((m) => m.movementType === 'PURCHASE_RECEIPT')).toBe(true);
  });
});
