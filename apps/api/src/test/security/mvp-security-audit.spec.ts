import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import type { SystemRoleSlug } from '@workspace/shared';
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
  membershipId: string;
  email: string;
  token: string;
  headers: {
    Authorization: string;
    'X-Company-Id': string;
  };
}

interface CrossModuleFixture {
  warehouseId: string;
  productId: string;
  variantId: string;
  customerId: string;
  salesOrderId: string;
  salesOrderItemId: string;
  driverId: string;
  vehicleId: string;
  deliveryId: string;
  presignedFileId: string;
}

function assertSafeErrorEnvelope(res: request.Response, expectedStatus: number, label: string) {
  expect(res.status, label).toBe(expectedStatus);
  expect(res.body, label).toMatchObject({
    success: false,
    error: {
      code: expect.any(String),
      message: expect.any(String),
      details: expect.any(Array),
    },
  });

  const serialized = JSON.stringify(res.body);
  expect(serialized, `${label} stack leak`).not.toMatch(/at Object\.|at async |node_modules|\bstack\b/i);
  expect(serialized, `${label} SQL leak`).not.toMatch(
    /SELECT\s|INSERT\s|UPDATE\s|DELETE\s|FROM\s+"|postgresql:\/\/|pg_catalog|syntax error/i,
  );
}

describe('MVP Cross-Module Security Audit (Supertest)', () => {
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

  async function seedCompany(name: string, slugPrefix: string): Promise<string> {
    const [company] = await ownerDb
      .insert(companies)
      .values({
        name,
        slug: `${slugPrefix}-${randomUUID().slice(0, 8)}`,
        status: 'ACTIVE',
      })
      .returning({ id: companies.id });
    return company!.id;
  }

  async function getSystemRoleId(roleSlug: SystemRoleSlug): Promise<string> {
    const [role] = await ownerDb
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.slug, roleSlug), isNull(roles.companyId), eq(roles.isSystem, true)))
      .limit(1);

    if (!role) {
      throw new Error(`System role not found: ${roleSlug}`);
    }
    return role.id;
  }

  async function seedActor(
    companyId: string,
    roleSlug: SystemRoleSlug,
    emailPrefix: string,
    name: string,
  ): Promise<SeededActor> {
    const email = `${emailPrefix}-${randomUUID().slice(0, 8)}@audit.local`;
    const password = 'Password123!';
    const passwordHash = await argon2.hash(password);

    const [user] = await ownerDb
      .insert(users)
      .values({
        email,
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

    const roleId = await getSystemRoleId(roleSlug);
    await ownerDb.insert(membershipRoles).values({
      companyId,
      membershipId: membership!.id,
      roleId,
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);

    const token = loginRes.body.data.accessToken as string;
    return {
      userId: user!.id,
      membershipId: membership!.id,
      email,
      token,
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Company-Id': companyId,
      },
    };
  }

  async function seedCompanyOperationalFixture(
    headers: SeededActor['headers'],
    tag: string,
  ): Promise<CrossModuleFixture> {
    const whRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(headers)
      .send({ name: `Warehouse ${tag}`, code: `WH-${tag}` })
      .expect(201);
    const warehouseId = whRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(headers)
      .send({
        name: `Item ${tag}`,
        hasVariants: false,
        sku: `SKU-${tag}`,
        sellingPrice: '50.00',
        costPrice: '25.00',
      })
      .expect(201);
    const productId = prodRes.body.data.id as string;
    const variantId = prodRes.body.data.variants[0].id as string;

    await request(app.getHttpServer())
      .post('/api/v1/businessflow/inventory/adjustments')
      .set(headers)
      .send({
        warehouseId,
        productVariantId: variantId,
        quantityChange: 20,
        reason: `Opening stock ${tag}`,
      })
      .expect(201);

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(headers)
      .send({ name: `Customer ${tag}`, shippingAddress: `10 ${tag} Way` })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    const soRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(headers)
      .send({
        customerId,
        warehouseId,
        orderDate: '2026-12-25',
        items: [{ productVariantId: variantId, quantity: 5, unitPrice: '50.00' }],
      })
      .expect(201);
    const salesOrderId = soRes.body.data.id as string;
    const salesOrderItemId = soRes.body.data.items[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/sales-orders/${salesOrderId}/confirm`)
      .set(headers)
      .expect(200);

    const driverRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/drivers')
      .set(headers)
      .send({ name: `Driver ${tag}`, licenseNumber: `DL-${tag}` })
      .expect(201);
    const driverId = driverRes.body.data.id as string;

    const vehicleRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/vehicles')
      .set(headers)
      .send({ registrationNumber: `VEH-${tag}`, vehicleType: 'VAN' })
      .expect(201);
    const vehicleId = vehicleRes.body.data.id as string;

    const deliveryRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(headers)
      .send({
        salesOrderId,
        deliveryDate: '2026-12-25',
        items: [{ salesOrderItemId, quantity: 2 }],
      })
      .expect(201);
    const deliveryId = deliveryRes.body.data.id as string;

    const presignRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/attachments/presign`)
      .set(headers)
      .send({
        fileName: `pod-${tag}.png`,
        mimeType: 'image/png',
        fileSize: 1024,
        attachmentType: 'PHOTO',
      })
      .expect(201);
    const presignedFileId = presignRes.body.data.fileId as string;

    return {
      warehouseId,
      productId,
      variantId,
      customerId,
      salesOrderId,
      salesOrderItemId,
      driverId,
      vehicleId,
      deliveryId,
      presignedFileId,
    };
  }

  it('ignores companyId/company_id query spoofing across core endpoints and rejects mismatched route/header tenant IDs', async () => {
    const companyAId = await seedCompany('Audit Co A', 'audit-spoof-a');
    const companyBId = await seedCompany('Audit Co B', 'audit-spoof-b');
    const ownerA = await seedActor(companyAId, 'owner', 'owner-a-spoof', 'Owner A');
    const ownerB = await seedActor(companyBId, 'owner', 'owner-b-spoof', 'Owner B');

    const a = await seedCompanyOperationalFixture(ownerA.headers, 'SPOOFA');
    const b = await seedCompanyOperationalFixture(ownerB.headers, 'SPOOFB');

    const sweepEndpoints: Array<{
      path: string;
      expectedId: string;
      forbiddenId: string;
    }> = [
      {
        path: '/api/v1/businessflow/products',
        expectedId: a.productId,
        forbiddenId: b.productId,
      },
      {
        path: '/api/v1/businessflow/sales-orders',
        expectedId: a.salesOrderId,
        forbiddenId: b.salesOrderId,
      },
      {
        path: '/api/v1/businessflow/inventory',
        expectedId: a.variantId,
        forbiddenId: b.variantId,
      },
      {
        path: '/api/v1/routepulse/deliveries',
        expectedId: a.deliveryId,
        forbiddenId: b.deliveryId,
      },
      {
        path: '/api/v1/routepulse/drivers',
        expectedId: a.driverId,
        forbiddenId: b.driverId,
      },
    ];

    for (const target of sweepEndpoints) {
      for (const paramName of ['companyId', 'company_id'] as const) {
        const res = await request(app.getHttpServer())
          .get(`${target.path}?${paramName}=${companyBId}`)
          .set(ownerA.headers)
          .expect(200);

        const serialized = JSON.stringify(res.body.data);
        expect(serialized, `${target.path}?${paramName} leaked Company B`).not.toContain(
          target.forbiddenId,
        );
        expect(serialized, `${target.path}?${paramName} missing Company A`).toContain(
          target.expectedId,
        );
      }
    }

    // Mismatched route :companyId vs X-Company-Id header -> 403 TENANT_ACCESS_DENIED
    const roleId = await getSystemRoleId('driver');
    const mismatchRequests: Array<Promise<request.Response>> = [
      request(app.getHttpServer())
        .get(`/api/v1/companies/${companyBId}`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .patch(`/api/v1/companies/${companyBId}`)
        .set(ownerA.headers)
        .send({ name: 'Cross Rename' }),
      request(app.getHttpServer())
        .get(`/api/v1/companies/${companyBId}/memberships`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .get(`/api/v1/companies/${companyBId}/roles`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .put(`/api/v1/companies/${companyBId}/roles/${roleId}/permissions`)
        .set(ownerA.headers)
        .send({ permissionKeys: ['roles.permission.manage'] }),
    ];

    for (const reqPromise of mismatchRequests) {
      const res = await reqPromise;
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('TENANT_ACCESS_DENIED');
    }
  });

  it('blocks non-owner permission escalation, cross-company role assignment, and last-owner demotion/removal', async () => {
    const companyAId = await seedCompany('Privilege Co A', 'priv-a');
    const companyBId = await seedCompany('Privilege Co B', 'priv-b');

    const ownerA = await seedActor(companyAId, 'owner', 'owner-a-priv', 'Owner A');
    const adminA = await seedActor(companyAId, 'admin', 'admin-a-priv', 'Admin A');
    const managerA = await seedActor(companyAId, 'manager', 'mgr-a-priv', 'Manager A');
    const ownerB = await seedActor(companyBId, 'owner', 'owner-b-priv', 'Owner B');

    // Create a custom role in Company A
    const customRoleRes = await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyAId}/roles`)
      .set(ownerA.headers)
      .send({
        name: 'Limited Viewer',
        permissionKeys: ['routepulse.delivery.view'],
      })
      .expect(201);
    const customRoleId = customRoleRes.body.data.id as string;

    const adminRoleId = await getSystemRoleId('admin');
    const managerRoleId = await getSystemRoleId('manager');

    // Non-owners (Admin lacking roles.permission.manage, and Manager) cannot assign permissions
    for (const caller of [adminA, managerA]) {
      const escalateCustom = await request(app.getHttpServer())
        .put(`/api/v1/companies/${companyAId}/roles/${customRoleId}/permissions`)
        .set(caller.headers)
        .send({ permissionKeys: ['roles.permission.manage', 'settings.company.update'] })
        .expect(403);
      expect(escalateCustom.body.error.code).toBe('PERMISSION_DENIED');

      const escalateSystem = await request(app.getHttpServer())
        .put(`/api/v1/companies/${companyAId}/roles/${adminRoleId}/permissions`)
        .set(caller.headers)
        .send({ permissionKeys: ['roles.permission.manage'] })
        .expect(403);
      expect(escalateSystem.body.error.code).toBe('PERMISSION_DENIED');
    }

    // Confirm custom role permissions stayed unchanged
    const roleCheck = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyAId}/roles/${customRoleId}`)
      .set(ownerA.headers)
      .expect(200);
    expect(roleCheck.body.data.permissions).toEqual(['routepulse.delivery.view']);

    // Last active Owner cannot be demoted, suspended, or revoked
    const demoteLastRes = await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyAId}/memberships/${ownerA.membershipId}`)
      .set(ownerA.headers)
      .send({ roleId: managerRoleId })
      .expect(409);
    expect(demoteLastRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const suspendLastRes = await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyAId}/memberships/${ownerA.membershipId}`)
      .set(ownerA.headers)
      .send({ status: 'SUSPENDED' })
      .expect(409);
    expect(suspendLastRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const revokeLastRes = await request(app.getHttpServer())
      .delete(`/api/v1/companies/${companyAId}/memberships/${ownerA.membershipId}`)
      .set(ownerA.headers)
      .expect(409);
    expect(revokeLastRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Company B cannot list or assign Company A's custom role to a Company B membership
    const rolesBRes = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyBId}/roles`)
      .set(ownerB.headers)
      .expect(200);
    expect((rolesBRes.body.data as Array<{ id: string }>).map((r) => r.id)).not.toContain(
      customRoleId,
    );

    const crossAssignRes = await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyBId}/memberships/${ownerB.membershipId}`)
      .set(ownerB.headers)
      .send({ roleId: customRoleId });
    expect([403, 404, 422]).toContain(crossAssignRes.status);

    // Confirm Company B owner membership retained the owner role untouched
    const memberBCheck = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyBId}/memberships/${ownerB.membershipId}`)
      .set(ownerB.headers)
      .expect(200);
    expect((memberBCheck.body.data.roles as Array<{ slug: string }>).map((r) => r.slug)).toEqual([
      'owner',
    ]);
  });

  it('rejects cross-company sales order and presigned file links across BusinessFlow and RoutePulse without creating records', async () => {
    const companyAId = await seedCompany('Link Isolation A', 'link-a');
    const companyBId = await seedCompany('Link Isolation B', 'link-b');
    const ownerA = await seedActor(companyAId, 'owner', 'owner-a-link', 'Owner A');
    const ownerB = await seedActor(companyBId, 'owner', 'owner-b-link', 'Owner B');

    const a = await seedCompanyOperationalFixture(ownerA.headers, 'LINKA');
    const b = await seedCompanyOperationalFixture(ownerB.headers, 'LINKB');

    // Company B tries to create a delivery linked to Company A's salesOrderId
    const crossOrderRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ownerB.headers)
      .send({
        salesOrderId: a.salesOrderId,
        deliveryDate: '2026-12-25',
        items: [{ salesOrderItemId: a.salesOrderItemId, quantity: 1 }],
      });
    expect([404, 422]).toContain(crossOrderRes.status);

    // Company B tries to mix Company B's salesOrderId with Company A's salesOrderItemId
    const crossItemRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ownerB.headers)
      .send({
        salesOrderId: b.salesOrderId,
        deliveryDate: '2026-12-25',
        items: [{ salesOrderItemId: a.salesOrderItemId, quantity: 1 }],
      });
    expect([404, 422]).toContain(crossItemRes.status);

    // Company B tries to attach Company A's presignedFileId to Company B's delivery
    const crossFileToBRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/proof-of-delivery`)
      .set(ownerB.headers)
      .send({ fileId: a.presignedFileId, attachmentType: 'PHOTO' });
    expect([404, 422]).toContain(crossFileToBRes.status);

    // Company B tries to attach Company B's presignedFileId to Company A's delivery
    const crossFileToARes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${a.deliveryId}/proof-of-delivery`)
      .set(ownerB.headers)
      .send({ fileId: b.presignedFileId, attachmentType: 'PHOTO' });
    expect([404, 422]).toContain(crossFileToARes.status);

    // Verify zero extra deliveries or attachments were created in either company
    const deliveriesARes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/deliveries')
      .set(ownerA.headers)
      .expect(200);
    expect(deliveriesARes.body.data).toHaveLength(1);
    expect(deliveriesARes.body.data[0].id).toBe(a.deliveryId);

    const deliveriesBRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/deliveries')
      .set(ownerB.headers)
      .expect(200);
    expect(deliveriesBRes.body.data).toHaveLength(1);
    expect(deliveriesBRes.body.data[0].id).toBe(b.deliveryId);

    const detailARes = await request(app.getHttpServer())
      .get(`/api/v1/routepulse/deliveries/${a.deliveryId}`)
      .set(ownerA.headers)
      .expect(200);
    expect(detailARes.body.data.attachments).toHaveLength(0);

    const detailBRes = await request(app.getHttpServer())
      .get(`/api/v1/routepulse/deliveries/${b.deliveryId}`)
      .set(ownerB.headers)
      .expect(200);
    expect(detailBRes.body.data.attachments).toHaveLength(0);
  });

  it('returns the standard redacted error envelope for invalid UUIDs, invalid bounds, and missing IDs', async () => {
    const companyId = await seedCompany('Envelope Co', 'env-co');
    const owner = await seedActor(companyId, 'owner', 'owner-env', 'Owner Env');

    const validationCases: Array<{ label: string; path: string; headerOverride?: string }> = [
      { label: 'invalid product UUID', path: '/api/v1/businessflow/products/not-a-uuid' },
      { label: 'invalid sales order UUID', path: '/api/v1/businessflow/sales-orders/not-a-uuid' },
      { label: 'invalid delivery UUID', path: '/api/v1/routepulse/deliveries/not-a-uuid' },
      { label: 'invalid company UUID', path: '/api/v1/companies/not-a-uuid/roles' },
      {
        label: 'invalid X-Company-Id header',
        path: '/api/v1/businessflow/products',
        headerOverride: 'not-a-uuid',
      },
      { label: 'products limit=500', path: '/api/v1/businessflow/products?limit=500' },
      { label: 'inventory limit=500', path: '/api/v1/businessflow/inventory?limit=500' },
      { label: 'deliveries limit=500', path: '/api/v1/routepulse/deliveries?limit=500' },
      {
        label: 'BF dashboard lowStockThreshold=-1',
        path: '/api/v1/businessflow/dashboard?lowStockThreshold=-1',
      },
      {
        label: 'RP dashboard recentLimit=99',
        path: '/api/v1/routepulse/dashboard?recentLimit=99',
      },
    ];

    for (const testCase of validationCases) {
      const headers = testCase.headerOverride
        ? { Authorization: `Bearer ${owner.token}`, 'X-Company-Id': testCase.headerOverride }
        : owner.headers;
      const res = await request(app.getHttpServer()).get(testCase.path).set(headers);
      assertSafeErrorEnvelope(res, 422, testCase.label);
      expect(res.body.error.code, testCase.label).toBe('VALIDATION_ERROR');
    }

    const notFoundCases: Array<{ label: string; path: string }> = [
      { label: 'missing product', path: `/api/v1/businessflow/products/${randomUUID()}` },
      { label: 'missing sales order', path: `/api/v1/businessflow/sales-orders/${randomUUID()}` },
      { label: 'missing delivery', path: `/api/v1/routepulse/deliveries/${randomUUID()}` },
      { label: 'missing driver', path: `/api/v1/routepulse/drivers/${randomUUID()}` },
    ];

    for (const testCase of notFoundCases) {
      const res = await request(app.getHttpServer()).get(testCase.path).set(owner.headers);
      assertSafeErrorEnvelope(res, 404, testCase.label);
      expect(res.body.error.code, testCase.label).toBe('RESOURCE_NOT_FOUND');
    }
  });
});
