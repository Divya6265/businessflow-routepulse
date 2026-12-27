import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import {
  createTestRuntimeDatabaseService,
  getTestMigrationUrl,
  resetTestDb,
} from '../helpers/test-db';

async function capturePgError(fn: () => Promise<unknown>): Promise<{
  code?: string;
  message?: string;
  constraint?: string;
}> {
  let captured: unknown;
  try {
    await fn();
  } catch (error) {
    captured = error;
  }
  expect(captured).toBeDefined();
  return ((captured as { cause?: unknown })?.cause ?? captured) as {
    code?: string;
    message?: string;
    constraint?: string;
  };
}

describe('Phase 7 BusinessFlow RMA Returns RLS, Composite FKs, Constraints (app_runtime)', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let ownerPool: Pool;
  let ownerDb: ReturnType<typeof drizzle>;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 1 });
    pool = runtime.pool;
    dbService = runtime.dbService;
    ownerPool = new Pool({ connectionString: getTestMigrationUrl(), max: 1 });
    ownerDb = drizzle(ownerPool);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
    await ownerPool.end();
  });

  async function seedTenantFixture(suffix: string) {
    const userId = randomUUID();
    const companyId = randomUUID();
    await ownerDb.insert(schema.users).values({
      id: userId,
      email: `rma-rls-${suffix}@example.local`,
      name: `User ${suffix}`,
      passwordHash: 'hash',
      status: 'ACTIVE',
    });
    await ownerDb.insert(schema.companies).values({
      id: companyId,
      name: `Company ${suffix}`,
      slug: `company-rma-${suffix}`,
      status: 'ACTIVE',
    });

    const data = await dbService.runInTenantTransaction(companyId, async (tx) => {
      const [category] = await tx
        .insert(schema.categories)
        .values({ companyId, name: `Cat ${suffix}` })
        .returning();
      const [product] = await tx
        .insert(schema.products)
        .values({
          companyId,
          categoryId: category!.id,
          name: `Prod ${suffix}`,
          hasVariants: false,
        })
        .returning();
      const [variant] = await tx
        .insert(schema.productVariants)
        .values({
          companyId,
          productId: product!.id,
          name: 'Default',
          sku: `SKU-RMA-${suffix}`,
          sellingPrice: '25.00',
          costPrice: '10.00',
          isDefault: true,
        })
        .returning();
      const [warehouse] = await tx
        .insert(schema.warehouses)
        .values({ companyId, name: `WH ${suffix}`, code: `WH-${suffix}` })
        .returning();
      const [customer] = await tx
        .insert(schema.customers)
        .values({ companyId, name: `Customer ${suffix}` })
        .returning();
      const [so] = await tx
        .insert(schema.salesOrders)
        .values({
          companyId,
          customerId: customer!.id,
          warehouseId: warehouse!.id,
          orderNumber: `SO-RMA-${suffix}`,
          orderDate: '2026-12-27',
          status: 'DELIVERED',
          subtotal: '50.00',
          totalAmount: '50.00',
          createdBy: userId,
        })
        .returning();
      const [soItem] = await tx
        .insert(schema.salesOrderItems)
        .values({
          companyId,
          salesOrderId: so!.id,
          productVariantId: variant!.id,
          productNameSnapshot: `Prod ${suffix}`,
          skuSnapshot: `SKU-RMA-${suffix}`,
          quantity: 2,
          unitPrice: '25.00',
          totalAmount: '50.00',
        })
        .returning();

      return {
        variant: variant!,
        warehouse: warehouse!,
        customer: customer!,
        so: so!,
        soItem: soItem!,
      };
    });

    return { userId, companyId, ...data };
  }

  it('isolates sales_returns and sales_return_items strictly by company_id via RLS', async () => {
    const a = await seedTenantFixture('a');
    const b = await seedTenantFixture('b');

    const created = await dbService.runInTenantTransaction(a.companyId, async (tx) => {
      const [rma] = await tx
        .insert(schema.salesReturns)
        .values({
          companyId: a.companyId,
          returnNumber: 'RMA-A-001',
          salesOrderId: a.so.id,
          customerId: a.customer.id,
          warehouseId: a.warehouse.id,
          status: 'REQUESTED',
          reason: 'DAMAGED',
          refundAmount: '25.00',
          createdBy: a.userId,
        })
        .returning();
      await tx.insert(schema.salesReturnItems).values({
        companyId: a.companyId,
        salesReturnId: rma!.id,
        salesOrderItemId: a.soItem.id,
        productVariantId: a.variant.id,
        productNameSnapshot: 'Prod a',
        skuSnapshot: 'SKU-RMA-a',
        quantity: 1,
        unitPriceSnapshot: '25.00',
        lineTotal: '25.00',
        restock: true,
      });
      return rma!;
    });

    const visibleToB = await dbService.runInTenantTransaction(b.companyId, async (tx) => {
      const rmaRows = await tx
        .select()
        .from(schema.salesReturns)
        .where(eq(schema.salesReturns.id, created.id));
      const itemRows = await tx
        .select()
        .from(schema.salesReturnItems)
        .where(eq(schema.salesReturnItems.salesReturnId, created.id));
      return { rmaRows, itemRows };
    });

    expect(visibleToB.rmaRows).toHaveLength(0);
    expect(visibleToB.itemRows).toHaveLength(0);
  });

  it('rejects cross-tenant composite foreign keys on sales_returns', async () => {
    const a = await seedTenantFixture('c');
    const b = await seedTenantFixture('d');

    const fkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(b.companyId, async (tx) => {
        await tx.insert(schema.salesReturns).values({
          companyId: b.companyId,
          returnNumber: 'RMA-CROSS-1',
          salesOrderId: a.so.id,
          customerId: b.customer.id,
          warehouseId: b.warehouse.id,
          status: 'REQUESTED',
          reason: 'DAMAGED',
          refundAmount: '10.00',
          createdBy: b.userId,
        });
      }),
    );
    expect(fkErr.code).toBe('23503');
  });

  it('enforces CHECK constraints on status, reason, refund_amount, and item quantity', async () => {
    const a = await seedTenantFixture('e');

    const statusErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx.insert(schema.salesReturns).values({
          companyId: a.companyId,
          returnNumber: 'RMA-BAD-1',
          salesOrderId: a.so.id,
          customerId: a.customer.id,
          warehouseId: a.warehouse.id,
          status: 'UNKNOWN',
          reason: 'DAMAGED',
          refundAmount: '10.00',
          createdBy: a.userId,
        });
      }),
    );
    expect(statusErr.code).toBe('23514');

    const negRefundErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        await tx.insert(schema.salesReturns).values({
          companyId: a.companyId,
          returnNumber: 'RMA-NEG-1',
          salesOrderId: a.so.id,
          customerId: a.customer.id,
          warehouseId: a.warehouse.id,
          status: 'REQUESTED',
          reason: 'DAMAGED',
          refundAmount: '-5.00',
          createdBy: a.userId,
        });
      }),
    );
    expect(negRefundErr.code).toBe('23514');

    const qtyErr = await capturePgError(() =>
      dbService.runInTenantTransaction(a.companyId, async (tx) => {
        const [rma] = await tx
          .insert(schema.salesReturns)
          .values({
            companyId: a.companyId,
            returnNumber: 'RMA-QTY-1',
            salesOrderId: a.so.id,
            customerId: a.customer.id,
            warehouseId: a.warehouse.id,
            status: 'REQUESTED',
            reason: 'DAMAGED',
            refundAmount: '0.00',
            createdBy: a.userId,
          })
          .returning();
        await tx.insert(schema.salesReturnItems).values({
          companyId: a.companyId,
          salesReturnId: rma!.id,
          salesOrderItemId: a.soItem.id,
          productVariantId: a.variant.id,
          productNameSnapshot: 'Prod e',
          skuSnapshot: 'SKU-RMA-e',
          quantity: 0,
          unitPriceSnapshot: '25.00',
          lineTotal: '0.00',
          restock: true,
        });
      }),
    );
    expect(qtyErr.code).toBe('23514');
  });
});
