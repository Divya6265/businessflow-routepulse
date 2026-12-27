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
  drivers,
  membershipRoles,
  roles,
  users,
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

describe('RoutePulse Live GPS Tracking API Integration, Security & RBAC (Supertest)', () => {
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

  async function seedTenant(suffix: string) {
    const [company] = await ownerDb
      .insert(companies)
      .values({
        name: `Track Co ${suffix}`,
        slug: `track-co-${suffix}-${randomUUID().slice(0, 6)}`,
        status: 'ACTIVE',
      })
      .returning();

    const owner = await seedUserInCompany(
      company!.id,
      `owner-${suffix}-${randomUUID().slice(0, 6)}@example.local`,
      'owner',
    );
    const [driver1] = await ownerDb
      .insert(drivers)
      .values({ companyId: company!.id, name: `Driver 1 ${suffix}`, status: 'ACTIVE' })
      .returning();
    const [driver2] = await ownerDb
      .insert(drivers)
      .values({ companyId: company!.id, name: `Driver 2 ${suffix}`, status: 'ACTIVE' })
      .returning();

    return { companyId: company!.id, owner, driver1: driver1!, driver2: driver2! };
  }

  it('records pings, returns latest live location per driver, and serves paginated history', async () => {
    const a = await seedTenant('live');

    await request(app.getHttpServer())
      .post('/api/v1/routepulse/tracking/pings')
      .set(a.owner.headers)
      .send({
        driverId: a.driver1.id,
        latitude: 12.97,
        longitude: 77.59,
        speedKph: 20,
        recordedAt: '2026-12-27T10:00:00Z',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/routepulse/tracking/pings')
      .set(a.owner.headers)
      .send({
        driverId: a.driver1.id,
        latitude: 12.98,
        longitude: 77.6,
        speedKph: 45,
        recordedAt: '2026-12-27T10:05:00Z',
      })
      .expect(201);

    const liveRes = await request(app.getHttpServer())
      .get('/api/v1/routepulse/tracking/live')
      .set(a.owner.headers)
      .expect(200);

    expect(liveRes.body.data).toHaveLength(2);
    const d1 = (liveRes.body.data as Array<{ driverId: string; latestPing: { latitude: number } | null }>).find(
      (d) => d.driverId === a.driver1.id,
    );
    expect(d1?.latestPing?.latitude).toBe(12.98);

    const historyRes = await request(app.getHttpServer())
      .get(`/api/v1/routepulse/tracking/history?driverId=${a.driver1.id}`)
      .set(a.owner.headers)
      .expect(200);

    expect(Array.isArray(historyRes.body.data)).toBe(true);
    expect(historyRes.body.data).toHaveLength(2);
    expect(historyRes.body.meta.total).toBe(2);
  });

  it('enforces cross-company isolation, sales staff 403, and driver own-profile scoping', async () => {
    const a = await seedTenant('iso-a');
    const b = await seedTenant('iso-b');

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
      .where(eq(drivers.id, a.driver1.id));

    // Driver can submit for self
    await request(app.getHttpServer())
      .post('/api/v1/routepulse/tracking/pings')
      .set(driverUser.headers)
      .send({ latitude: 12.9716, longitude: 77.5946 })
      .expect(201);

    // Driver cannot submit for another driver
    await request(app.getHttpServer())
      .post('/api/v1/routepulse/tracking/pings')
      .set(driverUser.headers)
      .send({ driverId: a.driver2.id, latitude: 12.9, longitude: 77.5 })
      .expect(403);

    // Driver only sees own live record
    const driverLive = await request(app.getHttpServer())
      .get('/api/v1/routepulse/tracking/live')
      .set(driverUser.headers)
      .expect(200);
    expect(driverLive.body.data).toHaveLength(1);
    expect(driverLive.body.data[0].driverId).toBe(a.driver1.id);

    // Company B cannot submit ping for Company A driver
    await request(app.getHttpServer())
      .post('/api/v1/routepulse/tracking/pings')
      .set(b.owner.headers)
      .send({ driverId: a.driver1.id, latitude: 12.9, longitude: 77.5 })
      .expect(404);

    // Sales Staff lacks routepulse.tracking.view
    await request(app.getHttpServer())
      .get('/api/v1/routepulse/tracking/live')
      .set(salesStaff.headers)
      .expect(403);
  });
});
