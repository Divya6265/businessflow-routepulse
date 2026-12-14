import { INestApplication } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  companyMemberships,
  membershipRoles,
  roles,
} from '../../infrastructure/database/schema';
import { OutboxWorker } from '../../infrastructure/outbox/outbox.worker';
import { createTestApp } from '../helpers/create-test-app';
import { getTestMigrationUrl, resetTestDb } from '../helpers/test-db';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

const MAILPIT_API = 'http://localhost:8025/api/v1';

async function clearMailpit(): Promise<void> {
  await fetch(`${MAILPIT_API}/messages`, { method: 'DELETE' });
}

async function extractVerificationToken(recipientEmail: string): Promise<string> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_API}/messages`);
    if (res.ok) {
      const json = (await res.json()) as {
        messages?: Array<{ ID: string; To: Array<{ Address: string }> }>;
      };
      const match = (json.messages ?? []).find((m) =>
        m.To.some((to) => to.Address.toLowerCase() === recipientEmail.toLowerCase()),
      );
      if (match) {
        const detailRes = await fetch(`${MAILPIT_API}/message/${match.ID}`);
        const detail = (await detailRes.json()) as { Text: string };
        const tokenMatch = detail.Text.match(/token=([^\s&]+)/);
        if (tokenMatch?.[1]) {
          return decodeURIComponent(tokenMatch[1]);
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for verification email to ${recipientEmail}`);
}

describe('TenantContextGuard, PermissionsGuard, Companies & Audit Logs Isolation', () => {
  let app: INestApplication;
  let databaseService: DatabaseService;
  let outboxWorker: OutboxWorker;

  beforeAll(async () => {
    app = await createTestApp();
    databaseService = app.get(DatabaseService);
    outboxWorker = app.get(OutboxWorker);
  });

  beforeEach(async () => {
    await resetTestDb();
    await clearMailpit();
  });

  afterAll(async () => {
    await app.close();
  });

  async function registerVerifyAndLogin(email: string, name: string) {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name, email, password: 'Password123' })
      .expect(201);

    await outboxWorker.dispatchPendingEvents();
    const token = await extractVerificationToken(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'Password123' })
      .expect(200);

    return {
      accessToken: loginRes.body.data.accessToken as string,
      userId: loginRes.body.data.user.id as string,
    };
  }

  it('onboards Company A atomically, populates /auth/me, and records company.created in audit logs', async () => {
    const userA = await registerVerifyAndLogin('owner-a@test.local', 'Owner A');

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'Alpha Logistics', email: 'ops@alpha.local' })
      .expect(201);

    const companyAId = createRes.body.data.id as string;
    expect(createRes.body.data.slug).toBe('alpha-logistics');

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    expect(meRes.body.data.activeCompanyId).toBe(companyAId);
    expect(meRes.body.data.memberships).toHaveLength(1);
    expect(meRes.body.data.memberships[0].roles[0].slug).toBe('owner');
    expect(meRes.body.data.permissions).toContain('settings.company.update');
    expect(meRes.body.data.permissions).toContain('audit.log.view');

    const auditRes = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyAId}/audit-logs`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(200);

    expect(auditRes.body.meta.total).toBe(1);
    expect(auditRes.body.data[0].action).toBe('company.created');
    expect(auditRes.body.data[0].companyId).toBe(companyAId);
  });

  it('blocks cross-company access, X-Company-Id spoofing, route/header mismatch, and body company_id injection', async () => {
    const userA = await registerVerifyAndLogin('alice@test.local', 'Alice');
    const userB = await registerVerifyAndLogin('bob@test.local', 'Bob');

    const compARes = await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'Company A', slug: 'company-a' })
      .expect(201);
    const companyAId = compARes.body.data.id as string;

    const compBRes = await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({ name: 'Company B', slug: 'company-b' })
      .expect(201);
    const companyBId = compBRes.body.data.id as string;

    // Spoofing X-Company-Id for Company B
    const spoofCurrent = await request(app.getHttpServer())
      .get('/api/v1/companies/current')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('X-Company-Id', companyBId)
      .expect(403);
    expect(spoofCurrent.body.error.code).toBe('TENANT_ACCESS_DENIED');

    // Cross-company read, update, and audit-logs
    await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyBId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyBId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'Hacked B' })
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyBId}/audit-logs`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .expect(403);

    // Switching to unauthorized Company B
    await request(app.getHttpServer())
      .patch('/api/v1/companies/current')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ companyId: companyBId })
      .expect(403);

    // Mismatched X-Company-Id vs :companyId
    await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyBId}/audit-logs`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .set('X-Company-Id', companyAId)
      .expect(403);

    // Supplying company_id in body cannot mutate Company B
    await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyAId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ name: 'Company A Updated', company_id: companyBId, companyId: companyBId })
      .expect(200);

    const compBCheck = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyBId}`)
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .expect(200);
    expect(compBCheck.body.data.name).toBe('Company B');
  });

  it('supports switching companies and scopes audit logs strictly to the selected company', async () => {
    const multiUser = await registerVerifyAndLogin('multi@test.local', 'Multi Owner');

    const c1 = await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${multiUser.accessToken}`)
      .send({ name: 'First Corp', slug: 'first-corp' })
      .expect(201);
    const company1Id = c1.body.data.id as string;

    const c2 = await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${multiUser.accessToken}`)
      .send({ name: 'Second Corp', slug: 'second-corp' })
      .expect(201);
    const company2Id = c2.body.data.id as string;

    const switchRes = await request(app.getHttpServer())
      .patch('/api/v1/companies/current')
      .set('Authorization', `Bearer ${multiUser.accessToken}`)
      .send({ companyId: company1Id })
      .expect(200);
    expect(switchRes.body.data.activeCompany.id).toBe(company1Id);

    const currentRes = await request(app.getHttpServer())
      .get('/api/v1/companies/current')
      .set('Authorization', `Bearer ${multiUser.accessToken}`)
      .expect(200);
    expect(currentRes.body.data.id).toBe(company1Id);

    // Header X-Company-Id overrides session fallback cleanly for multi-tab access
    const tab2Res = await request(app.getHttpServer())
      .get('/api/v1/companies/current')
      .set('Authorization', `Bearer ${multiUser.accessToken}`)
      .set('X-Company-Id', company2Id)
      .expect(200);
    expect(tab2Res.body.data.id).toBe(company2Id);

    const logs1 = await request(app.getHttpServer())
      .get(`/api/v1/companies/${company1Id}/audit-logs`)
      .set('Authorization', `Bearer ${multiUser.accessToken}`)
      .expect(200);
    expect(logs1.body.data.every((item: { companyId: string }) => item.companyId === company1Id)).toBe(true);
  });

  it('enforces RBAC PERMISSION_DENIED for Driver and TENANT_ACCESS_DENIED on suspended membership/company', async () => {
    const owner = await registerVerifyAndLogin('owner-rbac@test.local', 'Owner');
    const driverUser = await registerVerifyAndLogin('driver-rbac@test.local', 'Driver');

    const compRes = await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Fleet Co', slug: 'fleet-co' })
      .expect(201);
    const companyId = compRes.body.data.id as string;

    // Assign driverUser as Driver in Fleet Co
    const driverMembershipId = await databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [driverRole] = await tx
        .select({ id: roles.id })
        .from(roles)
        .where(and(eq(roles.slug, 'driver'), isNull(roles.companyId)))
        .limit(1);

      const [membership] = await tx
        .insert(companyMemberships)
        .values({
          companyId,
          userId: driverUser.userId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        })
        .returning({ id: companyMemberships.id });

      await tx.insert(membershipRoles).values({
        companyId,
        membershipId: membership.id,
        roleId: driverRole!.id,
      });

      return membership.id;
    });

    // Driver can read company basic details, but lacks settings.company.update and audit.log.view
    await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyId}`)
      .set('Authorization', `Bearer ${driverUser.accessToken}`)
      .expect(200);

    const patchDenied = await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyId}`)
      .set('Authorization', `Bearer ${driverUser.accessToken}`)
      .send({ name: 'Driver Rename' })
      .expect(403);
    expect(patchDenied.body.error.code).toBe('PERMISSION_DENIED');

    const auditDenied = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyId}/audit-logs`)
      .set('Authorization', `Bearer ${driverUser.accessToken}`)
      .expect(403);
    expect(auditDenied.body.error.code).toBe('PERMISSION_DENIED');

    // Suspend membership -> 403 TENANT_ACCESS_DENIED even on GET /companies/:id
    await databaseService.runInTenantTransaction(companyId, (tx) =>
      tx
        .update(companyMemberships)
        .set({ status: 'SUSPENDED' })
        .where(eq(companyMemberships.id, driverMembershipId)),
    );

    const suspendedMembershipRes = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyId}`)
      .set('Authorization', `Bearer ${driverUser.accessToken}`)
      .expect(403);
    expect(suspendedMembershipRes.body.error.code).toBe('TENANT_ACCESS_DENIED');

    // Suspend company itself -> Owner also blocked with 403 TENANT_ACCESS_DENIED
    const ownerPool = new Pool({ connectionString: getTestMigrationUrl() });
    try {
      const ownerDb = drizzle(ownerPool);
      await ownerDb
        .update(companies)
        .set({ status: 'SUSPENDED' })
        .where(eq(companies.id, companyId));
    } finally {
      await ownerPool.end();
    }

    const suspendedCompanyRes = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(403);
    expect(suspendedCompanyRes.body.error.code).toBe('TENANT_ACCESS_DENIED');
  });
});
