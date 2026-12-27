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
  customers,
  deliveries,
  drivers,
  membershipRoles,
  roles,
  salesOrders,
  users,
  vehicles,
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

describe('RoutePulse Routes & Stops API Integration, Security & RBAC (Supertest)', () => {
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
        name: `Routes Co ${suffix}`,
        slug: `routes-co-${suffix}-${randomUUID().slice(0, 6)}`,
        status: 'ACTIVE',
      })
      .returning();

    const owner = await seedUserInCompany(
      company!.id,
      `owner-${suffix}-${randomUUID().slice(0, 6)}@example.local`,
      'owner',
    );

    const [warehouse] = await ownerDb
      .insert(warehouses)
      .values({ companyId: company!.id, name: `WH ${suffix}`, code: `WH-${suffix}` })
      .returning();
    const [customer] = await ownerDb
      .insert(customers)
      .values({ companyId: company!.id, name: `Customer ${suffix}`, shippingAddress: '1 Test Way' })
      .returning();
    const [so] = await ownerDb
      .insert(salesOrders)
      .values({
        companyId: company!.id,
        customerId: customer!.id,
        warehouseId: warehouse!.id,
        orderNumber: `SO-${suffix}`,
        orderDate: '2026-12-27',
        status: 'CONFIRMED',
        subtotal: '100.00',
        totalAmount: '100.00',
        createdBy: owner.userId,
      })
      .returning();
    const [delivery1] = await ownerDb
      .insert(deliveries)
      .values({
        companyId: company!.id,
        salesOrderId: so!.id,
        deliveryNumber: `DLV-${suffix}-1`,
        deliveryDate: '2026-12-28',
        status: 'PENDING',
        deliveryAddressSnapshot: '10 North St',
        createdBy: owner.userId,
      })
      .returning();
    const [delivery2] = await ownerDb
      .insert(deliveries)
      .values({
        companyId: company!.id,
        salesOrderId: so!.id,
        deliveryNumber: `DLV-${suffix}-2`,
        deliveryDate: '2026-12-28',
        status: 'PENDING',
        deliveryAddressSnapshot: '20 South St',
        createdBy: owner.userId,
      })
      .returning();
    const [driver] = await ownerDb
      .insert(drivers)
      .values({ companyId: company!.id, name: `Driver ${suffix}`, status: 'ACTIVE' })
      .returning();
    const [vehicle] = await ownerDb
      .insert(vehicles)
      .values({
        companyId: company!.id,
        registrationNumber: `TRK-${suffix}`,
        vehicleType: 'VAN',
        status: 'ACTIVE',
      })
      .returning();

    return {
      companyId: company!.id,
      owner,
      delivery1: delivery1!,
      delivery2: delivery2!,
      driver: driver!,
      vehicle: vehicle!,
    };
  }

  it('supports paginated list envelope, idempotent create, stop reorder/remove, and full lifecycle', async () => {
    const f = await seedTenantFixture('alpha');
    const idemKey = `route-idem-${randomUUID()}`;

    const createPayload = {
      name: 'Morning Run',
      routeDate: '2026-12-28',
      deliveryIds: [f.delivery1.id, f.delivery2.id],
    };

    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/routes')
      .set(f.owner.headers)
      .set('Idempotency-Key', idemKey)
      .send(createPayload)
      .expect(201);

    const routeId = createdRes.body.data.id as string;
    const stop1Id = createdRes.body.data.stops[0].id as string;
    const stop2Id = createdRes.body.data.stops[1].id as string;
    expect(createdRes.body.data.stops).toHaveLength(2);

    // Idempotent replay returns same route id
    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/routes')
      .set(f.owner.headers)
      .set('Idempotency-Key', idemKey)
      .send(createPayload)
      .expect(201);
    expect(replayRes.body.data.id).toBe(routeId);

    // List endpoint returns top-level paginated array envelope (not nested items)
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/routes')
      .set(f.owner.headers)
      .expect(200);
    expect(Array.isArray(listRes.body.data)).toBe(true);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.meta.total).toBe(1);

    // Reorder stops atomically
    const reorderRes = await request(app.getHttpServer())
      .put(`/api/v1/routepulse/routes/${routeId}/stops/reorder`)
      .set(f.owner.headers)
      .send({ stopIds: [stop2Id, stop1Id] })
      .expect(200);
    expect(reorderRes.body.data.stops[0].id).toBe(stop2Id);
    expect(reorderRes.body.data.stops[0].stopSequence).toBe(1);
    expect(reorderRes.body.data.stops[1].id).toBe(stop1Id);
    expect(reorderRes.body.data.stops[1].stopSequence).toBe(2);

    // Cannot plan before driver & vehicle assigned
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/routes/${routeId}/plan`)
      .set(f.owner.headers)
      .expect(422);

    // Assign driver & vehicle, plan, and start
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/routes/${routeId}/assign`)
      .set(f.owner.headers)
      .send({ driverId: f.driver.id, vehicleId: f.vehicle.id })
      .expect(200);

    const planRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/routes/${routeId}/plan`)
      .set(f.owner.headers)
      .expect(200);
    expect(planRes.body.data.status).toBe('PLANNED');

    const startRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/routes/${routeId}/start`)
      .set(f.owner.headers)
      .expect(200);
    expect(startRes.body.data.status).toBe('IN_PROGRESS');

    // Cannot complete while deliveries are still PENDING
    await request(app.getHttpServer())
      .post(`/api/v1/routepulse/routes/${routeId}/complete`)
      .set(f.owner.headers)
      .expect(422);

    // Mark both deliveries terminal and complete route
    await ownerDb
      .update(deliveries)
      .set({ status: 'DELIVERED', deliveredAt: new Date() })
      .where(eq(deliveries.companyId, f.companyId));

    const completeRes = await request(app.getHttpServer())
      .post(`/api/v1/routepulse/routes/${routeId}/complete`)
      .set(f.owner.headers)
      .expect(200);
    expect(completeRes.body.data.status).toBe('COMPLETED');
  });

  it('blocks cross-company access, sales staff access, and restricts drivers to own routes', async () => {
    const a = await seedTenantFixture('iso-a');
    const b = await seedTenantFixture('iso-b');

    const salesStaff = await seedUserInCompany(
      a.companyId,
      `sales-${randomUUID().slice(0, 6)}@example.local`,
      'sales_staff',
    );
    const driverUser = await seedUserInCompany(
      a.companyId,
      `driver-${randomUUID().slice(0, 6)}@example.local`,
      'driver',
    );

    await ownerDb
      .update(drivers)
      .set({ userId: driverUser.userId })
      .where(eq(drivers.id, a.driver.id));

    const routeRes = await request(app.getHttpServer())
      .post('/api/v1/routepulse/routes')
      .set(a.owner.headers)
      .send({
        name: 'Company A Route',
        routeDate: '2026-12-28',
        driverId: a.driver.id,
        vehicleId: a.vehicle.id,
      })
      .expect(201);
    const routeId = routeRes.body.data.id as string;

    // Cross-company denied
    await request(app.getHttpServer())
      .get(`/api/v1/routepulse/routes/${routeId}`)
      .set(b.owner.headers)
      .expect(404);

    // Sales Staff lacks routepulse.route.view
    await request(app.getHttpServer())
      .get('/api/v1/routepulse/routes')
      .set(salesStaff.headers)
      .expect(403);

    // Driver can read own assigned route, cannot create
    const driverList = await request(app.getHttpServer())
      .get('/api/v1/routepulse/routes')
      .set(driverUser.headers)
      .expect(200);
    expect(driverList.body.data).toHaveLength(1);
    expect(driverList.body.data[0].id).toBe(routeId);

    await request(app.getHttpServer())
      .post('/api/v1/routepulse/routes')
      .set(driverUser.headers)
      .send({ name: 'Unauthorized Route', routeDate: '2026-12-28' })
      .expect(403);
  });
});
