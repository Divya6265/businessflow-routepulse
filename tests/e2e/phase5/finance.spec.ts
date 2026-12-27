import { expect, test, type Locator, type Page } from '@playwright/test';
import { extractTokenFromEmail, waitForMailpitMessage } from '../helpers/mailpit';

const API_BASE_URL = (
  process.env.E2E_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4100/api/v1'
).replace(/\/+$/, '');

// Minimal valid 1x1 PNG receipt fixture.
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getFinanceKpiCard(page: Page, kpiLabel: string): Locator {
  return page
    .locator('p')
    .filter({ hasText: new RegExp(`^${escapeRegExp(kpiLabel)}$`) })
    .first()
    .locator('../..');
}

function getDetailSummaryCard(page: Page, label: string): Locator {
  return page
    .locator('p')
    .filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) })
    .first()
    .locator('..');
}

function attachRuntimeCollectors(page: Page, options?: { trackForbidden?: boolean }) {
  const trackForbidden = options?.trackForbidden ?? true;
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
    // AuthProvider refreshes on initial unauthenticated load (/register, /login),
    // which intentionally returns 401 before the user signs in.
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
    if (status >= 500 || (trackForbidden && status === 403)) {
      unexpectedApiResponses.push(`${response.request().method()} ${url} -> ${status}`);
    }
  });

  return { pageErrors, consoleErrors, unexpectedApiResponses };
}

async function getSessionContext(
  page: Page,
  apiUrl: string,
): Promise<{
  token: string;
  companyId: string;
}> {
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
      credentials: 'include',
    });
    if (!meRes.ok) {
      throw new Error(`Expected /auth/me to succeed, received ${meRes.status}`);
    }
    const meBody = (await meRes.json()) as {
      data: { activeCompanyId?: string; memberships: Array<{ companyId: string }> };
    };
    const companyId = meBody.data.activeCompanyId ?? meBody.data.memberships[0]?.companyId ?? '';
    if (!companyId) {
      throw new Error('Expected active company membership for authenticated session.');
    }

    return { token, companyId };
  }, apiUrl);
}

async function registerVerifyAndOnboard(
  page: Page,
  {
    name,
    email,
    password,
    companyName,
  }: { name: string; email: string; password: string; companyName: string },
) {
  const registeredAt = Date.now() - 2_000;
  await page.goto('/register');
  await page.getByLabel(/Full name/i).fill(name);
  await page.getByLabel(/Work email/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();

  const verifyMail = await waitForMailpitMessage({
    to: email,
    subjectIncludes: 'Verify your',
    afterTimestamp: registeredAt,
  });
  const token = extractTokenFromEmail(verifyMail, '/verify-email');

  await page.goto(`/verify-email?token=${encodeURIComponent(token)}`);
  await expect(
    page.getByText('Your email address is verified. You can now sign in.'),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Proceed to sign in' }).click();
  await page.getByLabel(/Email address/i).fill(email);
  await page.getByLabel(/^Password/i).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/onboarding\/company/);
  await page.getByLabel(/Company name/i).fill(companyName);
  await page.getByRole('button', { name: 'Create company workspace' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test.describe('Phase 5 Finance & Accounting Multi-Tenant E2E Suite', () => {
  test('completes SO -> partial invoice -> issue -> partial/full payments -> expense + receipt -> P&L and enforces Company B isolation', async ({
    page,
    browser,
    request,
  }) => {
    const ownerACollectors = attachRuntimeCollectors(page, { trackForbidden: true });

    const runId = Date.now();
    const password = 'StrongPassword123!';
    const ownerAEmail = `e2e-fin-a-${runId}@example.com`;
    const ownerBEmail = `e2e-fin-b-${runId}@example.com`;
    const sku = `FIN-BOX-${runId}`;

    // 1. Register & verify Company A owner and create Company A workspace
    await registerVerifyAndOnboard(page, {
      name: 'Alice Finance Owner',
      email: ownerAEmail,
      password,
      companyName: `E2E Finance Acme ${runId}`,
    });

    const sessionA = await getSessionContext(page, API_BASE_URL);

    // 2. Create category, stocked product, warehouse, initial stock adjustment, customer, and confirmed SO (4 @ 25.00 = 100.00)
    await page.getByRole('link', { name: 'Categories' }).click();
    await expect(page).toHaveURL(/\/businessflow\/categories/);
    await page.getByRole('button', { name: '+ New Category' }).click();
    await page.getByLabel(/Category name/i).fill('Packaging');
    await page.getByRole('button', { name: 'Create category' }).click();
    await expect(page.getByText('Packaging', { exact: true }).first()).toBeVisible();

    await page.getByRole('link', { name: 'Products & Variants' }).click();
    await expect(page).toHaveURL(/\/businessflow\/products/);
    await page.getByRole('button', { name: '+ New Product' }).click();
    await page.locator('#prod-name').fill('Freight Carton');
    await page.locator('#prod-sku').fill(sku);
    await page.locator('#prod-selling').fill('25.00');
    await page.locator('#prod-cost').fill('10.00');
    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page.getByRole('link', { name: 'Freight Carton' })).toBeVisible();

    await page.getByRole('link', { name: 'Warehouses & Inventory' }).click();
    await expect(page).toHaveURL(/\/businessflow\/inventory/);
    await page.getByRole('button', { name: '+ New Warehouse' }).click();
    await page.getByLabel(/Warehouse name/i).fill('Main Warehouse');
    await page.getByLabel(/Warehouse code/i).fill('WH-MAIN');
    await page.getByRole('button', { name: 'Create warehouse' }).click();

    await page.getByRole('button', { name: '+ Adjust Stock' }).click();
    await page.locator('#adj-warehouse').click();
    await page.getByRole('option', { name: /Main Warehouse/i }).click();
    await page.locator('#adj-variant').click();
    await page.getByRole('option', { name: new RegExp(sku) }).click();
    await page.locator('#adj-qty').fill('10');
    await page.locator('#adj-reason').fill('Initial finance E2E stock');
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(page.getByText('Stock adjustment recorded', { exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Customers' }).click();
    await page.getByRole('button', { name: '+ New Customer' }).click();
    await page.getByLabel(/Customer name/i).fill('Harbor Retail');
    await page.getByRole('button', { name: 'Create customer' }).click();
    await expect(page.getByText('Harbor Retail', { exact: true }).first()).toBeVisible();

    await page.getByRole('link', { name: 'Sales Orders' }).click();
    await page.getByRole('button', { name: '+ New Sales Order' }).click();
    await page.locator('#so-customer').click();
    await page.getByRole('option', { name: 'Harbor Retail' }).click();
    await page.locator('#so-warehouse').click();
    await page.getByRole('option', { name: /Main Warehouse/i }).click();
    await page.locator('#so-var-0').click();
    await page.getByRole('option', { name: new RegExp(sku) }).click();
    await page.locator('#so-qty-0').fill('4');
    await page.getByRole('button', { name: 'Create sales order' }).click();

    await page.getByRole('link', { name: 'View', exact: true }).first().click();
    await expect(page).toHaveURL(/\/businessflow\/sales-orders\/([0-9a-f-]+)/i);

    await page.getByRole('button', { name: 'Confirm Order' }).click();
    await page.getByRole('button', { name: 'Confirm & Reserve' }).click();
    const soStatusCard = getDetailSummaryCard(page, 'Status');
    await expect(soStatusCard.getByText('CONFIRMED', { exact: true })).toBeVisible();

    // 3. Navigate to Sales Order detail -> Create Invoice -> partial-invoice 2 units (50.00) -> issue
    await page.getByRole('link', { name: 'Create Invoice' }).click();
    await expect(page).toHaveURL(/\/finance\/invoices\?salesOrderId=/);

    const invoiceQtyInput = page.getByLabel(new RegExp(`Invoice quantity for ${escapeRegExp(sku)}`));
    await expect(invoiceQtyInput).toBeVisible();
    await invoiceQtyInput.fill('2');
    await page.getByRole('button', { name: 'Create draft invoice' }).click();

    await expect(page).toHaveURL(/\/finance\/invoices\/([0-9a-f-]+)/i);
    const invoiceIdMatch = page.url().match(/\/finance\/invoices\/([0-9a-f-]+)/i);
    expect(invoiceIdMatch).toBeTruthy();
    const invoiceId = invoiceIdMatch![1]!;

    const invStatusCard = getDetailSummaryCard(page, 'Status');
    const invTotalCard = getDetailSummaryCard(page, 'Total Amount');
    const invBalanceCard = getDetailSummaryCard(page, 'Balance Due');

    await expect(invStatusCard.getByText('DRAFT', { exact: true })).toBeVisible();
    await expect(invTotalCard.getByRole('heading', { name: '50.00', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Issue Invoice' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Issue Invoice' }).click();
    await expect(invStatusCard.getByText('ISSUED', { exact: true })).toBeVisible();

    // 4. Record partial payment of 20.00 (BANK_TRANSFER) -> PARTIALLY_PAID, balance 30.00, Void Invoice hidden
    await page.getByRole('button', { name: 'Record Payment' }).first().click();
    await page.locator('#pay-amount').fill('20.00');
    await page.locator('#pay-method').click();
    await page.getByRole('option', { name: 'Bank Transfer' }).click();
    await page.locator('#pay-reference').fill('WIRE-PART-1');
    await page.getByRole('button', { name: 'Record payment' }).click();

    await expect(invStatusCard.getByText('PARTIALLY PAID', { exact: true })).toBeVisible();
    await expect(invBalanceCard.getByRole('heading', { name: '30.00', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Void Invoice' })).toHaveCount(0);

    // 5. Record remaining payment of 30.00 -> PAID, balance 0.00
    await page.getByRole('button', { name: 'Record Payment' }).first().click();
    await page.locator('#pay-amount').fill('30.00');
    await page.locator('#pay-reference').fill('WIRE-FINAL-2');
    await page.getByRole('button', { name: 'Record payment' }).click();

    await expect(invStatusCard.getByText('PAID', { exact: true })).toBeVisible();
    await expect(invBalanceCard.getByRole('heading', { name: '0.00', exact: true })).toBeVisible();

    // 6. Go to /finance/expenses -> create category 'Logistics Fuel' -> create DRAFT expense (15.00) with PNG receipt -> Record
    await page.goto('/finance/expenses');
    await expect(page).toHaveURL(/\/finance\/expenses/);

    await page.getByRole('tab', { name: 'Categories' }).click();
    await page.getByRole('button', { name: 'New Category' }).click();
    await page.locator('#expense-category-name').fill('Logistics Fuel');
    await page.getByRole('button', { name: 'Create category' }).click();
    await expect(page.getByText('Logistics Fuel', { exact: true }).first()).toBeVisible();

    await page.getByRole('tab', { name: 'Expenses' }).click();
    await page.getByRole('button', { name: 'New Expense' }).first().click();
    await page.locator('#expense-category').click();
    await page.getByRole('option', { name: 'Logistics Fuel' }).click();
    await page.locator('#expense-vendor').fill('Metro Fuel');
    await page.locator('#expense-amount').fill('15.00');
    await page.locator('#expense-description').fill('Delivery route fuel refill');
    await page.locator('#expense-receipt').setInputFiles({
      name: 'receipt.png',
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });
    await page.getByRole('button', { name: 'Create expense' }).click();

    const expenseRow = page.getByRole('row', { name: /Metro Fuel/ });
    await expect(expenseRow).toBeVisible();
    await expect(expenseRow.getByText('DRAFT', { exact: true })).toBeVisible();
    await expect(expenseRow.getByRole('button', { name: 'View / Download' })).toBeVisible();

    // Verify receipt upload and presigned download URL work end-to-end against MinIO.
    const expensesListRes = await request.get(`${API_BASE_URL}/finance/expenses?limit=20`, {
      headers: {
        Authorization: `Bearer ${sessionA.token}`,
        'X-Company-Id': sessionA.companyId,
      },
    });
    expect(expensesListRes.ok()).toBe(true);
    const expensesListBody = (await expensesListRes.json()) as {
      data: Array<{ id: string; vendorName: string; receiptFileId: string | null }>;
    };
    const createdExpense = expensesListBody.data.find((item) => item.vendorName === 'Metro Fuel');
    expect(createdExpense).toBeTruthy();
    expect(createdExpense!.receiptFileId).toBeTruthy();
    const expenseId = createdExpense!.id;

    const expenseDetailRes = await request.get(`${API_BASE_URL}/finance/expenses/${expenseId}`, {
      headers: {
        Authorization: `Bearer ${sessionA.token}`,
        'X-Company-Id': sessionA.companyId,
      },
    });
    expect(expenseDetailRes.ok()).toBe(true);
    const expenseDetailBody = (await expenseDetailRes.json()) as {
      data: { receipt: { downloadUrl: string; mimeType: string } | null };
    };
    expect(expenseDetailBody.data.receipt).toBeTruthy();
    expect(expenseDetailBody.data.receipt!.mimeType).toBe('image/png');

    const downloadRes = await request.get(expenseDetailBody.data.receipt!.downloadUrl);
    expect(downloadRes.ok()).toBe(true);
    expect(downloadRes.headers()['content-type']).toContain('image/png');

    await expenseRow.getByRole('button', { name: 'Record' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Record expense' }).click();
    await expect(expenseRow.getByText('RECORDED', { exact: true })).toBeVisible();

    // 7. Go to /finance Overview & P&L and assert exact accrual/cash totals
    await page.goto('/finance');
    await expect(page).toHaveURL(/\/finance$/);

    const totalInvoicedCard = getFinanceKpiCard(page, 'Total Invoiced');
    const totalCollectedCard = getFinanceKpiCard(page, 'Total Collected');
    const recordedExpensesCard = getFinanceKpiCard(page, 'Recorded Expenses');
    const arOutstandingCard = getFinanceKpiCard(page, 'AR Outstanding');
    const accrualProfitCard = getFinanceKpiCard(page, 'Net Operating Profit (Accrual Basis)');
    const cashProfitCard = getFinanceKpiCard(page, 'Net Operating Profit (Cash Basis)');

    await expect(totalInvoicedCard.getByRole('heading', { name: '$50.00', exact: true })).toBeVisible();
    await expect(totalCollectedCard.getByRole('heading', { name: '$50.00', exact: true })).toBeVisible();
    await expect(
      recordedExpensesCard.getByRole('heading', { name: '$15.00', exact: true }),
    ).toBeVisible();
    await expect(arOutstandingCard.getByRole('heading', { name: '$0.00', exact: true })).toBeVisible();
    await expect(accrualProfitCard.getByRole('heading', { name: '$35.00', exact: true })).toBeVisible();
    await expect(cashProfitCard.getByRole('heading', { name: '$35.00', exact: true })).toBeVisible();

    // Confirm Owner A completed with zero runtime/console/403/500 errors
    expect(ownerACollectors.pageErrors).toEqual([]);
    expect(ownerACollectors.consoleErrors).toEqual([]);
    expect(ownerACollectors.unexpectedApiResponses).toEqual([]);

    // 8. Cross-company isolation: Company B sees zero Company A records and gets 404 on direct API calls
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    const ownerBCollectors = attachRuntimeCollectors(pageB, { trackForbidden: false });
    try {
      await registerVerifyAndOnboard(pageB, {
        name: 'Bob Finance Owner',
        email: ownerBEmail,
        password,
        companyName: `E2E Finance Beacon ${runId}`,
      });

      await pageB.goto('/finance/invoices');
      await expect(pageB.getByText('No invoices found')).toBeVisible();
      await expect(pageB.getByText('Harbor Retail')).toHaveCount(0);

      await pageB.goto('/finance/expenses');
      await expect(pageB.getByText('No expenses found')).toBeVisible();
      await expect(pageB.getByText('Metro Fuel')).toHaveCount(0);

      const sessionB = await getSessionContext(pageB, API_BASE_URL);

      const crossTenantResults = await pageB.evaluate(
        async ({ apiUrl, tokenB, companyBId, companyAId, targetInvoiceId, targetExpenseId }) => {
          const invoiceRes = await fetch(`${apiUrl}/finance/invoices/${targetInvoiceId}`, {
            headers: {
              Authorization: `Bearer ${tokenB}`,
              'X-Company-Id': companyBId,
            },
            credentials: 'include',
          });

          const expenseRes = await fetch(`${apiUrl}/finance/expenses/${targetExpenseId}`, {
            headers: {
              Authorization: `Bearer ${tokenB}`,
              'X-Company-Id': companyBId,
            },
            credentials: 'include',
          });

          const spoofedTenantRes = await fetch(`${apiUrl}/finance/dashboard`, {
            headers: {
              Authorization: `Bearer ${tokenB}`,
              'X-Company-Id': companyAId,
            },
            credentials: 'include',
          });

          return {
            invoiceStatus: invoiceRes.status,
            expenseStatus: expenseRes.status,
            spoofedTenantStatus: spoofedTenantRes.status,
          };
        },
        {
          apiUrl: API_BASE_URL,
          tokenB: sessionB.token,
          companyBId: sessionB.companyId,
          companyAId: sessionA.companyId,
          targetInvoiceId: invoiceId,
          targetExpenseId: expenseId,
        },
      );

      expect(crossTenantResults.invoiceStatus).toBe(404);
      expect(crossTenantResults.expenseStatus).toBe(404);
      expect(crossTenantResults.spoofedTenantStatus).toBe(403);
      expect(ownerBCollectors.pageErrors).toEqual([]);
      expect(ownerBCollectors.unexpectedApiResponses).toEqual([]);
    } finally {
      await contextB.close();
    }
  });
});
