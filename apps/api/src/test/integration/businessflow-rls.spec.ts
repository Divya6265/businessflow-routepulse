import { randomUUID } from 'node:crypto';
import { eq, isNull } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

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

describe('Phase 2 BusinessFlow RLS, Composite FKs, Constraints & Seed RBAC (app_runtime)', () => {
  let pool: Pool;
  let dbService: DatabaseService;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 1 });
    pool = runtime.pool;
    dbService = runtime.dbService;
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedTwoCompaniesWithFixtures() {
    const userAId = randomUUID();
    const userBId = randomUUID();
    const companyAId = randomUUID();
    const companyBId = randomUUID();

    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values([
        { id: userAId, name: 'User A', email: 'bf-a@test.local', passwordHash: 'hash-a' },
        { id: userBId, name: 'User B', email: 'bf-b@test.local', passwordHash: 'hash-b' },
      ]);
    });

    await dbService.runInUserTransaction(
      userAId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyAId,
          name: 'Company A',
          slug: 'bf-company-a',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyAId,
          userId: userAId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyAId, userEmail: 'bf-a@test.local' },
    );

    await dbService.runInUserTransaction(
      userBId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyBId,
          name: 'Company B',
          slug: 'bf-company-b',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyBId,
          userId: userBId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyBId, userEmail: 'bf-b@test.local' },
    );

    const fixtureA = await dbService.runInTenantTransaction(companyAId, async (tx) => {
      const [category] = await tx
        .insert(schema.categories)
        .values({ companyId: companyAId, name: 'Hardware A' })
        .returning();
      const [product] = await tx
        .insert(schema.products)
        .values({
          companyId: companyAId,
          categoryId: category.id,
          name: 'Widget A',
          hasVariants: false,
        })
        .returning();
      const [variant] = await tx
        .insert(schema.productVariants)
        .values({
          companyId: companyAId,
          productId: product.id,
          name: 'Default',
          sku: 'WID-A',
          sellingPrice: '25.00',
          costPrice: '10.00',
          isDefault: true,
        })
        .returning();
      const [warehouse] = await tx
        .insert(schema.warehouses)
        .values({ companyId: companyAId, name: 'WH A', code: 'WHA' })
        .returning();
      const [customer] = await tx
        .insert(schema.customers)
        .values({ companyId: companyAId, name: 'Cust A' })
        .returning();
      const [supplier] = await tx
        .insert(schema.suppliers)
        .values({ companyId: companyAId, name: 'Supp A' })
        .returning();
      await tx.insert(schema.inventory).values({
        companyId: companyAId,
        warehouseId: warehouse.id,
        productVariantId: variant.id,
        quantityOnHand: 20,
        quantityReserved: 5,
      });
      await tx.insert(schema.stockMovements).values({
        companyId: companyAId,
        warehouseId: warehouse.id,
        productVariantId: variant.id,
        movementType: 'ADJUSTMENT',
        quantity: 20,
        createdBy: userAId,
      });
      await tx.insert(schema.idempotencyKeys).values({
        companyId: companyAId,
        endpoint: '/api/v1/businessflow/sales-orders/confirm',
        idempotencyKey: 'key-a-1',
        requestHash: 'hash-a-1',
        responseStatus: 200,
        responseBody: { ok: true },
      });

      return { category, product, variant, warehouse, customer, supplier };
    });

    const fixtureB = await dbService.runInTenantTransaction(companyBId, async (tx) => {
      const [category] = await tx
        .insert(schema.categories)
        .values({ companyId: companyBId, name: 'Hardware B' })
        .returning();
      const [warehouse] = await tx
        .insert(schema.warehouses)
        .values({ companyId: companyBId, name: 'WH B', code: 'WHB' })
        .returning();
      const [customer] = await tx
        .insert(schema.customers)
        .values({ companyId: companyBId, name: 'Cust B' })
        .returning();
      return { category, warehouse, customer };
    });

    return { userAId, userBId, companyAId, companyBId, fixtureA, fixtureB };
  }

  it('fails closed when app.current_company_id is missing across Phase 2 tables', async () => {
    const { companyAId, fixtureA } = await seedTwoCompaniesWithFixtures();

    await dbService.runSystemTransaction(async (tx) => {
      expect(await tx.select().from(schema.categories)).toHaveLength(0);
      expect(await tx.select().from(schema.products)).toHaveLength(0);
      expect(await tx.select().from(schema.productVariants)).toHaveLength(0);
      expect(await tx.select().from(schema.warehouses)).toHaveLength(0);
      expect(await tx.select().from(schema.inventory)).toHaveLength(0);
      expect(await tx.select().from(schema.stockMovements)).toHaveLength(0);
      expect(await tx.select().from(schema.customers)).toHaveLength(0);
      expect(await tx.select().from(schema.suppliers)).toHaveLength(0);
      expect(await tx.select().from(schema.idempotencyKeys)).toHaveLength(0);
    });

    const whErr = await capturePgError(() =>
      dbService.runSystemTransaction((tx) =>
        tx.insert(schema.warehouses).values({
          companyId: companyAId,
          name: 'Rogue WH',
          code: 'ROGUE',
        }),
      ),
    );
    expect(whErr.code).toBe('42501');
    expect(whErr.message).toMatch(/row-level security/i);

    const soErr = await capturePgError(() =>
      dbService.runSystemTransaction((tx) =>
        tx.insert(schema.salesOrders).values({
          companyId: companyAId,
          customerId: fixtureA.customer.id,
          warehouseId: fixtureA.warehouse.id,
          orderNumber: 'SO-ROGUE',
          orderDate: '2026-12-18',
          subtotal: '10.00',
          totalAmount: '10.00',
        }),
      ),
    );
    expect(soErr.code).toBe('42501');
    expect(soErr.message).toMatch(/row-level security/i);
  });

  it('isolates Company A and Company B rows across sequential pooled transactions', async () => {
    const { companyAId, companyBId, fixtureB } = await seedTwoCompaniesWithFixtures();

    const rowsInA = await dbService.runInTenantTransaction(companyAId, async (tx) => ({
      categories: await tx.select().from(schema.categories),
      warehouses: await tx.select().from(schema.warehouses),
      customers: await tx.select().from(schema.customers),
      inventory: await tx.select().from(schema.inventory),
      movements: await tx.select().from(schema.stockMovements),
      idempotency: await tx.select().from(schema.idempotencyKeys),
    }));

    expect(rowsInA.categories).toHaveLength(1);
    expect(rowsInA.categories[0]?.companyId).toBe(companyAId);
    expect(rowsInA.warehouses[0]?.code).toBe('WHA');
    expect(rowsInA.customers[0]?.name).toBe('Cust A');
    expect(rowsInA.inventory).toHaveLength(1);
    expect(rowsInA.movements).toHaveLength(1);
    expect(rowsInA.idempotency).toHaveLength(1);

    // Same max:1 connection reused immediately for Company B
    const updatedFromB = await dbService.runInTenantTransaction(companyBId, async (tx) =>
      tx
        .update(schema.warehouses)
        .set({ name: 'Hijacked' })
        .where(eq(schema.warehouses.companyId, companyAId))
        .returning(),
    );
    expect(updatedFromB).toHaveLength(0);

    const rowsInB = await dbService.runInTenantTransaction(companyBId, async (tx) => ({
      warehouses: await tx.select().from(schema.warehouses),
      inventory: await tx.select().from(schema.inventory),
      idempotency: await tx.select().from(schema.idempotencyKeys),
    }));

    expect(rowsInB.warehouses).toHaveLength(1);
    expect(rowsInB.warehouses[0]?.id).toBe(fixtureB.warehouse.id);
    expect(rowsInB.inventory).toHaveLength(0);
    expect(rowsInB.idempotency).toHaveLength(0);
  });

  it('enforces composite foreign keys against cross-company relationships', async () => {
    const { companyAId, fixtureA, fixtureB } = await seedTwoCompaniesWithFixtures();

    const prodFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.products).values({
          companyId: companyAId,
          categoryId: fixtureB.category.id,
          name: 'Cross-Tenant Product',
        }),
      ),
    );
    expect(prodFkErr.code).toBe('23503');
    expect(prodFkErr.constraint).toBe('products_company_category_fk');

    const soFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.salesOrders).values({
          companyId: companyAId,
          customerId: fixtureA.customer.id,
          warehouseId: fixtureB.warehouse.id,
          orderNumber: 'SO-CROSS-1',
          orderDate: '2026-12-18',
          subtotal: '10.00',
          totalAmount: '10.00',
        }),
      ),
    );
    expect(soFkErr.code).toBe('23503');
    expect(soFkErr.constraint).toBe('sales_orders_company_warehouse_fk');
  });

  it('enforces partial unique indexes on default variants and soft-deleted SKUs', async () => {
    const { companyAId, fixtureA } = await seedTwoCompaniesWithFixtures();

    const dupDefaultErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.productVariants).values({
          companyId: companyAId,
          productId: fixtureA.product.id,
          name: 'Second Default',
          sku: 'WID-A-2',
          sellingPrice: '30.00',
          costPrice: '12.00',
          isDefault: true,
          status: 'ACTIVE',
        }),
      ),
    );
    expect(dupDefaultErr.code).toBe('23505');
    expect(dupDefaultErr.constraint).toBe('product_variants_product_default_uq');

    // Soft-deleted default can be replaced and its SKU reused
    await dbService.runInTenantTransaction(companyAId, async (tx) => {
      await tx
        .update(schema.productVariants)
        .set({ deletedAt: new Date(), isDefault: false })
        .where(eq(schema.productVariants.id, fixtureA.variant.id));

      const [replacement] = await tx
        .insert(schema.productVariants)
        .values({
          companyId: companyAId,
          productId: fixtureA.product.id,
          name: 'Reused SKU Default',
          sku: 'WID-A',
          sellingPrice: '28.00',
          costPrice: '11.00',
          isDefault: true,
          status: 'ACTIVE',
        })
        .returning();

      expect(replacement.sku).toBe('WID-A');
    });
  });

  it('enforces inventory CHECK constraints, non-zero movements, and append-only revokes on app_runtime', async () => {
    const { companyAId, fixtureA } = await seedTwoCompaniesWithFixtures();

    const availErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx
          .update(schema.inventory)
          .set({ quantityReserved: 25 })
          .where(eq(schema.inventory.warehouseId, fixtureA.warehouse.id)),
      ),
    );
    expect(availErr.code).toBe('23514');
    expect(availErr.constraint).toBe('inventory_available_nonneg_chk');

    const negReservedErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx
          .update(schema.inventory)
          .set({ quantityReserved: -1 })
          .where(eq(schema.inventory.warehouseId, fixtureA.warehouse.id)),
      ),
    );
    expect(negReservedErr.code).toBe('23514');
    expect(negReservedErr.constraint).toBe('inventory_reserved_nonneg_chk');

    const negOnHandErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx
          .update(schema.inventory)
          .set({ quantityOnHand: -1, quantityReserved: 0 })
          .where(eq(schema.inventory.warehouseId, fixtureA.warehouse.id)),
      ),
    );
    expect(negOnHandErr.code).toBe('23514');
    expect([
      'inventory_on_hand_nonneg_chk',
      'inventory_available_nonneg_chk',
    ]).toContain(negOnHandErr.constraint);

    const zeroMoveErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.stockMovements).values({
          companyId: companyAId,
          warehouseId: fixtureA.warehouse.id,
          productVariantId: fixtureA.variant.id,
          movementType: 'ADJUSTMENT',
          quantity: 0,
        }),
      ),
    );
    expect(zeroMoveErr.code).toBe('23514');
    expect(zeroMoveErr.constraint).toBe('stock_movements_quantity_nonzero_chk');

    const updateMoveErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.update(schema.stockMovements).set({ quantity: 99 }),
      ),
    );
    expect(updateMoveErr.code).toBe('42501');
    expect(updateMoveErr.message).toMatch(/permission denied/i);

    const deleteMoveErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) => tx.delete(schema.stockMovements)),
    );
    expect(deleteMoveErr.code).toBe('42501');
    expect(deleteMoveErr.message).toMatch(/permission denied/i);

    const updateIdempErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.update(schema.idempotencyKeys).set({ responseStatus: 500 }),
      ),
    );
    expect(updateIdempErr.code).toBe('42501');
    expect(updateIdempErr.message).toMatch(/permission denied/i);

    const deleteIdempErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) => tx.delete(schema.idempotencyKeys)),
    );
    expect(deleteIdempErr.code).toBe('42501');
    expect(deleteIdempErr.message).toMatch(/permission denied/i);
  });

  it('syncs updated RBAC permissions (purchases.order.cancel & Sales Staff warehouse view) in seedSystemRbac', async () => {
    const seeded = await dbService.runSystemTransaction(async (tx) => {
      const roles = await tx.select().from(schema.roles).where(isNull(schema.roles.companyId));
      const perms = await tx.select().from(schema.permissions);
      const links = await tx.select().from(schema.rolePermissions);
      return { roles, perms, links };
    });

    const cancelPerm = seeded.perms.find((p) => p.key === 'purchases.order.cancel');
    const warehouseViewPerm = seeded.perms.find((p) => p.key === 'inventory.warehouse.view');
    expect(cancelPerm).toBeDefined();
    expect(warehouseViewPerm).toBeDefined();

    const ownerRole = seeded.roles.find((r) => r.slug === 'owner')!;
    const managerRole = seeded.roles.find((r) => r.slug === 'manager')!;
    const salesStaffRole = seeded.roles.find((r) => r.slug === 'sales_staff')!;

    expect(
      seeded.links.some((l) => l.roleId === ownerRole.id && l.permissionId === cancelPerm!.id),
    ).toBe(true);
    expect(
      seeded.links.some((l) => l.roleId === managerRole.id && l.permissionId === cancelPerm!.id),
    ).toBe(true);
    expect(
      seeded.links.some(
        (l) => l.roleId === salesStaffRole.id && l.permissionId === warehouseViewPerm!.id,
      ),
    ).toBe(true);
  });
});
