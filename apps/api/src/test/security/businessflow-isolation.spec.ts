import { INestApplication } from '@nestjs/common';
import * as argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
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

interface SeededActor {
  userId: string;
  email: string;
  token: string;
}

describe('BusinessFlow Cross-Company Isolation, Spoofing & RBAC Matrix (Supertest)', () => {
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

  async function seedCompany(name: string, slug: string): Promise<string> {
    const [company] = await ownerDb
      .insert(companies)
      .values({ name, slug, status: 'ACTIVE' })
      .returning({ id: companies.id });
    return company!.id;
  }

  async function seedActor(
    companyId: string,
    roleSlug: string,
    email: string,
    name: string,
  ): Promise<SeededActor> {
    const password = 'Password123!';
    const passwordHash = await argon2.hash(password);
    const [user] = await ownerDb
      .insert(users)
      .values({
        email: email.toLowerCase(),
        passwordHash,
        name,
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
      })
      .returning({ id: users.id });

    const [membership] = await ownerDb
      .insert(companyMemberships)
      .values({
        companyId,
        userId: user!.id,
        status: 'ACTIVE',
      })
      .returning({ id: companyMemberships.id });

    const [role] = await ownerDb
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.slug, roleSlug), isNull(roles.companyId), eq(roles.isSystem, true)))
      .limit(1);

    if (!role) {
      throw new Error(`System role not found: ${roleSlug}`);
    }

    await ownerDb.insert(membershipRoles).values({
      companyId,
      membershipId: membership!.id,
      roleId: role.id,
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    return {
      userId: user!.id,
      email,
      token: loginRes.body.data.accessToken as string,
    };
  }

  function authHeaders(token: string, companyId: string) {
    return {
      Authorization: `Bearer ${token}`,
      'X-Company-Id': companyId,
    };
  }

  async function populateCompanyAResources(ownerAToken: string, companyAId: string) {
    const catRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/categories')
      .set(authHeaders(ownerAToken, companyAId))
      .send({ name: 'Electronics' })
      .expect(201);
    const categoryId = catRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(authHeaders(ownerAToken, companyAId))
      .send({
        name: 'Wireless Barcode Scanner',
        categoryId,
        hasVariants: true,
        variants: [
          {
            name: 'Black',
            sku: 'WBS-BLK',
            sellingPrice: '120.00',
            costPrice: '75.00',
            isDefault: true,
          },
          {
            name: 'White',
            sku: 'WBS-WHT',
            sellingPrice: '125.00',
            costPrice: '78.00',
            isDefault: false,
          },
        ],
      })
      .expect(201);
    const productId = prodRes.body.data.id as string;
    const variants = prodRes.body.data.variants as Array<{ id: string; isDefault: boolean }>;
    const variantId = variants.find((v) => v.isDefault)!.id;
    const secondVariantId = variants.find((v) => !v.isDefault)!.id;

    const wh1Res = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(authHeaders(ownerAToken, companyAId))
      .send({ name: 'Main WH', code: 'WH-MAIN' })
      .expect(201);
    const wh1Id = wh1Res.body.data.id as string;

    const wh2Res = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(authHeaders(ownerAToken, companyAId))
      .send({ name: 'Branch WH', code: 'WH-BR' })
      .expect(201);
    const wh2Id = wh2Res.body.data.id as string;

    await request(app.getHttpServer())
      .post('/api/v1/businessflow/inventory/adjustments')
      .set(authHeaders(ownerAToken, companyAId))
      .send({
        warehouseId: wh1Id,
        productVariantId: variantId,
        quantityChange: 25,
        reason: 'Initial opening stock',
      })
      .expect(201);

    const invRes = await request(app.getHttpServer())
      .get('/api/v1/businessflow/inventory')
      .set(authHeaders(ownerAToken, companyAId))
      .expect(200);
    const inventoryId = invRes.body.data[0].id as string;

    const transferRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/inventory/transfers')
      .set(authHeaders(ownerAToken, companyAId))
      .send({
        sourceWarehouseId: wh1Id,
        destinationWarehouseId: wh2Id,
        items: [{ productVariantId: variantId, quantity: 5 }],
      })
      .expect(201);
    const transferId = transferRes.body.data.id as string;

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(authHeaders(ownerAToken, companyAId))
      .send({ name: 'Retail Mart A', email: 'buyer-a@example.com' })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    const suppRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/suppliers')
      .set(authHeaders(ownerAToken, companyAId))
      .send({ name: 'Global Supply A', email: 'supplier-a@example.com' })
      .expect(201);
    const supplierId = suppRes.body.data.id as string;

    const poRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(authHeaders(ownerAToken, companyAId))
      .send({
        supplierId,
        defaultWarehouseId: wh1Id,
        orderDate: '2026-12-19',
        items: [{ productVariantId: variantId, quantity: 10, unitCost: '70.00' }],
      })
      .expect(201);
    const poId = poRes.body.data.id as string;
    const poItemId = poRes.body.data.items[0].id as string;

    const soRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(authHeaders(ownerAToken, companyAId))
      .send({
        customerId,
        warehouseId: wh1Id,
        orderDate: '2026-12-19',
        items: [{ productVariantId: variantId, quantity: 2, unitPrice: '120.00' }],
      })
      .expect(201);
    const soId = soRes.body.data.id as string;

    return {
      categoryId,
      productId,
      variantId,
      secondVariantId,
      wh1Id,
      wh2Id,
      inventoryId,
      transferId,
      customerId,
      supplierId,
      poId,
      poItemId,
      soId,
    };
  }

  it('isolates all BusinessFlow entities between Company A and Company B and blocks spoofing & cross-company FKs', async () => {
    const companyAId = await seedCompany('Acme Commerce Co', 'acme-commerce-a');
    const companyBId = await seedCompany('Beacon Freight Ltd', 'beacon-freight-b');
    const ownerA = await seedActor(companyAId, 'owner', 'owner-a@test.local', 'Owner A');
    const ownerB = await seedActor(companyBId, 'owner', 'owner-b@test.local', 'Owner B');

    const a = await populateCompanyAResources(ownerA.token, companyAId);

    // 1. Owner B targeting Company A with X-Company-Id spoofing -> 403 TENANT_ACCESS_DENIED
    const spoofRes = await request(app.getHttpServer())
      .get('/api/v1/businessflow/products')
      .set(authHeaders(ownerB.token, companyAId))
      .expect(403);
    expect(spoofRes.body.error.code).toBe('TENANT_ACCESS_DENIED');

    // 2. Owner B targeting Company A IDs under Company B context -> 404 RESOURCE_NOT_FOUND
    const bHeaders = authHeaders(ownerB.token, companyBId);
    const readPaths = [
      `/api/v1/businessflow/categories/${a.categoryId}`,
      `/api/v1/businessflow/products/${a.productId}`,
      `/api/v1/businessflow/products/${a.productId}/variants`,
      `/api/v1/businessflow/warehouses/${a.wh1Id}`,
      `/api/v1/businessflow/inventory/${a.inventoryId}`,
      `/api/v1/businessflow/inventory/transfers/${a.transferId}`,
      `/api/v1/businessflow/customers/${a.customerId}`,
      `/api/v1/businessflow/suppliers/${a.supplierId}`,
      `/api/v1/businessflow/purchase-orders/${a.poId}`,
      `/api/v1/businessflow/sales-orders/${a.soId}`,
    ];
    for (const path of readPaths) {
      const res = await request(app.getHttpServer()).get(path).set(bHeaders);
      expect(res.status, `GET ${path}`).toBe(404);
      expect(res.body.error.code).toBe('RESOURCE_NOT_FOUND');
    }

    // Mutations by Owner B on Company A resources -> 404
    await request(app.getHttpServer())
      .patch(`/api/v1/businessflow/categories/${a.categoryId}`)
      .set(bHeaders)
      .send({ name: 'Hijacked' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/businessflow/categories/${a.categoryId}`)
      .set(bHeaders)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/businessflow/products/${a.productId}/default-variant`)
      .set(bHeaders)
      .send({ variantId: a.secondVariantId })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/businessflow/products/${a.productId}`)
      .set(bHeaders)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/businessflow/warehouses/${a.wh1Id}`)
      .set(bHeaders)
      .send({ name: 'Hijacked WH' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/businessflow/customers/${a.customerId}`)
      .set(bHeaders)
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/businessflow/suppliers/${a.supplierId}`)
      .set(bHeaders)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${a.poId}/confirm`)
      .set(bHeaders)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${a.poId}/receive`)
      .set(bHeaders)
      .send({ warehouseId: a.wh1Id, items: [{ purchaseOrderItemId: a.poItemId, quantity: 1 }] })
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${a.poId}/cancel`)
      .set(bHeaders)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/sales-orders/${a.soId}/confirm`)
      .set(bHeaders)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/sales-orders/${a.soId}/cancel`)
      .set(bHeaders)
      .expect(404);

    // 3. Cross-company FK attempts under Company B context -> rejected (404 / 422 / 403)
    const bWhRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(bHeaders)
      .send({ name: 'B Main WH', code: 'B-MAIN' })
      .expect(201);
    const bWhId = bWhRes.body.data.id as string;

    const bCustRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(bHeaders)
      .send({ name: 'Customer B' })
      .expect(201);
    const bCustId = bCustRes.body.data.id as string;

    const bSuppRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/suppliers')
      .set(bHeaders)
      .send({ name: 'Supplier B' })
      .expect(201);
    const bSuppId = bSuppRes.body.data.id as string;

    const bProdRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(bHeaders)
      .send({
        name: 'B Simple',
        hasVariants: false,
        sku: 'B-SMP-1',
        sellingPrice: '10.00',
        costPrice: '5.00',
      })
      .expect(201);
    const bVariantId = bProdRes.body.data.variants[0].id as string;

    // Company B product referencing Company A categoryId
    const crossCatRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(bHeaders)
      .send({
        name: 'Cross Cat Product',
        categoryId: a.categoryId,
        hasVariants: false,
        sku: 'CROSS-1',
        sellingPrice: '10.00',
        costPrice: '5.00',
      });
    expect([403, 404, 422]).toContain(crossCatRes.status);

    // Company B transfer referencing Company A warehouseId
    const crossTransferRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/inventory/transfers')
      .set(bHeaders)
      .send({
        sourceWarehouseId: bWhId,
        destinationWarehouseId: a.wh1Id,
        items: [{ productVariantId: bVariantId, quantity: 1 }],
      });
    expect([403, 404, 422]).toContain(crossTransferRes.status);

    // Company B PO referencing Company A supplierId / variantId
    const crossPoRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(bHeaders)
      .send({
        supplierId: a.supplierId,
        defaultWarehouseId: bWhId,
        orderDate: '2026-12-19',
        items: [{ productVariantId: a.variantId, quantity: 1, unitCost: '10.00' }],
      });
    expect([403, 404, 422]).toContain(crossPoRes.status);

    const crossPoValidSuppRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(bHeaders)
      .send({
        supplierId: bSuppId,
        defaultWarehouseId: bWhId,
        orderDate: '2026-12-19',
        items: [{ productVariantId: a.variantId, quantity: 1, unitCost: '10.00' }],
      });
    expect([403, 404, 422]).toContain(crossPoValidSuppRes.status);

    // Company B SO referencing Company A customerId / warehouseId / variantId
    const crossSoCustRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(bHeaders)
      .send({
        customerId: a.customerId,
        warehouseId: bWhId,
        orderDate: '2026-12-19',
        items: [{ productVariantId: bVariantId, quantity: 1, unitPrice: '10.00' }],
      });
    expect([403, 404, 422]).toContain(crossSoCustRes.status);

    const crossSoWhRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(bHeaders)
      .send({
        customerId: bCustId,
        warehouseId: a.wh1Id,
        orderDate: '2026-12-19',
        items: [{ productVariantId: bVariantId, quantity: 1, unitPrice: '10.00' }],
      });
    expect([403, 404, 422]).toContain(crossSoWhRes.status);

    // Body companyId spoofing rejected or ignored so record belongs only to Company B
    const bodySpoofRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(bHeaders)
      .send({ name: 'Body Spoof Customer', companyId: companyAId });
    if (bodySpoofRes.status === 201) {
      expect(bodySpoofRes.body.data.companyId).toBe(companyBId);
    } else {
      expect([400, 403, 422]).toContain(bodySpoofRes.status);
    }
  });

  it('enforces RBAC boundaries for Driver, Sales Staff, Purchase Staff, and Manager', async () => {
    const companyAId = await seedCompany('RBAC Test Co', 'rbac-test-co');
    const owner = await seedActor(companyAId, 'owner', 'owner@rbac.local', 'Owner');
    const manager = await seedActor(companyAId, 'manager', 'manager@rbac.local', 'Manager');
    const salesStaff = await seedActor(companyAId, 'sales_staff', 'sales@rbac.local', 'Sales Staff');
    const purchaseStaff = await seedActor(
      companyAId,
      'purchase_staff',
      'purchase@rbac.local',
      'Purchase Staff',
    );
    const driver = await seedActor(companyAId, 'driver', 'driver@rbac.local', 'Driver');

    const a = await populateCompanyAResources(owner.token, companyAId);

    // Driver gets 403 PERMISSION_DENIED on all BusinessFlow endpoints
    const driverHeaders = authHeaders(driver.token, companyAId);
    const driverDeniedPaths = [
      '/api/v1/businessflow/categories',
      '/api/v1/businessflow/products',
      '/api/v1/businessflow/warehouses',
      '/api/v1/businessflow/inventory',
      '/api/v1/businessflow/customers',
      '/api/v1/businessflow/suppliers',
      '/api/v1/businessflow/purchase-orders',
      '/api/v1/businessflow/sales-orders',
    ];
    for (const path of driverDeniedPaths) {
      const res = await request(app.getHttpServer()).get(path).set(driverHeaders);
      expect(res.status, `Driver GET ${path}`).toBe(403);
      expect(res.body.error.code).toBe('PERMISSION_DENIED');
    }

    // Sales Staff: can view warehouses/products, create customer, create/update draft SO
    // Cannot confirm/cancel SO or access POs
    const salesHeaders = authHeaders(salesStaff.token, companyAId);
    await request(app.getHttpServer())
      .get('/api/v1/businessflow/warehouses')
      .set(salesHeaders)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/businessflow/products')
      .set(salesHeaders)
      .expect(200);

    const salesCustRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(salesHeaders)
      .send({ name: 'Sales Created Customer' })
      .expect(201);

    const draftSoRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(salesHeaders)
      .send({
        customerId: salesCustRes.body.data.id,
        warehouseId: a.wh1Id,
        orderDate: '2026-12-19',
        items: [{ productVariantId: a.variantId, quantity: 1, unitPrice: '120.00' }],
      })
      .expect(201);
    const draftSoId = draftSoRes.body.data.id as string;

    await request(app.getHttpServer())
      .patch(`/api/v1/businessflow/sales-orders/${draftSoId}`)
      .set(salesHeaders)
      .send({ notes: 'Updated by sales staff' })
      .expect(200);

    const salesConfirmRes = await request(app.getHttpServer())
      .post(`/api/v1/businessflow/sales-orders/${draftSoId}/confirm`)
      .set(salesHeaders)
      .expect(403);
    expect(salesConfirmRes.body.error.code).toBe('PERMISSION_DENIED');

    const salesCancelRes = await request(app.getHttpServer())
      .post(`/api/v1/businessflow/sales-orders/${draftSoId}/cancel`)
      .set(salesHeaders)
      .expect(403);
    expect(salesCancelRes.body.error.code).toBe('PERMISSION_DENIED');

    const salesPoRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(salesHeaders)
      .send({
        supplierId: a.supplierId,
        defaultWarehouseId: a.wh1Id,
        orderDate: '2026-12-19',
        items: [{ productVariantId: a.variantId, quantity: 1, unitCost: '50.00' }],
      })
      .expect(403);
    expect(salesPoRes.body.error.code).toBe('PERMISSION_DENIED');

    // Purchase Staff: can create PO & receive confirmed PO, gets 403 on PO cancel
    // Manager succeeds on PO cancel
    const purchaseHeaders = authHeaders(purchaseStaff.token, companyAId);
    const createdPoRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(purchaseHeaders)
      .send({
        supplierId: a.supplierId,
        defaultWarehouseId: a.wh1Id,
        orderDate: '2026-12-19',
        items: [{ productVariantId: a.variantId, quantity: 4, unitCost: '65.00' }],
      })
      .expect(201);
    const createdPoId = createdPoRes.body.data.id as string;
    const createdPoItemId = createdPoRes.body.data.items[0].id as string;

    // Confirm as manager (requires purchases.order.approve)
    const managerHeaders = authHeaders(manager.token, companyAId);
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${createdPoId}/confirm`)
      .set(managerHeaders)
      .expect(200);

    // Purchase Staff can receive
    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${createdPoId}/receive`)
      .set(purchaseHeaders)
      .send({
        warehouseId: a.wh1Id,
        items: [{ purchaseOrderItemId: createdPoItemId, quantity: 1 }],
      })
      .expect(200);

    // Purchase Staff CANNOT cancel PO
    const poCancelDenied = await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${createdPoId}/cancel`)
      .set(purchaseHeaders)
      .expect(403);
    expect(poCancelDenied.body.error.code).toBe('PERMISSION_DENIED');

    // Cancel a fresh DRAFT PO as Manager -> 200
    const poToCancelRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(purchaseHeaders)
      .send({
        supplierId: a.supplierId,
        defaultWarehouseId: a.wh1Id,
        orderDate: '2026-12-19',
        items: [{ productVariantId: a.variantId, quantity: 2, unitCost: '65.00' }],
      })
      .expect(201);

    const managerCancelRes = await request(app.getHttpServer())
      .post(`/api/v1/businessflow/purchase-orders/${poToCancelRes.body.data.id}/cancel`)
      .set(managerHeaders)
      .expect(200);
    expect(managerCancelRes.body.data.status).toBe('CANCELLED');
  });
});
