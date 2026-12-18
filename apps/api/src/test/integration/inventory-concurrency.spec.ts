import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { AuditLogsService } from '../../modules/audit-logs/audit-logs.service';
import { InventoryService } from '../../modules/businessflow/inventory/inventory.service';
import { WarehousesService } from '../../modules/businessflow/inventory/warehouses.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

describe('Inventory, Bidirectional Transfers (Deadlock-Free) & IdempotencyService', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let inventoryService: InventoryService;
  let warehousesService: WarehousesService;
  let idempotencyService: IdempotencyService;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 10 });
    pool = runtime.pool;
    dbService = runtime.dbService;
    const auditLogs = new AuditLogsService(dbService);
    inventoryService = new InventoryService(dbService, auditLogs);
    warehousesService = new WarehousesService(dbService, auditLogs);
    idempotencyService = new IdempotencyService();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedCompanyWithWarehousesAndVariant() {
    const userId = randomUUID();
    const companyId = randomUUID();

    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: userId,
        name: 'Inv Tester',
        email: 'inv-tester@test.local',
        passwordHash: 'hash',
      });
    });

    await dbService.runInUserTransaction(
      userId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyId,
          name: 'Inv Corp',
          slug: 'inv-corp',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId,
          userId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyId, userEmail: 'inv-tester@test.local' },
    );

    const w1 = await warehousesService.create(companyId, userId, {
      name: 'Warehouse 1',
      code: 'WH1',
      status: 'ACTIVE',
    });
    const w2 = await warehousesService.create(companyId, userId, {
      name: 'Warehouse 2',
      code: 'WH2',
      status: 'ACTIVE',
    });

    const variant = await dbService.runInTenantTransaction(companyId, async (tx) => {
      const [product] = await tx
        .insert(schema.products)
        .values({ companyId, name: 'Boxed Widget', hasVariants: false })
        .returning();
      const [v] = await tx
        .insert(schema.productVariants)
        .values({
          companyId,
          productId: product.id,
          name: 'Default',
          sku: 'BW-001',
          sellingPrice: '15.00',
          costPrice: '7.00',
          isDefault: true,
        })
        .returning();
      return v;
    });

    return { userId, companyId, w1, w2, variant };
  }

  it('tracks signed stock adjustments, blocks negative availability, and records movements', async () => {
    const { userId, companyId, w1, variant } = await seedCompanyWithWarehousesAndVariant();

    const plus = await inventoryService.adjustStock(companyId, userId, {
      warehouseId: w1.id,
      productVariantId: variant.id,
      quantityChange: 20,
      reason: 'Opening stock',
    });
    expect(plus.quantityOnHand).toBe(20);
    expect(plus.quantityAvailable).toBe(20);

    await dbService.runInTenantTransaction(companyId, (tx) =>
      inventoryService.reserveStockInTx(tx, {
        companyId,
        userId,
        warehouseId: w1.id,
        items: [{ productVariantId: variant.id, quantity: 8 }],
        referenceType: 'SALES_ORDER',
        referenceId: randomUUID(),
      }),
    );

    // Dropping below reserved (20 - 15 = 5 < 8) must fail 409 INSUFFICIENT_STOCK
    await expect(
      inventoryService.adjustStock(companyId, userId, {
        warehouseId: w1.id,
        productVariantId: variant.id,
        quantityChange: -15,
        reason: 'Over write-off',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_STOCK' });

    const minus = await inventoryService.adjustStock(companyId, userId, {
      warehouseId: w1.id,
      productVariantId: variant.id,
      quantityChange: -5,
      reason: 'Damaged units',
    });
    expect(minus.quantityOnHand).toBe(15);
    expect(minus.quantityReserved).toBe(8);
    expect(minus.quantityAvailable).toBe(7);

    const movements = await inventoryService.listMovements(companyId, {
      page: 1,
      limit: 20,
      order: 'asc',
      sortBy: 'created_at',
    });
    expect(movements.data.map((m) => [m.movementType, m.quantity])).toEqual([
      ['ADJUSTMENT', 20],
      ['RESERVATION', 8],
      ['ADJUSTMENT', -5],
    ]);
  });

  it('completes concurrent bidirectional transfers without deadlocks and conserves total stock', async () => {
    const { userId, companyId, w1, w2, variant } = await seedCompanyWithWarehousesAndVariant();

    await inventoryService.adjustStock(companyId, userId, {
      warehouseId: w1.id,
      productVariantId: variant.id,
      quantityChange: 50,
      reason: 'Seed W1',
    });
    await inventoryService.adjustStock(companyId, userId, {
      warehouseId: w2.id,
      productVariantId: variant.id,
      quantityChange: 50,
      reason: 'Seed W2',
    });

    const ops = [
      inventoryService.createTransfer(companyId, userId, {
        sourceWarehouseId: w1.id,
        destinationWarehouseId: w2.id,
        items: [{ productVariantId: variant.id, quantity: 5 }],
      }),
      inventoryService.createTransfer(companyId, userId, {
        sourceWarehouseId: w2.id,
        destinationWarehouseId: w1.id,
        items: [{ productVariantId: variant.id, quantity: 5 }],
      }),
      inventoryService.createTransfer(companyId, userId, {
        sourceWarehouseId: w1.id,
        destinationWarehouseId: w2.id,
        items: [{ productVariantId: variant.id, quantity: 10 }],
      }),
      inventoryService.createTransfer(companyId, userId, {
        sourceWarehouseId: w2.id,
        destinationWarehouseId: w1.id,
        items: [{ productVariantId: variant.id, quantity: 10 }],
      }),
      inventoryService.createTransfer(companyId, userId, {
        sourceWarehouseId: w1.id,
        destinationWarehouseId: w2.id,
        items: [{ productVariantId: variant.id, quantity: 3 }],
      }),
      inventoryService.createTransfer(companyId, userId, {
        sourceWarehouseId: w2.id,
        destinationWarehouseId: w1.id,
        items: [{ productVariantId: variant.id, quantity: 3 }],
      }),
    ];

    const results = await Promise.all(ops);
    expect(results).toHaveLength(6);

    const balances = await inventoryService.listBalances(companyId, {
      page: 1,
      limit: 20,
      order: 'asc',
      sortBy: 'updated_at',
      lowStockThreshold: 10,
    });
    const totalStock = balances.data.reduce((sum, row) => sum + row.quantityOnHand, 0);
    expect(totalStock).toBe(100);
  });

  it('serializes concurrent Idempotency-Key retries, rejects payload mismatches, and rolls back cleanly', async () => {
    const { companyId } = await seedCompanyWithWarehousesAndVariant();
    let executions = 0;

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        dbService.runInTenantTransaction(companyId, (tx) =>
          idempotencyService.execute({
            tx,
            companyId,
            endpoint: 'POST /businessflow/sales-orders/confirm',
            idempotencyKey: 'idem-concurrent-1',
            requestPayload: { orderId: 'order-1', note: 'same' },
            execute: async () => {
              executions += 1;
              await new Promise((r) => setTimeout(r, 25));
              return { status: 'CONFIRMED', count: executions };
            },
          }),
        ),
      ),
    );

    expect(executions).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(results.filter((r) => r.replayed)).toHaveLength(4);
    for (const res of results) {
      expect(res.data).toEqual({ status: 'CONFIRMED', count: 1 });
    }

    // Mismatched payload with same key must throw 409 DUPLICATE_IDEMPOTENCY_KEY
    await expect(
      dbService.runInTenantTransaction(companyId, (tx) =>
        idempotencyService.execute({
          tx,
          companyId,
          endpoint: 'POST /businessflow/sales-orders/confirm',
          idempotencyKey: 'idem-concurrent-1',
          requestPayload: { orderId: 'order-1', note: 'DIFFERENT' },
          execute: async () => ({ status: 'CONFIRMED', count: 99 }),
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_IDEMPOTENCY_KEY' });

    // Rolled-back transaction must leave zero persisted idempotency key rows
    await expect(
      dbService.runInTenantTransaction(companyId, (tx) =>
        idempotencyService.execute({
          tx,
          companyId,
          endpoint: 'POST /businessflow/sales-orders/confirm',
          idempotencyKey: 'idem-rollback-1',
          requestPayload: { orderId: 'order-2' },
          execute: async () => {
            throw new Error('simulated failure');
          },
        }),
      ),
    ).rejects.toThrow('simulated failure');

    const stored = await dbService.runInTenantTransaction(companyId, (tx) =>
      tx
        .select()
        .from(schema.idempotencyKeys)
        .where(
          and(
            eq(schema.idempotencyKeys.companyId, companyId),
            eq(schema.idempotencyKeys.idempotencyKey, 'idem-rollback-1'),
          ),
        ),
    );
    expect(stored).toHaveLength(0);
  });
});
