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

describe('Core Billing & Subscriptions API Integration & RBAC (Supertest)', () => {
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

  async function seedCompany(suffix: string) {
    const [company] = await ownerDb
      .insert(companies)
      .values({
        name: `Billing Co ${suffix}`,
        slug: `billing-co-${suffix}-${randomUUID().slice(0, 6)}`,
        status: 'ACTIVE',
      })
      .returning();
    const owner = await seedUserInCompany(
      company!.id,
      `owner-${suffix}-${randomUUID().slice(0, 6)}@example.local`,
      'owner',
    );
    return { companyId: company!.id, owner };
  }

  it('lists plans, lazily creates starter trial with live usage, switches plan, cancels, and resumes', async () => {
    const f = await seedCompany('flow');

    await ownerDb.insert(warehouses).values({
      companyId: f.companyId,
      name: 'Main WH',
      code: 'WH-MAIN',
      status: 'ACTIVE',
    });
    await ownerDb.insert(drivers).values({
      companyId: f.companyId,
      name: 'Driver One',
      status: 'ACTIVE',
    });

    const plansRes = await request(app.getHttpServer())
      .get('/api/v1/billing/plans')
      .set(f.owner.headers)
      .expect(200);
    expect((plansRes.body.data as Array<{ slug: string }>).map((p) => p.slug)).toEqual(
      expect.arrayContaining(['starter', 'growth', 'enterprise']),
    );

    const subRes = await request(app.getHttpServer())
      .get('/api/v1/billing/subscription')
      .set(f.owner.headers)
      .expect(200);
    expect(subRes.body.data.status).toBe('TRIALING');
    expect(subRes.body.data.plan.slug).toBe('starter');
    expect(subRes.body.data.usage).toEqual({
      usersCount: 1,
      warehousesCount: 1,
      driversCount: 1,
    });

    const upgraded = await request(app.getHttpServer())
      .post('/api/v1/billing/subscription/change-plan')
      .set(f.owner.headers)
      .send({ planSlug: 'growth', billingCycle: 'YEARLY' })
      .expect(200);
    expect(upgraded.body.data.status).toBe('ACTIVE');
    expect(upgraded.body.data.plan.slug).toBe('growth');
    expect(upgraded.body.data.billingCycle).toBe('YEARLY');

    const cancelled = await request(app.getHttpServer())
      .post('/api/v1/billing/subscription/cancel')
      .set(f.owner.headers)
      .expect(200);
    expect(cancelled.body.data.cancelAtPeriodEnd).toBe(true);

    const resumed = await request(app.getHttpServer())
      .post('/api/v1/billing/subscription/resume')
      .set(f.owner.headers)
      .expect(200);
    expect(resumed.body.data.cancelAtPeriodEnd).toBe(false);

    // Unknown plan returns 404
    await request(app.getHttpServer())
      .post('/api/v1/billing/subscription/change-plan')
      .set(f.owner.headers)
      .send({ planSlug: 'nonexistent', billingCycle: 'MONTHLY' })
      .expect(404);
  });

  it('restricts billing.subscription.manage to Owner and blocks Sales Staff from viewing', async () => {
    const f = await seedCompany('rbac');
    const admin = await seedUserInCompany(
      f.companyId,
      `admin-${randomUUID().slice(0, 6)}@example.local`,
      'admin',
    );
    const salesStaff = await seedUserInCompany(
      f.companyId,
      `sales-${randomUUID().slice(0, 6)}@example.local`,
      'sales_staff',
    );

    // Admin can view subscription
    await request(app.getHttpServer())
      .get('/api/v1/billing/subscription')
      .set(admin.headers)
      .expect(200);

    // Admin cannot change plan, cancel, or resume
    await request(app.getHttpServer())
      .post('/api/v1/billing/subscription/change-plan')
      .set(admin.headers)
      .send({ planSlug: 'growth', billingCycle: 'MONTHLY' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/billing/subscription/cancel')
      .set(admin.headers)
      .expect(403);

    // Sales Staff cannot view billing
    await request(app.getHttpServer())
      .get('/api/v1/billing/plans')
      .set(salesStaff.headers)
      .expect(403);
  });

  it('enforces maxWarehouses quota on starter plan (limit 2) and unlocks on upgrade', async () => {
    const f = await seedCompany('quota');

    await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(f.owner.headers)
      .send({ name: 'WH 1', code: 'WH1' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(f.owner.headers)
      .send({ name: 'WH 2', code: 'WH2' })
      .expect(201);

    // 3rd warehouse blocked on Starter (maxWarehouses = 2)
    const blocked = await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(f.owner.headers)
      .send({ name: 'WH 3', code: 'WH3' })
      .expect(422);
    expect(String(blocked.body.error?.message ?? '')).toMatch(/Plan limit reached/i);

    // Upgrade to Growth (maxWarehouses = 10) -> 3rd warehouse succeeds
    await request(app.getHttpServer())
      .post('/api/v1/billing/subscription/change-plan')
      .set(f.owner.headers)
      .send({ planSlug: 'growth', billingCycle: 'MONTHLY' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/businessflow/warehouses')
      .set(f.owner.headers)
      .send({ name: 'WH 3', code: 'WH3' })
      .expect(201);
  });
});
