import { randomUUID } from 'node:crypto';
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
  deliveryAssignments,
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
  headers: {
    Authorization: string;
    'X-Company-Id': string;
  };
}

interface CompanyFixture {
  companyId: string;
  warehouseId: string;
  variantId: string;
  customerId: string;
  salesOrderId: string;
  salesOrderItemId: string;
  driverId: string;
  vehicleId: string;
  deliveryId: string;
  presignedFileId: string;
}

describe('RoutePulse Cross-Company Isolation, Driver RBAC & Concurrency Races (Supertest)', () => {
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

  async function seedActor(
    companyId: string,
    roleSlug: string,
    emailPrefix: string,
    name: string,
  ): Promise<SeededActor> {
    const email = `${emailPrefix}-${randomUUID().slice(0, 8)}@rp-sec.local`;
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

    const token = loginRes.body.data.accessToken as string;
    return {
      userId: user!.id,
      email,
      token,
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Company-Id': companyId,
      },
    };
  }

  async function seedCompanySalesBase(
    headers: SeededActor['headers'],
    tag: string,
    openingStock = 50,
    orderQty = 10,
  ) {
    const whRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(headers)
      .send({ name: `WH ${tag}`, code: `WH-${tag}` })
      .expect(201);
    const warehouseId = whRes.body.data.id as string;

    const prodRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/products')
      .set(headers)
      .send({
        name: `Scanner ${tag}`,
        hasVariants: false,
        sku: `SKU-${tag}`,
        sellingPrice: '100.00',
        costPrice: '60.00',
      })
      .expect(201);
    const variantId = prodRes.body.data.variants[0].id as string;

    await request(app.getHttpServer())
      .post('/api/v1/businessflow/inventory/adjustments')
      .set(headers)
      .send({
        warehouseId,
        productVariantId: variantId,
        quantityChange: openingStock,
        reason: 'Opening stock for security test',
      })
      .expect(201);

    const custRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/customers')
      .set(headers)
      .send({ name: `Customer ${tag}`, shippingAddress: `100 ${tag} Ave` })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    const soRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(headers)
      .send({
        customerId,
        warehouseId,
        orderDate: '2026-12-22',
        items: [{ productVariantId: variantId, quantity: orderQty, unitPrice: '100.00' }],
      })
      .expect(201);
    const salesOrderId = soRes.body.data.id as string;
    const salesOrderItemId = soRes.body.data.items[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/businessflow/sales-orders/${salesOrderId}/confirm`)
      .set(headers)
      .expect(200);

    return { warehouseId, variantId, customerId, salesOrderId, salesOrderItemId };
  }

  async function seedCompanyFixture(
    companyId: string,
    headers: SeededActor['headers'],
    tag: string,
  ): Promise<CompanyFixture> {
    const base = await seedCompanySalesBase(headers, tag);

    const driverRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/drivers')
      .set(headers)
      .send({ name: `Driver ${tag}`, licenseNumber: `DL-${tag}` })
      .expect(201);
    const driverId = driverRes.body.data.id as string;

    const vehicleRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/vehicles')
      .set(headers)
      .send({ registrationNumber: `REG-${tag}`, vehicleType: 'VAN' })
      .expect(201);
    const vehicleId = vehicleRes.body.data.id as string;

    const deliveryRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(headers)
      .send({
        salesOrderId: base.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: base.salesOrderItemId, quantity: 2 }],
      })
      .expect(201);
    const deliveryId = deliveryRes.body.data.id as string;

    const presignRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${deliveryId}/attachments/presign`)
      .set(headers)
      .send({
        fileName: `proof-${tag}.png`,
        mimeType: 'image/png',
        fileSize: 1024,
        attachmentType: 'PHOTO',
      })
      .expect(201);
    const presignedFileId = presignRes.body.data.fileId as string;

    return {
      companyId,
      ...base,
      driverId,
      vehicleId,
      deliveryId,
      presignedFileId,
    };
  }

  it('blocks Company A from reading, mutating, or cross-referencing Company B drivers, vehicles, deliveries, and files', async () => {
    const companyAId = await seedCompany('Company A', 'comp-a');
    const companyBId = await seedCompany('Company B', 'comp-b');
    const ownerA = await seedActor(companyAId, 'owner', 'owner-a', 'Owner A');
    const ownerB = await seedActor(companyBId, 'owner', 'owner-b', 'Owner B');

    const a = await seedCompanyFixture(companyAId, ownerA.headers, 'CMPA');
    const b = await seedCompanyFixture(companyBId, ownerB.headers, 'CMPB');

    // X-Company-Id spoofing -> 403 TENANT_ACCESS_DENIED
    const spoofRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/deliveries')
      .set({ Authorization: `Bearer ${ownerA.token}`, 'X-Company-Id': companyBId })
      .expect(403);
    expect(spoofRes.body.error.code).toBe('TENANT_ACCESS_DENIED');

    // Drivers & Vehicles CRUD isolation -> 404
    const notFoundChecks: Array<Promise<request.Response>> = [
      request(app.getHttpServer())
        .get(`/api/v1/routepulse/drivers/${b.driverId}`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .patch(`/api/v1/routepulse/drivers/${b.driverId}`)
        .set(ownerA.headers)
        .send({ name: 'Hijacked Driver' }),
      request(app.getHttpServer())
        .delete(`/api/v1/routepulse/drivers/${b.driverId}`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .get(`/api/v1/routepulse/vehicles/${b.vehicleId}`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .patch(`/api/v1/routepulse/vehicles/${b.vehicleId}`)
        .set(ownerA.headers)
        .send({ vehicleType: 'HIJACKED' }),
      request(app.getHttpServer())
        .delete(`/api/v1/routepulse/vehicles/${b.vehicleId}`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .get(`/api/v1/routepulse/deliveries/${b.deliveryId}`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .patch(`/api/v1/routepulse/deliveries/${b.deliveryId}`)
        .set(ownerA.headers)
        .send({ notes: 'Hijacked delivery' }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/assign`)
        .set(ownerA.headers)
        .send({ driverId: a.driverId, vehicleId: a.vehicleId }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/start`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/complete`)
        .set(ownerA.headers)
        .send({ deliveredAt: '2026-12-22T15:00:00.000Z', receivedBy: 'Attacker' }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/fail`)
        .set(ownerA.headers)
        .send({ failureReason: 'Cross-tenant hijack attempt' }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/return`)
        .set(ownerA.headers)
        .send({ warehouseId: a.warehouseId }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/cancel`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/attachments/presign`)
        .set(ownerA.headers)
        .send({
          fileName: 'steal.png',
          mimeType: 'image/png',
          fileSize: 512,
          attachmentType: 'PHOTO',
        }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${b.deliveryId}/proof-of-delivery`)
        .set(ownerA.headers)
        .send({ fileId: a.presignedFileId, attachmentType: 'PHOTO' }),
    ];

    for (const reqPromise of notFoundChecks) {
      const res = await reqPromise;
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('RESOURCE_NOT_FOUND');
    }

    // Cross-tenant FK attempts from Company A -> Company B resources
    const crossSoRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ownerA.headers)
      .send({
        salesOrderId: b.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: b.salesOrderItemId, quantity: 1 }],
      })
      .expect(404);
    expect(crossSoRes.body.error.code).toBe('RESOURCE_NOT_FOUND');

    const crossSoItemRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ownerA.headers)
      .send({
        salesOrderId: a.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: b.salesOrderItemId, quantity: 1 }],
      })
      .expect(422);
    expect(crossSoItemRes.body.error.code).toBe('VALIDATION_ERROR');

    const crossDriverRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${a.deliveryId}/assign`)
      .set(ownerA.headers)
      .send({ driverId: b.driverId, vehicleId: a.vehicleId })
      .expect(404);
    expect(crossDriverRes.body.error.code).toBe('RESOURCE_NOT_FOUND');

    const crossVehicleRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${a.deliveryId}/assign`)
      .set(ownerA.headers)
      .send({ driverId: a.driverId, vehicleId: b.vehicleId })
      .expect(404);
    expect(crossVehicleRes.body.error.code).toBe('RESOURCE_NOT_FOUND');

    const crossFileAttachRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${a.deliveryId}/proof-of-delivery`)
      .set(ownerA.headers)
      .send({ fileId: b.presignedFileId, attachmentType: 'PHOTO' })
      .expect(404);
    expect(crossFileAttachRes.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('restricts Driver role to their own assigned delivery and blocks manager endpoints', async () => {
    const companyAId = await seedCompany('Fleet Co', 'fleet-a');
    const ownerA = await seedActor(companyAId, 'owner', 'owner-a', 'Owner A');
    const driverUser1 = await seedActor(companyAId, 'driver', 'driver-1', 'Driver One');
    const driverUser2 = await seedActor(companyAId, 'driver', 'driver-2', 'Driver Two');

    const base = await seedCompanySalesBase(ownerA.headers, 'RBAC', 30, 10);

    const drv1Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/drivers')
      .set(ownerA.headers)
      .send({
        name: 'Driver One',
        userId: driverUser1.userId,
        licenseNumber: 'LIC-D1',
      })
      .expect(201);
    const drv1Id = drv1Res.body.data.id as string;

    const drv2Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/drivers')
      .set(ownerA.headers)
      .send({
        name: 'Driver Two',
        userId: driverUser2.userId,
        licenseNumber: 'LIC-D2',
      })
      .expect(201);
    const drv2Id = drv2Res.body.data.id as string;

    const veh1Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/vehicles')
      .set(ownerA.headers)
      .send({ registrationNumber: 'VAN-01', vehicleType: 'VAN' })
      .expect(201);
    const veh1Id = veh1Res.body.data.id as string;

    const veh2Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/vehicles')
      .set(ownerA.headers)
      .send({ registrationNumber: 'VAN-02', vehicleType: 'VAN' })
      .expect(201);
    const veh2Id = veh2Res.body.data.id as string;

    const d1Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ownerA.headers)
      .send({
        salesOrderId: base.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: base.salesOrderItemId, quantity: 3 }],
      })
      .expect(201);
    const d1Id = d1Res.body.data.id as string;

    const d2Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ownerA.headers)
      .send({
        salesOrderId: base.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: base.salesOrderItemId, quantity: 3 }],
      })
      .expect(201);
    const d2Id = d2Res.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d1Id}/assign`)
      .set(ownerA.headers)
      .send({ driverId: drv1Id, vehicleId: veh1Id })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d2Id}/assign`)
      .set(ownerA.headers)
      .send({ driverId: drv2Id, vehicleId: veh2Id })
      .expect(200);

    // Driver 1 list shows only their assigned delivery
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/deliveries')
      .set(driverUser1.headers)
      .expect(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(d1Id);

    // Driver 1 cannot view or mutate Driver 2's delivery -> 403
    const otherDriverChecks = [
      request(app.getHttpServer())
        .get(`/api/v1/routepulse/deliveries/${d2Id}`)
        .set(driverUser1.headers),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d2Id}/start`)
        .set(driverUser1.headers),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d2Id}/complete`)
        .set(driverUser1.headers)
        .send({ deliveredAt: '2026-12-22T15:00:00.000Z', receivedBy: 'Wrong Driver' }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d2Id}/fail`)
        .set(driverUser1.headers)
        .send({ failureReason: 'Unauthorized fail attempt' }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d2Id}/attachments/presign`)
        .set(driverUser1.headers)
        .send({
          fileName: 'unauth.png',
          mimeType: 'image/png',
          fileSize: 512,
          attachmentType: 'PHOTO',
        }),
    ];
    for (const reqPromise of otherDriverChecks) {
      const res = await reqPromise;
      expect([403, 404]).toContain(res.status);
    }

    // Driver 1 cannot invoke manager endpoints -> 403 PERMISSION_DENIED
    const managerDeniedChecks = [
      request(app.getHttpServer())
        .post('/api/v1/routepulse/deliveries')
        .set(driverUser1.headers)
        .send({
          salesOrderId: base.salesOrderId,
          deliveryDate: '2026-12-22',
          items: [{ salesOrderItemId: base.salesOrderItemId, quantity: 1 }],
        }),
      request(app.getHttpServer())
        .patch(`/api/v1/routepulse/deliveries/${d1Id}`)
        .set(driverUser1.headers)
        .send({ notes: 'Driver edit attempt' }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d1Id}/assign`)
        .set(driverUser1.headers)
        .send({ driverId: drv1Id, vehicleId: veh1Id }),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d1Id}/cancel`)
        .set(driverUser1.headers),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d1Id}/return`)
        .set(driverUser1.headers)
        .send({ warehouseId: base.warehouseId }),
      request(app.getHttpServer())
        .post('/api/v1/routepulse/drivers')
        .set(driverUser1.headers)
        .send({ name: 'Rogue Driver' }),
      request(app.getHttpServer())
        .get('/api/v1/routepulse/drivers')
        .set(driverUser1.headers),
      request(app.getHttpServer())
        .post('/api/v1/routepulse/vehicles')
        .set(driverUser1.headers)
        .send({ registrationNumber: 'ROGUE-1', vehicleType: 'VAN' }),
      request(app.getHttpServer())
        .get('/api/v1/routepulse/vehicles')
        .set(driverUser1.headers),
    ];
    for (const reqPromise of managerDeniedChecks) {
      const res = await reqPromise;
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PERMISSION_DENIED');
    }

    // Driver 1 CAN view, start, presign, and complete their own assigned delivery
    await request(app.getHttpServer())
      .get(`/api/v1/routepulse/deliveries/${d1Id}`)
      .set(driverUser1.headers)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d1Id}/start`)
      .set(driverUser1.headers)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d1Id}/attachments/presign`)
      .set(driverUser1.headers)
      .send({
        fileName: 'driver-proof.png',
        mimeType: 'image/png',
        fileSize: 1024,
        attachmentType: 'PHOTO',
      })
      .expect(201);

    const completeRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d1Id}/complete`)
      .set(driverUser1.headers)
      .send({
        deliveredAt: '2026-12-22T16:00:00.000Z',
        receivedBy: 'Customer Receiver',
      })
      .expect(200);
    expect(completeRes.body.data.status).toBe('DELIVERED');
  });

  it('allows warehouse_staff and accountant roles to view company deliveries while blocking all mutations', async () => {
    const companyAId = await seedCompany('Viewer Roles Co', 'viewer-roles');
    const ownerA = await seedActor(companyAId, 'owner', 'owner-view', 'Owner View');
    const warehouseStaff = await seedActor(
      companyAId,
      'warehouse_staff',
      'warehouse-staff',
      'Warehouse Staff',
    );
    const accountant = await seedActor(companyAId, 'accountant', 'accountant', 'Accountant');

    const fixture = await seedCompanyFixture(companyAId, ownerA.headers, 'VIEW');

    // Create a second assigned delivery to ensure viewers see ALL company deliveries, not just unassigned ones
    const d2Res = await request(app.getHttpServer())
      .post('/api/v1/routepulse/deliveries')
      .set(ownerA.headers)
      .send({
        salesOrderId: fixture.salesOrderId,
        deliveryDate: '2026-12-22',
        items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 2 }],
      })
      .expect(201);
    const d2Id = d2Res.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/deliveries/${d2Id}/assign`)
      .set(ownerA.headers)
      .send({ driverId: fixture.driverId, vehicleId: fixture.vehicleId })
      .expect(200);

    for (const viewer of [warehouseStaff, accountant]) {
      const listRes = await request(app.getHttpServer())
        .get('/api/v1/routepulse/deliveries')
        .set(viewer.headers)
        .expect(200);

      const ids = (listRes.body.data as Array<{ id: string }>).map((d) => d.id);
      expect(ids).toEqual(expect.arrayContaining([fixture.deliveryId, d2Id]));

      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/routepulse/deliveries/${d2Id}`)
        .set(viewer.headers)
        .expect(200);
      expect(detailRes.body.data.id).toBe(d2Id);

      const deniedMutations = [
        request(app.getHttpServer())
          .post('/api/v1/routepulse/deliveries')
          .set(viewer.headers)
          .send({
            salesOrderId: fixture.salesOrderId,
            deliveryDate: '2026-12-22',
            items: [{ salesOrderItemId: fixture.salesOrderItemId, quantity: 1 }],
          }),
        request(app.getHttpServer())
          .patch(`/api/v1/routepulse/deliveries/${fixture.deliveryId}`)
          .set(viewer.headers)
          .send({ notes: 'Viewer edit attempt' }),
        request(app.getHttpServer())
          .post(`/api/v1/routepulse/deliveries/${fixture.deliveryId}/assign`)
          .set(viewer.headers)
          .send({ driverId: fixture.driverId, vehicleId: fixture.vehicleId }),
        request(app.getHttpServer())
          .post(`/api/v1/routepulse/deliveries/${d2Id}/start`)
          .set(viewer.headers),
        request(app.getHttpServer())
          .post(`/api/v1/routepulse/deliveries/${d2Id}/complete`)
          .set(viewer.headers)
          .send({ deliveredAt: '2026-12-22T16:00:00.000Z', receivedBy: 'Viewer Attempt' }),
        request(app.getHttpServer())
          .post(`/api/v1/routepulse/deliveries/${d2Id}/fail`)
          .set(viewer.headers)
          .send({ failureReason: 'Viewer fail attempt' }),
        request(app.getHttpServer())
          .post(`/api/v1/routepulse/deliveries/${d2Id}/return`)
          .set(viewer.headers)
          .send({ warehouseId: fixture.warehouseId }),
        request(app.getHttpServer())
          .post(`/api/v1/routepulse/deliveries/${fixture.deliveryId}/cancel`)
          .set(viewer.headers),
        request(app.getHttpServer())
          .post(`/api/v1/routepulse/deliveries/${d2Id}/attachments/presign`)
          .set(viewer.headers)
          .send({
            fileName: 'viewer-denied.png',
            mimeType: 'image/png',
            fileSize: 512,
            attachmentType: 'PHOTO',
          }),
        request(app.getHttpServer())
          .post(`/api/v1/routepulse/deliveries/${d2Id}/proof-of-delivery`)
          .set(viewer.headers)
          .send({ fileId: fixture.presignedFileId, attachmentType: 'PHOTO' }),
      ];

      for (const reqPromise of deniedMutations) {
        const res = await reqPromise;
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('PERMISSION_DENIED');
      }
    }
  });

  it('prevents concurrent IN_TRANSIT assignment conflicts for shared driver or shared vehicle', async () => {
    const companyAId = await seedCompany('Race Fleet Co', 'race-fleet');
    const ownerA = await seedActor(companyAId, 'owner', 'owner-race', 'Race Owner');
    const base = await seedCompanySalesBase(ownerA.headers, 'RACE', 50, 20);

    const createDriver = async (tag: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/routepulse/drivers')
        .set(ownerA.headers)
        .send({ name: `Driver ${tag}`, licenseNumber: `LIC-${tag}` })
        .expect(201);
      return res.body.data.id as string;
    };

    const createVehicle = async (tag: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/routepulse/vehicles')
        .set(ownerA.headers)
        .send({ registrationNumber: `VEH-${tag}`, vehicleType: 'TRUCK' })
        .expect(201);
      return res.body.data.id as string;
    };

    const createAssignedDelivery = async (driverId: string, vehicleId: string) => {
      const dRes = await request(app.getHttpServer())
        .post('/api/v1/routepulse/deliveries')
        .set(ownerA.headers)
        .send({
          salesOrderId: base.salesOrderId,
          deliveryDate: '2026-12-22',
          items: [{ salesOrderItemId: base.salesOrderItemId, quantity: 2 }],
        })
        .expect(201);
      const id = dRes.body.data.id as string;
      await request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${id}/assign`)
        .set(ownerA.headers)
        .send({ driverId, vehicleId })
        .expect(200);
      return id;
    };

    // Case 1: Shared driver, distinct vehicles
    const sharedDriverId = await createDriver('SHARED');
    const vehA = await createVehicle('A');
    const vehB = await createVehicle('B');

    const d1 = await createAssignedDelivery(sharedDriverId, vehA);
    const d2 = await createAssignedDelivery(sharedDriverId, vehB);

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d1}/start`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d2}/start`)
        .set(ownerA.headers),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const driverLoser = r1.status === 409 ? r1 : r2;
    expect(driverLoser.body.error.code).toBe('CONFLICTING_ASSIGNMENT');

    const activeDriverAssignments = await ownerDb
      .select({ id: deliveryAssignments.id })
      .from(deliveryAssignments)
      .where(
        and(
          eq(deliveryAssignments.companyId, companyAId),
          eq(deliveryAssignments.driverId, sharedDriverId),
          eq(deliveryAssignments.status, 'IN_TRANSIT'),
        ),
      );
    expect(activeDriverAssignments).toHaveLength(1);

    // Case 2: Shared vehicle, distinct drivers
    const drvX = await createDriver('X');
    const drvY = await createDriver('Y');
    const sharedVehicleId = await createVehicle('SHARED');

    const d3 = await createAssignedDelivery(drvX, sharedVehicleId);
    const d4 = await createAssignedDelivery(drvY, sharedVehicleId);

    const [r3, r4] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d3}/start`)
        .set(ownerA.headers),
      request(app.getHttpServer())
        .post(`/api/v1/routepulse/deliveries/${d4}/start`)
        .set(ownerA.headers),
    ]);

    expect([r3.status, r4.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const vehicleLoser = r3.status === 409 ? r3 : r4;
    expect(vehicleLoser.body.error.code).toBe('CONFLICTING_ASSIGNMENT');

    const activeVehicleAssignments = await ownerDb
      .select({ id: deliveryAssignments.id })
      .from(deliveryAssignments)
      .where(
        and(
          eq(deliveryAssignments.companyId, companyAId),
          eq(deliveryAssignments.vehicleId, sharedVehicleId),
          eq(deliveryAssignments.status, 'IN_TRANSIT'),
        ),
      );
    expect(activeVehicleAssignments).toHaveLength(1);
  });
});
