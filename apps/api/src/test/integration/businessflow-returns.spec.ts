import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import * as argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  categories,
  companies,
  companyMemberships,
  customers,
  inventory,
  membershipRoles,
  products,
  productVariants,
  roles,
  salesOrderItems,
  salesOrders,
  stockMovements,
  users,
  warehouses,
} from '../../infrastructure/database/schema';
import { createTestApp } from '../helpers/create-test-app';
import { getTestMigrationUrl, resetTestDb } from '../helpers/test-db';

interface SeededAuth {
  companyId: string;
  userId: string;
  headers: {
    Authorization: string;
    'X-Company-Id': string;
  };
}

describe('BusinessFlow RMA Returns API Integration, Inventory Restock & RBAC (Supertest)', () => {
  let app: INestApplication;
  let ownerPool: Pool;
  let ownerDb: ReturnType<typeof drizzle>;

  beforeAll(async () => {
    app = await createTestApp();
    ownerPool = new Pool({ connectionString: getTestMigrationUrl(), max: 2 });
    ownerDb = drizzle(ownerPool);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await app.close();
    await ownerPool.end();
  });

  async function seedUserInCompany(
    companyId: string,
    email: string,
    roleSlug: string,
  ): Promise<SeededAuth> {
    const password = 'Password123!';
    const passwordHash = await argon2.hash(password);
    const [user] = await ownerDb
      .insert(users)
      .values({
        email,
        name: `User ${roleSlug}`,
        passwordHash,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      })
      .returning();

    const [membership] = await ownerDb
      .insert(companyMemberships)
      .values({ companyId, userId: user!.id, status: 'ACTIVE' })
      .returning();

    const [role] = await ownerDb
      .select()
      .from(roles)
      .where(and(isNull(roles.companyId), eq(roles.slug, roleSlug)))
      .limit(1);

    await ownerDb.insert(membershipRoles).values({
      companyId,
      membershipId: membership!.id,
      roleId: role!.id,
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    const token = loginRes.body.data.accessToken as string;
    return {
      companyId,
      userId: user!.id,
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Company-Id': companyId,
      },
    };
  }

  async function seedTenantFixture(suffix: string) {
    const [company] = await ownerDb
      .insert(companies)
      .values({
        name: `RMA Co ${suffix}`,
        slug: `rma-co-${suffix}-${randomUUID().slice(0, 6)}`,
        status: 'ACTIVE',
      })
      .returning();

    const owner = await seedUserInCompany(
      company!.id,
      `owner-${suffix}-${randomUUID().slice(0, 6)}@example.local`,
      'owner',
    );

    const [category] = await ownerDb
      .insert(categories)
      .values({ companyId: company!.id, name: `Cat ${suffix}` })
      .returning();
    const [product] = await ownerDb
      .insert(products)
      .values({
        companyId: company!.id,
        categoryId: category!.id,
        name: `Widget ${suffix}`,
        hasVariants: false,
      })
      .returning();
    const [variant] = await ownerDb
      .insert(productVariants)
      .values({
        companyId: company!.id,
        productId: product!.id,
        name: 'Default',
        sku: `WDG-${suffix}`,
        sellingPrice: '40.00',
        costPrice: '15.00',
        isDefault: true,
      })
      .returning();
    const [warehouse] = await ownerDb
      .insert(warehouses)
      .values({ companyId: company!.id, name: `WH ${suffix}`, code: `WH-${suffix}` })
      .returning();
    await ownerDb.insert(inventory).values({
      companyId: company!.id,
      warehouseId: warehouse!.id,
      productVariantId: variant!.id,
      quantityOnHand: 5,
      quantityReserved: 0,
    });
    const [customer] = await ownerDb
      .insert(customers)
      .values({ companyId: company!.id, name: `Customer ${suffix}` })
      .returning();
    const [so] = await ownerDb
      .insert(salesOrders)
      .values({
        companyId: company!.id,
        customerId: customer!.id,
        warehouseId: warehouse!.id,
        orderNumber: `SO-${suffix}`,
        orderDate: '2026-12-27',
        status: 'DELIVERED',
        subtotal: '120.00',
        totalAmount: '120.00',
        createdBy: owner.userId,
      })
      .returning();
    const [soItem] = await ownerDb
      .insert(salesOrderItems)
      .values({
        companyId: company!.id,
        salesOrderId: so!.id,
        productVariantId: variant!.id,
        productNameSnapshot: `Widget ${suffix}`,
        skuSnapshot: `WDG-${suffix}`,
        quantity: 3,
        unitPrice: '40.00',
        totalAmount: '120.00',
      })
      .returning();

    return {
      companyId: company!.id,
      owner,
      variant: variant!,
      warehouse: warehouse!,
      so: so!,
      soItem: soItem!,
    };
  }

  it('runs full RMA lifecycle with idempotency, SALE_RETURN restock, and exact refund math', async () => {
    const f = await seedTenantFixture('full');
    const createIdem = `rma-create-${randomUUID()}`;
    const refundIdem = `rma-refund-${randomUUID()}`;

    const createPayload = {
      salesOrderId: f.so.id,
      reason: 'DEFECTIVE',
      items: [{ salesOrderItemId: f.soItem.id, quantity: 2, restock: true }],
    };

    const created = await request(app.getHttpServer())
      .post('/api/v1/businessflow/returns')
      .set(f.owner.headers)
      .set('Idempotency-Key', createIdem)
      .send(createPayload)
      .expect(201);

    const rmaId = created.body.data.id as string;
    expect(created.body.data.status).toBe('REQUESTED');
    expect(created.body.data.refundAmount).toBe('80.00');

    // Replay returns same RMA
    const replayed = await request(app.getHttpServer())
      .post('/api/v1/businessflow/returns')
      .set(f.owner.headers)
      .set('Idempotency-Key', createIdem)
      .send(createPayload)
      .expect(201);
    expect(replayed.body.data.id).toBe(rmaId);

    // Over-returning remaining quantity (1 left) fails with 422
    await request(app.getHttpServer())
      .post('/api/v1/businessflow/returns')
      .set(f.owner.headers)
      .send({
        salesOrderId: f.so.id,
        reason: 'DAMAGED',
        items: [{ salesOrderItemId: f.soItem.id, quantity: 2, restock: true }],
      })
      .expect(422);

    // Approve -> Receive (restocks +2) -> Refund
    const approved = await request(app.getHttpServer())
      .post(`/api/v1/businessflow/returns/${rmaId}/approve`)
      .set(f.owner.headers)
      .expect(200);
    expect(approved.body.data.status).toBe('APPROVED');

    const received = await request(app.getHttpServer())
      .post(`/api/v1/businessflow/returns/${rmaId}/receive`)
      .set(f.owner.headers)
      .send({})
      .expect(200);
    expect(received.body.data.status).toBe('RECEIVED');

    // Verify inventory increased from 5 to 7 with SALE_RETURN movement
    const [invRow] = await ownerDb
      .select()
      .from(inventory)
      .where(
        and(
          eq(inventory.companyId, f.companyId),
          eq(inventory.warehouseId, f.warehouse.id),
          eq(inventory.productVariantId, f.variant.id),
        ),
      );
    expect(invRow!.quantityOnHand).toBe(7);

    const movements = await ownerDb
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.companyId, f.companyId), eq(stockMovements.referenceId, rmaId)));
    expect(movements).toHaveLength(1);
    expect(movements[0]!.movementType).toBe('SALE_RETURN');
    expect(movements[0]!.quantity).toBe(2);

    // Reject refund exceeding RMA value
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/returns/${rmaId}/refund`)
      .set(f.owner.headers)
      .send({ refundMethod: 'CARD', refundAmount: '90.00' })
      .expect(422);

    // Issue partial refund with Idempotency-Key
    const refunded = await request(app.getHttpServer())
      .post(`/api/v1/businessflow/returns/${rmaId}/refund`)
      .set(f.owner.headers)
      .set('Idempotency-Key', refundIdem)
      .send({ refundMethod: 'CARD', refundAmount: '75.00', refundReference: 'CH-REF-1' })
      .expect(200);
    expect(refunded.body.data.status).toBe('REFUNDED');
    expect(refunded.body.data.refundAmount).toBe('75.00');
  });

  it('enforces cross-company isolation and RBAC on RMA endpoints', async () => {
    const a = await seedTenantFixture('iso-a');
    const b = await seedTenantFixture('iso-b');

    const salesStaff = await seedUserInCompany(
      a.companyId,
      `sales-${randomUUID().slice(0, 6)}@example.local`,
      'sales_staff',
    );
    const driver = await seedUserInCompany(
      a.companyId,
      `driver-${randomUUID().slice(0, 6)}@example.local`,
      'driver',
    );

    const created = await request(app.getHttpServer())
      .post('/api/v1/businessflow/returns')
      .set(salesStaff.headers)
      .send({
        salesOrderId: a.so.id,
        reason: 'WRONG_ITEM',
        items: [{ salesOrderItemId: a.soItem.id, quantity: 1, restock: true }],
      })
      .expect(201);
    const rmaId = created.body.data.id as string;

    // Company B cannot view Company A's return
    await request(app.getHttpServer())
      .get(`/api/v1/businessflow/returns/${rmaId}`)
      .set(b.owner.headers)
      .expect(404);

    // Sales Staff cannot approve returns
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/returns/${rmaId}/approve`)
      .set(salesStaff.headers)
      .expect(403);

    // Driver cannot view returns
    await request(app.getHttpServer())
      .get('/api/v1/businessflow/returns')
      .set(driver.headers)
      .expect(403);
  });
});
