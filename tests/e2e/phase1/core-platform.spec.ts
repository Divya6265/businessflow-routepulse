import { expect, test } from '@playwright/test';
import { extractTokenFromEmail, waitForMailpitMessage } from '../helpers/mailpit';

const API_BASE_URL = (
  process.env.E2E_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4100/api/v1'
).replace(/\/+$/, '');

test.describe('Phase 1 Core Platform End-to-End Flow', () => {
  test('verifies Mailpit email gate, Company A/B isolation, invitation acceptance, RBAC enforcement, audit logs, theme persistence, and logout', async ({
    page,
    browser,
  }) => {
    const runId = Date.now();
    const password = 'StrongPassword123!';
    const userAEmail = `e2e-owner-${runId}@example.com`;
    const userBEmail = `e2e-driver-${runId}@example.com`;
    const companyAName = `E2E Alpha Logistics ${runId}`;
    const companyBName = `E2E Beta Freight ${runId}`;

    // 1. User A registers on /register -> login before verification is rejected
    const userARegisteredAt = Date.now() - 2_000;
    await page.goto('/register', { waitUntil: 'networkidle' });
    const regNameInput = page.getByLabel(/Full name/i);
    const regEmailInput = page.getByLabel(/Work email/i);
    const regPasswordInput = page.getByLabel(/Password/i);
    await regNameInput.fill('Alice Owner');
    await regEmailInput.fill(userAEmail);
    await regPasswordInput.fill(password);
    await expect(regNameInput).toHaveValue('Alice Owner');
    await expect(regEmailInput).toHaveValue(userAEmail);
    await expect(regPasswordInput).toHaveValue(password);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();

    await page.getByRole('link', { name: 'Back to sign in' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel(/Email address/i).fill(userAEmail);
    await page.getByLabel(/^Password/i).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert').filter({ hasText: /verify/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resend verification email' })).toBeVisible();

    // 2. Consume real Mailpit verification token -> verify email -> login -> create Company A
    const userAVerifyMail = await waitForMailpitMessage({
      to: userAEmail,
      subjectIncludes: 'Verify your',
      afterTimestamp: userARegisteredAt,
    });
    const userAVerifyToken = extractTokenFromEmail(userAVerifyMail, '/verify-email');

    await page.goto(`/verify-email?token=${encodeURIComponent(userAVerifyToken)}`);
    await expect(
      page.getByText('Your email address is verified. You can now sign in.'),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Proceed to sign in' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel(/Email address/i).fill(userAEmail);
    await page.getByLabel(/^Password/i).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/onboarding\/company/);
    await page.getByLabel(/Company name/i).fill(companyAName);
    await page.getByRole('button', { name: 'Create company workspace' }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByLabel('Switch active company')).toContainText(companyAName);

    // 3. Invite User B as Driver -> capture Mailpit invitation link
    await page.getByRole('link', { name: 'Team & Roles' }).click();
    await expect(page).toHaveURL(/\/team/);

    const invitedAt = Date.now() - 2_000;
    await page.getByRole('button', { name: 'Invite member' }).click();
    await page.getByLabel(/Email address/i).fill(userBEmail);
    await page.locator('#invite-role').click();
    await page.getByRole('option', { name: 'Driver', exact: true }).click();
    await page.getByRole('button', { name: 'Send invitation' }).click();

    await expect(page.getByRole('cell', { name: userBEmail, exact: true })).toBeVisible();

    const inviteMail = await waitForMailpitMessage({
      to: userBEmail,
      subjectIncludes: 'invited to join',
      afterTimestamp: invitedAt,
    });
    const inviteToken = extractTokenFromEmail(inviteMail, '/invitations/accept');

    // 4. In isolated browser context, User B registers, verifies via Mailpit, accepts invite, and verifies Driver RBAC 403
    const userBContext = await browser.newContext();
    const pageB = await userBContext.newPage();
    try {
      const userBRegisteredAt = Date.now() - 2_000;
      await pageB.goto('/register', { waitUntil: 'networkidle' });
      const regBNameInput = pageB.getByLabel(/Full name/i);
      const regBEmailInput = pageB.getByLabel(/Work email/i);
      const regBPasswordInput = pageB.getByLabel(/Password/i);
      await regBNameInput.fill('Bob Driver');
      await regBEmailInput.fill(userBEmail);
      await regBPasswordInput.fill(password);
      await expect(regBNameInput).toHaveValue('Bob Driver');
      await expect(regBEmailInput).toHaveValue(userBEmail);
      await expect(regBPasswordInput).toHaveValue(password);
      await pageB.getByRole('button', { name: 'Create account' }).click();
      await expect(pageB.getByRole('heading', { name: 'Verify your email' })).toBeVisible();

      const userBVerifyMail = await waitForMailpitMessage({
        to: userBEmail,
        subjectIncludes: 'Verify your',
        afterTimestamp: userBRegisteredAt,
      });
      const userBVerifyToken = extractTokenFromEmail(userBVerifyMail, '/verify-email');

      await pageB.goto(`/verify-email?token=${encodeURIComponent(userBVerifyToken)}`);
      await expect(
        pageB.getByText('Your email address is verified. You can now sign in.'),
      ).toBeVisible();

      await pageB.goto(`/invitations/accept?token=${encodeURIComponent(inviteToken)}`);
      await pageB.getByRole('link', { name: 'Sign in to accept' }).click();
      await expect(pageB).toHaveURL(/\/login\?redirect=/);

      await pageB.getByLabel(/Email address/i).fill(userBEmail);
      await pageB.getByLabel(/^Password/i).fill(password);
      await pageB.getByRole('button', { name: 'Sign in' }).click();

      await expect(pageB).toHaveURL(/\/invitations\/accept/);
      await pageB.getByRole('button', { name: 'Accept company invitation' }).click();
      await expect(pageB).toHaveURL(/\/dashboard/);
      await expect(pageB.getByLabel('Switch active company')).toContainText(companyAName);

      // Driver sidebar gating
      await expect(pageB.getByRole('link', { name: 'Dashboard' })).toBeVisible();
      await expect(pageB.getByRole('link', { name: 'Settings' })).toBeVisible();
      await expect(pageB.getByRole('link', { name: 'Team & Roles' })).toHaveCount(0);
      await expect(pageB.getByRole('link', { name: 'Company Profile' })).toHaveCount(0);
      await expect(pageB.getByRole('link', { name: 'Audit Logs' })).toHaveCount(0);

      // Driver direct API access to audit logs returns 403 PERMISSION_DENIED
      const driverAuditCheck = await pageB.evaluate(async (apiUrl) => {
        const refreshRes = await fetch(`${apiUrl}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        const refreshBody = (await refreshRes.json()) as { data: { accessToken: string } };
        const token = refreshBody.data.accessToken;

        const meRes = await fetch(`${apiUrl}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        });
        const meBody = (await meRes.json()) as {
          data: { memberships: Array<{ companyId: string }> };
        };
        const companyId = meBody.data.memberships[0]?.companyId;

        const auditRes = await fetch(`${apiUrl}/companies/${companyId}/audit-logs`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Company-Id': companyId,
          },
          credentials: 'include',
        });
        const auditBody = (await auditRes.json()) as { error?: { code?: string } };
        return { status: auditRes.status, code: auditBody.error?.code };
      }, API_BASE_URL);

      expect(driverAuditCheck.status).toBe(403);
      expect(driverAuditCheck.code).toBe('PERMISSION_DENIED');
    } finally {
      await userBContext.close();
    }

    // 5. User A creates Company B via switcher -> switches between Company A & B -> verifies isolated Audit Logs
    await page.getByLabel('Switch active company').click();
    await page.getByRole('menuitem', { name: /Create new company/i }).click();
    await expect(page).toHaveURL(/\/onboarding\/company/);

    await page.getByLabel(/Company name/i).fill(companyBName);
    await page.getByRole('button', { name: 'Create company workspace' }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByLabel('Switch active company')).toContainText(companyBName);

    await page.getByRole('link', { name: 'Audit Logs' }).click();
    await expect(page).toHaveURL(/\/audit-logs/);
    await expect(page.getByText('company.created', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('membership.invited')).toHaveCount(0);

    // Switch back to Company A and confirm Company A's events appear
    await page.getByLabel('Switch active company').click();
    await page.getByRole('menuitem', { name: new RegExp(companyAName) }).click();
    await expect(page.getByLabel('Switch active company')).toContainText(companyAName);
    await expect(page.getByText('membership.invited', { exact: true }).first()).toBeVisible();

    // 6. Change User B's role from Driver to Admin, update Company A profile, persist dark theme, and logout
    await page.getByRole('link', { name: 'Team & Roles' }).click();
    await expect(page).toHaveURL(/\/team/);

    const userBRow = page
      .locator('tr', { hasText: userBEmail })
      .filter({ has: page.getByRole('button', { name: 'Edit role' }) });
    await expect(userBRow).toContainText('Driver');
    await userBRow.getByRole('button', { name: 'Edit role' }).click();
    await page.locator('#edit-member-role').click();
    await page.getByRole('option', { name: 'Admin', exact: true }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();

    await expect(userBRow).toContainText('Admin');

    await page.getByRole('link', { name: 'Company Profile' }).click();
    await expect(page).toHaveURL(/\/company\/profile/);
    await page.getByLabel(/^Phone/i).fill('+1 555 0199');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Company profile updated', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings\/profile/);
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);

    await page.reload();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);

    await page.getByRole('button', { name: /Alice Owner/i }).click();
    await page.getByRole('menuitem', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});
