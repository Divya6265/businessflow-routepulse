import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  companies,
  companyMemberships,
  membershipRoles,
  roles,
  users,
} from '../../infrastructure/database/schema';
import { createTestApp } from '../helpers/create-test-app';
import { getTestMigrationUrl, resetTestDb } from '../helpers/test-db';

describe('BusinessFlow HTTP Concurrency, Idempotency & OpenAPI (Supertest)', () => {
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

  async function seedOwnerContext() {
    const [company] = await ownerDb
      .insert(companies)
      .values({ name: 'Concurrency Co', slug: `concurrency-${randomUUID().slice(0, 8)}`, status: 'ACTIVE' })
      .returning({ id: companies.id });
    const companyId = company!.id;

    const email = `owner-${randomUUID().slice(0, 8)}@concurrency.local`;
    const password = 'Password123!';
    const passwordHash = await argon2.hash(password);
    const [user] = await ownerDb
      .insert(users)
      .values({
        email,
        passwordHash,
        name: 'Owner',
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
      })
      .returning({ id: users.id });

    const [membership] = await ownerDb
      .insert(companyMemberships)
      .values({ companyId, userId: user!.id, status: 'ACTIVE' })
      .returning({ id: companyMemberships.id });

    const [role] = await ownerDb
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.slug, 'owner'), isNull(roles.companyId), eq(roles.isSystem, true)))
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

    return {
      companyId,
      headers: {
        Authorization: `Bearer ${loginRes.body.data.accessToken as string}`,
        'X-Company-Id': companyId,
      },
    };
  }

  it('generates clean OpenAPI document across all Phase 1 and Phase 2 DTOs', () => {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('BusinessFlow + RoutePulse API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const rawDoc = SwaggerModule.createDocument(app, swaggerConfig);
    const cleanDoc = cleanupOpenApiDoc(rawDoc);

    expect(cleanDoc.paths).toBeDefined();
    expect(cleanDoc.paths['/api/v1/businessflow/products']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/businessflow/inventory/transfers']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/businessflow/purchase-orders']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/businessflow/sales-orders']).toBeDefined();
  });

  it('keeps exactly one active default variant under concurrent default switches and delete', async () => {
    const { headers } = await seedOwnerContext();

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(headers)
      .send({
        name: 'Thermal Label Printer',
        hasVariants: true,
        variants: [
          { name: 'V1', sku: 'TLP-1', sellingPrice: '100.00', costPrice: '60.00', isDefault: true },
          { name: 'V2', sku: 'TLP-2', sellingPrice: '110.00', costPrice: '65.00', isDefault: false },
          { name: 'V3', sku: 'TLP-3', sellingPrice: '120.00', costPrice: '70.00', isDefault: false },
        ],
      })
      .expect(201);

    const productId = prodRes.body.data.id as string;
    const variants = prodRes.body.data.variants as Array<{ id: string; name: string }>;
    const v1 = variants.find((v) => v.name === 'V1')!.id;
    const v2 = variants.find((v) => v.name === 'V2')!.id;
    const v3 = variants.find((v) => v.name === 'V3')!.id;

    const results = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/businessflow/products/${productId}/default-variant`)
        .set(headers)
        .send({ variantId: v2 }),
      request(app.getHttpServer())
        .patch(`/api/v1/businessflow/products/${productId}/default-variant`)
        .set(headers)
        .send({ variantId: v3 }),
      request(app.getHttpServer())
        .delete(`/api/v1/businessflow/products/${productId}/variants/${v1}`)
        .set(headers)
        .send({ replacementDefaultVariantId: v2 }),
    ]);

    for (const res of results) {
      expect([200, 404, 409]).toContain(res.status);
    }

    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/products/${productId}`)
      .set(headers)
      .expect(200);

    const activeDefaults = (
      detailRes.body.data.variants as Array<{ isDefault: boolean; status: string }>
    ).filter((v) => v.isDefault && v.status === 'ACTIVE');
    expect(activeDefaults).toHaveLength(1);
  });

  it('prevents stock over-reservation under parallel Sales Order confirm requests', async () => {
    const { headers } = await seedOwnerContext();

    const whRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(headers)
      .send({ name: 'Race WH', code: 'WH-RACE' })
      .expect(201);
    const warehouseId = whRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(headers)
      .send({
        name: 'Pallet Wrap',
        hasVariants: false,
        sku: 'PWR-1',
        sellingPrice: '20.00',
        costPrice: '12.00',
      })
      .expect(201);
    const variantId = prodRes.body.data.variants[0].id as string;

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(headers)
      .send({ name: 'Fast Buyer' })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    await request(app.getHttpServer())
      .post('/api/v1/businessflow/inventory/adjustments')
      .set(headers)
      .send({
        warehouseId,
        productVariantId: variantId,
        quantityChange: 10,
        reason: 'Opening stock for race test',
      })
      .expect(201);

    const so1Res = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(headers)
      .send({
        customerId,
        warehouseId,
        orderDate: '2026-12-19',
        items: [{ productVariantId: variantId, quantity: 7, unitPrice: '20.00' }],
      })
      .expect(201);

    const so2Res = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(headers)
      .send({
        customerId,
        warehouseId,
        orderDate: '2026-12-19',
        items: [{ productVariantId: variantId, quantity: 7, unitPrice: '20.00' }],
      })
      .expect(201);

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/businessflow/sales-orders/${so1Res.body.data.id}/confirm`)
        .set(headers),
      request(app.getHttpServer())
        .post(`/api/v1/businessflow/sales-orders/${so2Res.body.data.id}/confirm`)
        .set(headers),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('INSUFFICIENT_STOCK');

    const invRes = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/inventory?warehouseId=${warehouseId}&productVariantId=${variantId}`)
      .set(headers)
      .expect(200);
    expect(invRes.body.data[0].quantityOnHand).toBe(10);
    expect(invRes.body.data[0].quantityReserved).toBe(7);
    expect(invRes.body.data[0].quantityAvailable).toBe(3);
  });

  it('serializes concurrent Idempotency-Key retries for PO receive and SO confirm and rejects mismatched payloads', async () => {
    const { headers } = await seedOwnerContext();

    const whRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(headers)
      .send({ name: 'Idem WH', code: 'WH-IDEM' })
      .expect(201);
    const warehouseId = whRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(headers)
      .send({
        name: 'Shipping Box',
        hasVariants: false,
        sku: 'BOX-1',
        sellingPrice: '5.00',
        costPrice: '2.00',
      })
      .expect(201);
    const variantId = prodRes.body.data.variants[0].id as string;

    const suppRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/suppliers')
      .set(headers)
      .send({ name: 'Box Supplier' })
      .expect(201);
    const supplierId = suppRes.body.data.id as string;

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(headers)
      .send({ name: 'Box Buyer' })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    const poRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(headers)
      .send({
        supplierId,
        defaultWarehouseId: warehouseId,
        orderDate: '2026-12-19',
        items: [{ productVariantId: variantId, quantity: 10, unitCost: '2.00' }],
      })
      .expect(201);
    const poId = poRes.body.data.id as string;
    const poItemId = poRes.body.data.items[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${poId}/confirm`)
      .set(headers)
      .expect(200);

    // 3 concurrent PO receive requests with identical Idempotency-Key
    const poKey = randomUUID();
    const receivePayload = {
      warehouseId,
      items: [{ purchaseOrderItemId: poItemId, quantity: 4 }],
    };
    const receiveResults = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/businessflow/purchase-orders/${poId}/receive`)
        .set({ ...headers, 'Idempotency-Key': poKey })
        .send(receivePayload),
      request(app.getHttpServer())
        .post(`/api/v1/businessflow/purchase-orders/${poId}/receive`)
        .set({ ...headers, 'Idempotency-Key': poKey })
        .send(receivePayload),
      request(app.getHttpServer())
        .post(`/api/v1/businessflow/purchase-orders/${poId}/receive`)
        .set({ ...headers, 'Idempotency-Key': poKey })
        .send(receivePayload),
    ]);

    for (const res of receiveResults) {
      expect(res.status).toBe(200);
    }

    const poDetailRes = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/purchase-orders/${poId}`)
      .set(headers)
      .expect(200);
    expect(poDetailRes.body.data.items[0].receivedQuantity).toBe(4);

    // Same key with mismatched payload -> 409 DUPLICATE_IDEMPOTENCY_KEY
    const mismatchRes = await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${poId}/receive`)
      .set({ ...headers, 'Idempotency-Key': poKey })
      .send({
        warehouseId,
        items: [{ purchaseOrderItemId: poItemId, quantity: 5 }],
      })
      .expect(409);
    expect(mismatchRes.body.error.code).toBe('DUPLICATE_IDEMPOTENCY_KEY');

    // 3 concurrent SO confirm requests with identical Idempotency-Key
    const soRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(headers)
      .send({
        customerId,
        warehouseId,
        orderDate: '2026-12-19',
        items: [{ productVariantId: variantId, quantity: 3, unitPrice: '5.00' }],
      })
      .expect(201);
    const soId = soRes.body.data.id as string;

    const soKey = randomUUID();
    const confirmResults = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/businessflow/sales-orders/${soId}/confirm`)
        .set({ ...headers, 'Idempotency-Key': soKey }),
      request(app.getHttpServer())
        .post(`/api/v1/businessflow/sales-orders/${soId}/confirm`)
        .set({ ...headers, 'Idempotency-Key': soKey }),
      request(app.getHttpServer())
        .post(`/api/v1/businessflow/sales-orders/${soId}/confirm`)
        .set({ ...headers, 'Idempotency-Key': soKey }),
    ]);

    for (const res of confirmResults) {
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CONFIRMED');
    }

    const invRes = await request(app.getHttpServer())
      .get(`/api/v1/businessflow/inventory?warehouseId=${warehouseId}&productVariantId=${variantId}`)
      .set(headers)
      .expect(200);
    expect(invRes.body.data[0].quantityOnHand).toBe(4);
    expect(invRes.body.data[0].quantityReserved).toBe(3);
    expect(invRes.body.data[0].quantityAvailable).toBe(1);
  });
});
