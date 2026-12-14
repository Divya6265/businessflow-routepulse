import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OutboxWorker } from '../../infrastructure/outbox/outbox.worker';
import { createTestApp } from '../helpers/create-test-app';
import { resetTestDb } from '../helpers/test-db';

const MAILPIT_API = 'http://localhost:8025/api/v1';

async function clearMailpit(): Promise<void> {
  await fetch(`${MAILPIT_API}/messages`, { method: 'DELETE' });
}

async function extractLatestTokenForEmail(recipientEmail: string): Promise<string> {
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
  throw new Error(`Timed out waiting for Mailpit email to ${recipientEmail}`);
}

describe('Memberships, Invitations & RBAC Security (Supertest)', () => {
  let app: INestApplication;
  let outboxWorker: OutboxWorker;

  beforeAll(async () => {
    app = await createTestApp();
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
    const token = await extractLatestTokenForEmail(email);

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

  async function createCompany(accessToken: string, name: string, slug: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/companies')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name, slug })
      .expect(201);
    return res.body.data.id as string;
  }

  async function getRolesMap(accessToken: string, companyId: string) {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyId}/roles`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    const list = res.body.data as Array<{ id: string; slug: string; isSystem: boolean }>;
    return new Map(list.map((r) => [r.slug, r]));
  }

  it('delivers invitation via Outbox -> Mailpit, accepts for matching email, and blocks wrong-email or revoked invites', async () => {
    const ownerA = await registerVerifyAndLogin('owner-a@rbac.local', 'Owner A');
    const invitee = await registerVerifyAndLogin('invitee@rbac.local', 'Invitee');
    const intruder = await registerVerifyAndLogin('intruder@rbac.local', 'Intruder');

    const companyAId = await createCompany(ownerA.accessToken, 'Company A', 'company-a-inv');
    const rolesMap = await getRolesMap(ownerA.accessToken, companyAId);
    const driverRole = rolesMap.get('driver')!;

    await clearMailpit();
    const inviteRes = await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyAId}/memberships/invitations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ email: 'invitee@rbac.local', roleId: driverRole.id })
      .expect(201);

    expect(inviteRes.body.data).not.toHaveProperty('tokenHash');

    await outboxWorker.dispatchPendingEvents();
    const inviteToken = await extractLatestTokenForEmail('invitee@rbac.local');

    // Intruder with different email cannot accept
    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${intruder.accessToken}`)
      .send({ token: inviteToken })
      .expect(403);

    // Invitee accepts
    const acceptRes = await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${invitee.accessToken}`)
      .send({ token: inviteToken })
      .expect(200);
    expect(acceptRes.body.data.companyId).toBe(companyAId);

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${invitee.accessToken}`)
      .expect(200);
    expect(meRes.body.data.activeCompanyId).toBe(companyAId);
    expect(meRes.body.data.permissions).toContain('routepulse.delivery.view');
    expect(meRes.body.data.permissions).not.toContain('users.membership.manage');

    // Revoked invitation cannot be accepted
    await clearMailpit();
    const invite2Res = await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyAId}/memberships/invitations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ email: 'intruder@rbac.local', roleId: driverRole.id })
      .expect(201);
    await outboxWorker.dispatchPendingEvents();
    const revokedToken = await extractLatestTokenForEmail('intruder@rbac.local');

    await request(app.getHttpServer())
      .delete(`/api/v1/companies/${companyAId}/memberships/invitations/${invite2Res.body.data.id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${intruder.accessToken}`)
      .send({ token: revokedToken })
      .expect(422);
  });

  it('protects the last active Owner and prevents Admin from escalating or modifying Owner', async () => {
    const owner1 = await registerVerifyAndLogin('owner1@rbac.local', 'Owner 1');
    const adminUser = await registerVerifyAndLogin('admin@rbac.local', 'Admin');
    const owner2 = await registerVerifyAndLogin('owner2@rbac.local', 'Owner 2');

    const companyId = await createCompany(owner1.accessToken, 'Owner Guard Co', 'owner-guard-co');
    const rolesMap = await getRolesMap(owner1.accessToken, companyId);
    const ownerRole = rolesMap.get('owner')!;
    const adminRole = rolesMap.get('admin')!;
    const managerRole = rolesMap.get('manager')!;

    const membersRes = await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyId}/memberships`)
      .set('Authorization', `Bearer ${owner1.accessToken}`)
      .expect(200);
    const owner1MembershipId = membersRes.body.data[0].id as string;

    // Cannot demote or revoke the last active Owner
    const demoteLastRes = await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyId}/memberships/${owner1MembershipId}`)
      .set('Authorization', `Bearer ${owner1.accessToken}`)
      .send({ roleId: managerRole.id })
      .expect(409);
    expect(demoteLastRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const deleteLastRes = await request(app.getHttpServer())
      .delete(`/api/v1/companies/${companyId}/memberships/${owner1MembershipId}`)
      .set('Authorization', `Bearer ${owner1.accessToken}`)
      .expect(409);
    expect(deleteLastRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Invite & accept Admin
    await clearMailpit();
    await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyId}/memberships/invitations`)
      .set('Authorization', `Bearer ${owner1.accessToken}`)
      .send({ email: 'admin@rbac.local', roleId: adminRole.id })
      .expect(201);
    await outboxWorker.dispatchPendingEvents();
    const adminInviteToken = await extractLatestTokenForEmail('admin@rbac.local');
    const adminAccept = await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${adminUser.accessToken}`)
      .send({ token: adminInviteToken })
      .expect(200);
    const adminMembershipId = adminAccept.body.data.membershipId as string;

    // Admin cannot modify Owner or promote self to Owner
    await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyId}/memberships/${owner1MembershipId}`)
      .set('Authorization', `Bearer ${adminUser.accessToken}`)
      .send({ status: 'SUSPENDED' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyId}/memberships/${adminMembershipId}`)
      .set('Authorization', `Bearer ${adminUser.accessToken}`)
      .send({ roleId: ownerRole.id })
      .expect(403);

    // Add second Owner -> now first Owner can be demoted cleanly
    await clearMailpit();
    await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyId}/memberships/invitations`)
      .set('Authorization', `Bearer ${owner1.accessToken}`)
      .send({ email: 'owner2@rbac.local', roleId: ownerRole.id })
      .expect(201);
    await outboxWorker.dispatchPendingEvents();
    const owner2Token = await extractLatestTokenForEmail('owner2@rbac.local');
    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${owner2.accessToken}`)
      .send({ token: owner2Token })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyId}/memberships/${owner1MembershipId}`)
      .set('Authorization', `Bearer ${owner2.accessToken}`)
      .send({ roleId: managerRole.id })
      .expect(200);
  });

  it('enforces custom role isolation, immutable system roles, no privilege escalation, and Driver 403 denials', async () => {
    const ownerA = await registerVerifyAndLogin('ownera-roles@rbac.local', 'Owner A');
    const ownerB = await registerVerifyAndLogin('ownerb-roles@rbac.local', 'Owner B');
    const adminA = await registerVerifyAndLogin('admina-roles@rbac.local', 'Admin A');
    const driverA = await registerVerifyAndLogin('drivera-roles@rbac.local', 'Driver A');

    const companyAId = await createCompany(ownerA.accessToken, 'Company A', 'comp-a-roles');
    const companyBId = await createCompany(ownerB.accessToken, 'Company B', 'comp-b-roles');

    const rolesA = await getRolesMap(ownerA.accessToken, companyAId);
    const adminRole = rolesA.get('admin')!;
    const driverRole = rolesA.get('driver')!;

    // Permissions catalog endpoint returns seeded keys
    const permsRes = await request(app.getHttpServer())
      .get('/api/v1/permissions')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(permsRes.body.data.length).toBeGreaterThan(20);

    // System roles cannot be edited or deleted
    await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyAId}/roles/${driverRole.id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Hacked Driver' })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/companies/${companyAId}/roles/${driverRole.id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    // Invite Admin & Driver into Company A
    await clearMailpit();
    await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyAId}/memberships/invitations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ email: 'admina-roles@rbac.local', roleId: adminRole.id })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyAId}/memberships/invitations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ email: 'drivera-roles@rbac.local', roleId: driverRole.id })
      .expect(201);
    await outboxWorker.dispatchPendingEvents();

    const adminTok = await extractLatestTokenForEmail('admina-roles@rbac.local');
    const driverTok = await extractLatestTokenForEmail('drivera-roles@rbac.local');

    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({ token: adminTok })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .send({ token: driverTok })
      .expect(200);

    // Admin lacks roles.permission.manage so cannot create a custom role granting roles.permission.manage
    await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyAId}/roles`)
      .set('Authorization', `Bearer ${adminA.accessToken}`)
      .send({
        name: 'Escalated Admin',
        permissionKeys: ['roles.permission.manage'],
      })
      .expect(403);

    // Owner creates custom role in Company A
    const customRes = await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyAId}/roles`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        name: 'Dispatch Auditor',
        permissionKeys: ['audit.log.view', 'routepulse.delivery.view'],
      })
      .expect(201);
    const customRoleId = customRes.body.data.id as string;

    // Company B cannot view or assign Company A's custom role
    await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyBId}/roles/${customRoleId}`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/v1/companies/${companyBId}/memberships/invitations`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({ email: 'someone@rbac.local', roleId: customRoleId })
      .expect(404);

    // Driver gets 403 PERMISSION_DENIED across admin endpoints
    await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyAId}/memberships`)
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyAId}/roles`)
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/companies/${companyAId}`)
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .send({ name: 'Blocked' })
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/companies/${companyAId}/audit-logs`)
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .expect(403);
  });
});
