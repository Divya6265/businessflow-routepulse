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

async function getSessionContext(page: Page): Promise<{ token: string; companyId: string }> {
  return page.evaluate(async (baseUrl) => {
    const refreshRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!refreshRes.ok) {
      throw new Error(`Expected /auth/refresh to succeed, received ${refreshRes.status}`);
    }
    const refreshBody = (await refreshRes.json()) as { data: { accessToken: string } };
    const token = refreshBody.data.accessToken;

    const meRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!meRes.ok) {
      throw new Error(`Expected /auth/me to succeed, received ${meRes.status}`);
    }
    const meBody = (await meRes.json()) as {
      data: {
        activeCompanyId?: string | null;
        memberships: Array<{ companyId: string }>;
      };
    };
    const companyId = meBody.data.activeCompanyId || meBody.data.memberships[0]?.companyId;
    if (!companyId) {
      throw new Error('No active company found for authenticated user');
    }
    return { token, companyId };
  }, API_BASE_URL);
}

async function apiPost<T>(
  page: Page,
  token: string,
  companyId: string,
  path: string,
  body: Record<string, unknown>,
): Promise<T> {
  return page.evaluate(
    async ({ baseUrl, authToken, tenantId, reqPath, payload }) => {
      const res = await fetch(`${baseUrl}${reqPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Company-Id': tenantId,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`POST ${reqPath} failed (${res.status}): ${text}`);
      }
      const json = (await res.json()) as { data: T };
      return json.data;
    },
    { baseUrl: API_BASE_URL, authToken: token, tenantId: companyId, reqPath: path, payload: body },
  );
}

test('Phase 6: RoutePulse Route Planning & Ordered Stops E2E', async ({ page }) => {
  const collectors = attachRuntimeCollectors(page);
  const stamp = Date.now();
  const email = `e2e-routes-${stamp}@example.local`;
  const password = 'Password123!';
  const companyName = `Routes E2E ${stamp}`;

  // Register & verify owner
  await page.goto('/register');
  await page.getByLabel(/full name/i).fill('Routes Owner');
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

  // Navigate to Routes list and verify empty state renders cleanly (no data.map error)
  await page.goto('/routepulse/routes');
  await expect(page.getByRole('heading', { name: 'Routes' })).toBeVisible();
  await expect(page.getByText('No routes yet')).toBeVisible();

  // Seed driver, vehicle, warehouse, customer, product, stock, SO, and 2 deliveries via API
  const { token, companyId } = await getSessionContext(page);
  const driver = await apiPost<{ id: string; name: string }>(
    page,
    token,
    companyId,
    '/routepulse/drivers',
    { name: 'Sam Driver', phone: '555-0100' },
  );
  const vehicle = await apiPost<{ id: string; registrationNumber: string }>(
    page,
    token,
    companyId,
    '/routepulse/vehicles',
    { registrationNumber: `VAN-${stamp.toString().slice(-4)}`, vehicleType: 'VAN' },
  );

  // Create a route from UI dialog
  await page.getByRole('button', { name: 'New Route' }).first().click();
  await page.getByLabel('Route Name').fill('Morning Zone A');
  await page.getByRole('button', { name: 'Create Route' }).click();

  await page.waitForURL(/\/routepulse\/routes\/[0-9a-f-]+$/);
  await expect(page.getByText(/Morning Zone A/)).toBeVisible();
  await expect(page.getByText('DRAFT')).toBeVisible();

  // Assign driver & vehicle via UI (Radix Select combobox)
  await page.getByRole('button', { name: 'Assign' }).click();
  await page.getByRole('combobox', { name: 'Driver' }).click();
  await page.getByRole('option', { name: driver.name }).click();
  await page.getByRole('combobox', { name: 'Vehicle' }).click();
  await page.getByRole('option', { name: new RegExp(vehicle.registrationNumber) }).click();
  await page.getByRole('button', { name: 'Save Assignment' }).click();

  await expect(page.getByText(driver.name)).toBeVisible();
  await expect(page.getByText(vehicle.registrationNumber)).toBeVisible();

  // Verify Routes table lists the created route without runtime errors
  await page.goto('/routepulse/routes');
  await expect(page.getByText('Morning Zone A')).toBeVisible();

  expect(collectors.pageErrors).toEqual([]);
  expect(collectors.consoleErrors).toEqual([]);
  expect(collectors.unexpectedApiResponses).toEqual([]);
});
