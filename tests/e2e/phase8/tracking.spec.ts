import { expect, test, type Page } from '@playwright/test';
import { extractTokenFromEmail, waitForMailpitMessage } from '../helpers/mailpit';

const API_BASE_URL = (
  process.env.E2E_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4100/api/v1'
).replace(/\/+$/, '');

function attachRuntimeCollectors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const unexpectedApiResponses: string[] = [];

  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  page.on('console', (msg) => {
    if (msg.type() !== 'error') {
      return;
    }
    const text = msg.text();
    const locationUrl = msg.location().url ?? '';
    if (locationUrl.includes('/auth/refresh') && text.includes('401')) {
      return;
    }
    consoleErrors.push(locationUrl ? `${text} (${locationUrl})` : text);
  });

  page.on('response', (response) => {
    const url = response.url();
    if (!url.startsWith(API_BASE_URL)) {
      return;
    }
    const status = response.status();
    if (status >= 500 || status === 403) {
      unexpectedApiResponses.push(`${response.request().method()} ${url} -> ${status}`);
    }
  });

  return { pageErrors, consoleErrors, unexpectedApiResponses };
}

test('Phase 8: RoutePulse Live GPS Tracking E2E', async ({ page }) => {
  const collectors = attachRuntimeCollectors(page);
  const stamp = Date.now();
  const email = `e2e-track-${stamp}@example.local`;
  const password = 'Password123!';
  const companyName = `Tracking E2E ${stamp}`;

  await page.goto('/register');
  await page.getByLabel(/full name/i).fill('Tracking Owner');
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: /create account|sign up|register/i }).click();

  const verifyMail = await waitForMailpitMessage({
    to: email,
    subjectIncludes: 'Verify',
  });
  const verifyToken = extractTokenFromEmail(verifyMail, '/verify-email');
  await page.goto(`/verify-email?token=${encodeURIComponent(verifyToken)}`);
  await expect(page.getByText(/verified|sign in/i).first()).toBeVisible();

  await page.goto('/login');
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();
  await page.waitForURL(/\/(onboarding|dashboard)/);

  if (page.url().includes('/onboarding')) {
    await page.getByLabel(/company name/i).fill(companyName);
    await page.getByRole('button', { name: /create company|continue/i }).click();
    await page.waitForURL(/\/dashboard/);
  }

  // Create a driver via API so we can record a GPS ping via UI
  await page.evaluate(async (baseUrl) => {
    const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    const refreshBody = (await refreshRes.json()) as { data: { accessToken: string } };
    const token = refreshBody.data.accessToken;
    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const meBody = (await meRes.json()) as {
      data: { activeCompanyId?: string | null; memberships: Array<{ companyId: string }> };
    };
    const companyId = meBody.data.activeCompanyId || meBody.data.memberships[0]?.companyId;
    await fetch(`${baseUrl}/routepulse/drivers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Company-Id': companyId!,
      },
      body: JSON.stringify({ name: 'GPS Driver', phone: '555-0199' }),
    });
  }, API_BASE_URL);

  await page.goto('/routepulse/tracking');
  await expect(page.getByRole('heading', { name: 'Live Tracking' })).toBeVisible();
  await expect(page.getByText('GPS Driver')).toBeVisible();

  await page.getByRole('button', { name: 'Record GPS Ping' }).click();
  await page.getByRole('combobox', { name: 'Driver' }).click();
  await page.getByRole('option', { name: 'GPS Driver' }).click();
  await page.getByLabel('Latitude').fill('12.97160');
  await page.getByLabel('Longitude').fill('77.59460');
  await page.getByRole('button', { name: 'Submit Ping' }).click();

  await expect(page.getByText('12.97160, 77.59460').first()).toBeVisible();

  expect(collectors.pageErrors).toEqual([]);
  expect(collectors.consoleErrors).toEqual([]);
  expect(collectors.unexpectedApiResponses).toEqual([]);
});
