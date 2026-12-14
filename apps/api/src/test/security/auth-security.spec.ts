import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { auditLogs, users } from '../../infrastructure/database/schema';
import { OutboxWorker } from '../../infrastructure/outbox/outbox.worker';
import { createTestApp } from '../helpers/create-test-app';
import { resetTestDb } from '../helpers/test-db';

const MAILPIT_API = 'http://localhost:8025/api/v1';

async function clearMailpit(): Promise<void> {
  const res = await fetch(`${MAILPIT_API}/messages`, { method: 'DELETE' });
  if (!res.ok) {
    throw new Error(`Failed to clear Mailpit: ${res.status}`);
  }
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

function extractRefreshCookie(setCookieHeader: string | string[] | undefined): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const refresh = cookies.find((c) => c.startsWith('bf_refresh_token='));
  if (!refresh) {
    throw new Error('bf_refresh_token Set-Cookie header missing');
  }
  return refresh;
}

describe('Auth, Refresh Rotation, CSRF Origin, Sessions & RBAC Security (Supertest)', () => {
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

  async function registerAndVerifyUser(email: string, password = 'Password123', name = 'Test User') {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name, email, password })
      .expect(201);

    await outboxWorker.dispatchPendingEvents();
    const token = await extractLatestTokenForEmail(email);

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token })
      .expect(200);
  }

  it('enforces registration duplicate 409, strict email verification gate, and verified login', async () => {
    const email = 'Alice@Example.com';
    const regRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Alice', email, password: 'Password123' })
      .expect(201);

    expect(regRes.body.success).toBe(true);
    expect(regRes.body.data.user.email).toBe('alice@example.com');
    expect(regRes.body.data.user).not.toHaveProperty('passwordHash');

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ name: 'Alice', email: 'alice@example.com', password: 'Password123' })
      .expect(409);

    const unverifiedRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'alice@example.com', password: 'Password123' })
      .expect(403);
    expect(unverifiedRes.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    await outboxWorker.dispatchPendingEvents();
    const verifyToken = await extractLatestTokenForEmail('alice@example.com');

    await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email')
      .send({ token: verifyToken })
      .expect(200);

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'alice@example.com', password: 'Password123' })
      .expect(200);

    expect(loginRes.body.data.accessToken).toEqual(expect.any(String));
    const cookieHeader = extractRefreshCookie(loginRes.headers['set-cookie']);
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Lax');

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .expect(200);
    expect(meRes.body.data.user.email).toBe('alice@example.com');
  });

  it('rejects bad credentials with generic 401, suspended user with 403, and tampered JWT with 401', async () => {
    await registerAndVerifyUser('bob@example.com');

    const badPass = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'bob@example.com', password: 'WrongPassword1' })
      .expect(401);
    const missingUser = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: 'WrongPassword1' })
      .expect(401);
    expect(badPass.body.error.message).toBe(missingUser.body.error.message);

    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', 'Bearer tampered.jwt.token')
      .expect(401);

    await databaseService.runSystemTransaction((tx) =>
      tx.update(users).set({ status: 'SUSPENDED' }).where(eq(users.email, 'bob@example.com')),
    );

    const suspendedRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'bob@example.com', password: 'Password123' })
      .expect(403);
    expect(suspendedRes.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('rotates refresh tokens atomically and revokes the whole token family on replay reuse', async () => {
    await registerAndVerifyUser('carol@example.com');

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'carol@example.com', password: 'Password123' })
      .expect(200);

    const firstCookie = extractRefreshCookie(loginRes.headers['set-cookie']).split(';')[0]!;

    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .set('Origin', 'http://localhost:3000')
      .expect(200);

    const secondCookie = extractRefreshCookie(refreshRes.headers['set-cookie']).split(';')[0]!;
    expect(secondCookie).not.toBe(firstCookie);

    // Replaying the already-rotated firstCookie must fail AND revoke the entire family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(401);

    // Even the legitimate secondCookie is now revoked due to reuse detection
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', secondCookie)
      .expect(401);

    const reuseLogs = await databaseService.runInUserTransaction(
      loginRes.body.data.user.id,
      (tx) =>
        tx.select().from(auditLogs).where(eq(auditLogs.action, 'auth.refresh_reuse_detected')),
    );
    expect(reuseLogs.length).toBeGreaterThanOrEqual(1);
  });

  it('allows at most 1 successful rotation on concurrent refresh calls', async () => {
    await registerAndVerifyUser('concurrent@example.com');

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'concurrent@example.com', password: 'Password123' })
      .expect(200);

    const cookie = extractRefreshCookie(loginRes.headers['set-cookie']).split(';')[0]!;

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookie),
      request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookie),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);
  });

  it('blocks malicious Origin on /auth/refresh and /auth/logout with 403 CSRF protection', async () => {
    await registerAndVerifyUser('csrf@example.com');
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'csrf@example.com', password: 'Password123' })
      .expect(200);
    const cookie = extractRefreshCookie(loginRes.headers['set-cookie']).split(';')[0]!;

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example')
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example')
      .expect(403);
  });

  it('revokes sessions on logout and password reset, and isolates user session revocation', async () => {
    await registerAndVerifyUser('dave@example.com', 'Password123', 'Dave');
    await registerAndVerifyUser('eve@example.com', 'Password123', 'Eve');

    const daveLogin1 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'dave@example.com', password: 'Password123' })
      .expect(200);
    const daveLogin2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'dave@example.com', password: 'Password123' })
      .expect(200);
    const eveLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'eve@example.com', password: 'Password123' })
      .expect(200);

    const daveSessionsRes = await request(app.getHttpServer())
      .get('/api/v1/users/me/sessions')
      .set('Authorization', `Bearer ${daveLogin1.body.data.accessToken}`)
      .expect(200);
    expect(daveSessionsRes.body.data).toHaveLength(2);
    const daveOtherSession = daveSessionsRes.body.data.find((s: { isCurrent: boolean }) => !s.isCurrent);

    // Eve cannot revoke Dave's session
    await request(app.getHttpServer())
      .delete(`/api/v1/users/me/sessions/${daveOtherSession.id}`)
      .set('Authorization', `Bearer ${eveLogin.body.data.accessToken}`)
      .expect(404);

    // Logout revokes daveLogin2
    const daveCookie2 = extractRefreshCookie(daveLogin2.headers['set-cookie']).split(';')[0]!;
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', daveCookie2)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${daveLogin2.body.data.accessToken}`)
      .expect(401);

    // Forgot + Reset password revokes remaining Dave sessions
    await clearMailpit();
    await request(app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'dave@example.com' })
      .expect(200);
    await outboxWorker.dispatchPendingEvents();
    const resetToken = await extractLatestTokenForEmail('dave@example.com');

    await request(app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, newPassword: 'NewPassword456' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${daveLogin1.body.data.accessToken}`)
      .expect(401);

    // Audit log must exist for Dave and never store raw passwords
    const resetLogs = await databaseService.runInUserTransaction(
      daveLogin1.body.data.user.id,
      (tx) => tx.select().from(auditLogs),
    );
    expect(resetLogs.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(resetLogs)).not.toContain('NewPassword456');
    expect(JSON.stringify(resetLogs)).not.toContain('Password123');
  });

  it('enforces rate limiting (429 RATE_LIMITED) on repeated login attempts', async () => {
    await registerAndVerifyUser('ratelimit@example.com');

    let hit429 = false;
    for (let i = 0; i < 15; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'ratelimit@example.com', password: 'WrongPassword1' });
      if (res.status === 429) {
        expect(res.body.error.code).toBe('RATE_LIMITED');
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});
