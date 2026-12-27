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

test('Phase 7: BusinessFlow Returns (RMA) page renders cleanly', async ({ page }) => {
  const collectors = attachRuntimeCollectors(page);
  const stamp = Date.now();
  const email = `e2e-rma-${stamp}@example.local`;
  const password = 'Password123!';
  const companyName = `RMA E2E ${stamp}`;

  await page.goto('/register');
  await page.getByLabel(/full name/i).fill('RMA Owner');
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

  await page.goto('/businessflow/returns');
  await expect(page.getByRole('heading', { name: 'Returns (RMA)' })).toBeVisible();
  await expect(page.getByText('No returns yet')).toBeVisible();

  expect(collectors.pageErrors).toEqual([]);
  expect(collectors.consoleErrors).toEqual([]);
  expect(collectors.unexpectedApiResponses).toEqual([]);
});
