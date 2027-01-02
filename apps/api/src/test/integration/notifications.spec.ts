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
  membershipRoles,
  notifications,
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

describe('Notifications Center API Integration & Isolation (Supertest)', () => {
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
        name: `Notif Co ${suffix}`,
        slug: `notif-co-${suffix}-${randomUUID().slice(0, 6)}`,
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

  it('lists notifications, tracks unread count, emits on billing plan change, and marks read / read-all', async () => {
    const a = await seedCompany('flow');

    const initialCount = await request(app.getHttpServer())
      .get('/api/v1/notifications/unread-count')
      .set(a.owner.headers)
      .expect(200);
    expect(initialCount.body.data.unreadCount).toBe(0);

    // Changing billing plan emits an in-app notification
    await request(app.getHttpServer())
      .post('/api/v1/billing/subscription/change-plan')
      .set(a.owner.headers)
      .send({ planSlug: 'growth', billingCycle: 'MONTHLY' })
      .expect(200);

    const afterUpgradeCount = await request(app.getHttpServer())
      .get('/api/v1/notifications/unread-count')
      .set(a.owner.headers)
      .expect(200);
    expect(afterUpgradeCount.body.data.unreadCount).toBe(1);

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/notifications?unreadOnly=true')
      .set(a.owner.headers)
      .expect(200);
    expect(Array.isArray(listRes.body.data)).toBe(true);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].title).toMatch(/Growth/i);
    const notifId = listRes.body.data[0].id as string;

    // Mark single notification read
    const readRes = await request(app.getHttpServer())
      .post(`/api/v1/notifications/${notifId}/read`)
      .set(a.owner.headers)
      .expect(200);
    expect(readRes.body.data.readAt).not.toBeNull();

    // Seed two unread notifications and mark-all-read
    await ownerDb.insert(notifications).values([
      {
        companyId: a.companyId,
        userId: a.owner.userId,
        title: 'N1',
        message: 'M1',
        type: 'INFO',
      },
      {
        companyId: a.companyId,
        userId: a.owner.userId,
        title: 'N2',
        message: 'M2',
        type: 'WARNING',
      },
    ]);

    const markAllRes = await request(app.getHttpServer())
      .post('/api/v1/notifications/read-all')
      .set(a.owner.headers)
      .expect(200);
    expect(markAllRes.body.data.updatedCount).toBe(2);

    const finalCount = await request(app.getHttpServer())
      .get('/api/v1/notifications/unread-count')
      .set(a.owner.headers)
      .expect(200);
    expect(finalCount.body.data.unreadCount).toBe(0);
  });

  it('prevents cross-user and cross-company notification access', async () => {
    const a = await seedCompany('iso-a');
    const b = await seedCompany('iso-b');
    const colleague = await seedUserInCompany(
      a.companyId,
      `colleague-${randomUUID().slice(0, 6)}@example.local`,
      'admin',
    );

    const [ownerNotif] = await ownerDb
      .insert(notifications)
      .values({
        companyId: a.companyId,
        userId: a.owner.userId,
        title: 'Owner only',
        message: 'Private to owner',
        type: 'INFO',
      })
      .returning();

    // Same-company different user cannot list or mark read
    const colleagueList = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set(colleague.headers)
      .expect(200);
    expect(colleagueList.body.data).toHaveLength(0);

    await request(app.getHttpServer())
      .post(`/api/v1/notifications/${ownerNotif!.id}/read`)
      .set(colleague.headers)
      .expect(404);

    // Different company cannot access or mark read
    await request(app.getHttpServer())
      .post(`/api/v1/notifications/${ownerNotif!.id}/read`)
      .set(b.owner.headers)
      .expect(404);
  });
});
