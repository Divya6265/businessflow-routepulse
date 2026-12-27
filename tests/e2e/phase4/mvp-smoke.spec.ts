import { expect, test, type Locator, type Page } from '@playwright/test';
import { extractTokenFromEmail, waitForMailpitMessage } from '../helpers/mailpit';

const API_BASE_URL = (
  process.env.E2E_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4100/api/v1'
).replace(/\/+$/, '');

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getKpiCard(page: Page, sectionName: string, kpiLabel: string): Locator {
  const section = page.getByRole('region', { name: sectionName });
  return section
    .locator('p')
    .filter({ hasText: new RegExp(`^${escapeRegExp(kpiLabel)}$`) })
    .first()
    .locator('../..');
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

test.describe('Phase 4 Full MVP Smoke Suite', () => {
  test('verifies full BusinessFlow + RoutePulse MVP journey, live dashboard KPIs, theme/mobile layout, and Company B isolation', async ({
    page,
    browser,
  }) => {
    const ownerACollectors = attachRuntimeCollectors(page, { trackForbidden: true });

    const runId = Date.now();
    const password = 'StrongPassword123!';
    const ownerAEmail = `e2e-mvp-a-${runId}@example.com`;
    const ownerBEmail = `e2e-mvp-b-${runId}@example.com`;
    const skuV1 = `BOX-V1-${runId}`;
    const skuV2 = `BOX-V2-${runId}`;
    const vehicleReg = `VAN-${String(runId).slice(-5)}`;

    // 1. Register & verify Owner A via Mailpit, create Company A, land on /dashboard
    await registerVerifyAndOnboard(page, {
      name: 'Alice MVP Owner',
      email: ownerAEmail,
      password,
      companyName: `E2E MVP Acme ${runId}`,
    });

    await expect(page.getByText(/Phase 3/i)).toHaveCount(0);
    await expect(page.getByText(/Scheduled in Phase 3/i)).toHaveCount(0);

    // Assert initial empty dashboard KPIs render cleanly without errors
    const initActiveProducts = getKpiCard(page, 'BusinessFlow KPIs', 'Active Products');
    const initTotalDeliveries = getKpiCard(page, 'RoutePulse KPIs', 'Total Deliveries');
    const initCompletionRate = getKpiCard(page, 'RoutePulse KPIs', 'Completion Rate');

    await expect(initActiveProducts.getByRole('heading', { name: '0', exact: true })).toBeVisible();
    await expect(
      initTotalDeliveries.getByRole('heading', { name: '0', exact: true }),
    ).toBeVisible();
    await expect(initCompletionRate.getByRole('heading', { name: '—', exact: true })).toBeVisible();

    const sessionA = await getSessionContext(page, API_BASE_URL);

    // 2. Create Category
    await page.getByRole('link', { name: 'Categories' }).click();
    await expect(page).toHaveURL(/\/businessflow\/categories/);
    await page.getByRole('button', { name: '+ New Category' }).click();
    await page.getByLabel(/Category name/i).fill('Packaging');
    await page.getByRole('button', { name: 'Create category' }).click();
    await expect(page.getByText('Packaging', { exact: true }).first()).toBeVisible();

    // 3. Create Product with 2 variants (V1 default initially, V2 non-default), then switch default to V2
    await page.getByRole('link', { name: 'Products & Variants' }).click();
    await expect(page).toHaveURL(/\/businessflow\/products/);
    await page.getByRole('button', { name: '+ New Product' }).click();
    await page.locator('#prod-name').fill('Shipping Carton');
    await page.getByLabel(/This product has multiple variants/i).check();

    await page.locator('#var-name-0').fill('Standard');
    await page.locator('#var-sku-0').fill(skuV1);
    await page.locator('#var-sell-0').fill('12.00');
    await page.locator('#var-cost-0').fill('5.00');

    await page.getByRole('button', { name: '+ Add Variant' }).click();
    await page.locator('#var-name-1').fill('Reinforced');
    await page.locator('#var-sku-1').fill(skuV2);
    await page.locator('#var-sell-1').fill('15.00');
    await page.locator('#var-cost-1').fill('7.50');

    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page.getByRole('link', { name: 'Shipping Carton' })).toBeVisible();

    await page.getByRole('link', { name: 'Shipping Carton' }).click();
    await expect(page).toHaveURL(/\/businessflow\/products\/([0-9a-f-]+)/i);

    const v1Row = page.getByRole('row', { name: new RegExp(skuV1) });
    const v2Row = page.getByRole('row', { name: new RegExp(skuV2) });
    await expect(v1Row.getByText('Default', { exact: true })).toBeVisible();
    await expect(v2Row.getByRole('button', { name: 'Set as Default' })).toBeVisible();

    await v2Row.getByRole('button', { name: 'Set as Default' }).click();
    await expect(page.getByText('Default variant updated', { exact: true })).toBeVisible();
    await expect(v2Row.getByText('Default', { exact: true })).toBeVisible();
    await expect(v1Row.getByText('Default', { exact: true })).toHaveCount(0);

    // 4. Create Warehouse & record stock adjustment (onHand = 10 on V2)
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
    await page.getByRole('option', { name: new RegExp(skuV2) }).click();
    await page.locator('#adj-qty').fill('10');
    await page.locator('#adj-reason').fill('Initial MVP smoke stock');
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(page.getByText('Stock adjustment recorded', { exact: true })).toBeVisible();

    // 5. Create Customer, create Sales Order (qty = 4 of V2), and confirm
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
    await page.getByRole('option', { name: new RegExp(skuV2) }).click();
    await page.locator('#so-qty-0').fill('4');
    await page.getByRole('button', { name: 'Create sales order' }).click();

    await page.getByRole('link', { name: 'View', exact: true }).first().click();
    await expect(page).toHaveURL(/\/businessflow\/sales-orders\/([0-9a-f-]+)/i);
    const salesOrderUrl = page.url();

    await page.getByRole('button', { name: 'Confirm Order' }).click();
    await page.getByRole('button', { name: 'Confirm & Reserve' }).click();
    const soStatusCard = page.getByText('Status', { exact: true }).locator('..');
    await expect(soStatusCard.getByText('CONFIRMED', { exact: true })).toBeVisible();

    // 6. Create Driver and Vehicle in /routepulse/fleet
    await page.getByRole('link', { name: 'Drivers & Vehicles' }).click();
    await expect(page).toHaveURL(/\/routepulse\/fleet/);

    await page.getByRole('button', { name: '+ New Driver' }).first().click();
    await page.locator('#driver-name').fill('Alex Rivera');
    await page.locator('#driver-license').fill(`DL-${runId}`);
    await page.getByRole('button', { name: 'Create driver' }).click();
    await expect(page.getByText('Driver created', { exact: true })).toBeVisible();
    await expect(page.getByText('Alex Rivera', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: '+ New Vehicle' }).first().click();
    await page.locator('#vehicle-registration').fill(vehicleReg);
    await page.locator('#vehicle-type').fill('Delivery Van');
    await page.locator('#vehicle-capacity').fill('1000 kg');
    await page.getByRole('button', { name: 'Create vehicle' }).click();
    await expect(page.getByText('Vehicle created', { exact: true })).toBeVisible();

    // 7. Create Delivery (qty = 4) from Sales Order detail, assign, start, and complete with POD
    await page.goto(salesOrderUrl);
    await page.getByRole('link', { name: 'Create Delivery' }).click();
    await expect(page).toHaveURL(/\/routepulse\/deliveries\?salesOrderId=/);

    const qtyInput = page.getByLabel(new RegExp(`Delivery quantity for ${skuV2}`));
    await expect(qtyInput).toBeVisible();
    await qtyInput.fill('4');
    await page.getByRole('button', { name: 'Create Delivery' }).click();
    await expect(page.getByText(/Delivery .* created/).first()).toBeVisible();

    await page.getByRole('link', { name: 'View', exact: true }).first().click();
    await expect(page).toHaveURL(/\/routepulse\/deliveries\/([0-9a-f-]+)/i);
    const deliveryIdMatch = page.url().match(/\/routepulse\/deliveries\/([0-9a-f-]+)/i);
    expect(deliveryIdMatch).toBeTruthy();
    const deliveryId = deliveryIdMatch![1]!;

    const deliveryStatusCard = page.getByText('Status', { exact: true }).locator('..');
    await expect(deliveryStatusCard.getByText('PENDING', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Assign' }).click();
    await page.locator('#assign-driver').click();
    await page.getByRole('option', { name: /Alex Rivera/i }).click();
    await page.locator('#assign-vehicle').click();
    await page.getByRole('option', { name: new RegExp(vehicleReg) }).click();
    await page.getByRole('button', { name: 'Save Assignment' }).click();
    await expect(deliveryStatusCard.getByText('ASSIGNED', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Start Delivery' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Start Delivery' }).click();
    await expect(deliveryStatusCard.getByText('IN TRANSIT', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Complete + POD' }).click();
    const now = new Date();
    const localDateTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    await page.locator('#complete-delivered-at').fill(localDateTime);
    await page.locator('#complete-received-by').fill('Jamie Lee');
    await page.getByRole('button', { name: 'Complete Delivery' }).click();
    await expect(deliveryStatusCard.getByText('DELIVERED', { exact: true })).toBeVisible();
    await expect(page.getByText('Jamie Lee', { exact: true }).first()).toBeVisible();

    // 8. Poll Sales Order detail until pg-boss outbox sync updates badge to DELIVERED
    await page.goto(salesOrderUrl, { waitUntil: 'networkidle' });
    await expect
      .poll(
        async () => {
          const statusCard = page.getByText('Status', { exact: true }).locator('..');
          await statusCard.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
          if (await statusCard.getByText('DELIVERED', { exact: true }).isVisible()) {
            return true;
          }
          await page.reload({ waitUntil: 'networkidle' });
          await statusCard.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => undefined);
          return statusCard.getByText('DELIVERED', { exact: true }).isVisible();
        },
        {
          timeout: 30_000,
          intervals: [1_000, 1_500, 2_000],
        },
      )
      .toBe(true);

    // 9. Navigate back to /dashboard and assert live KPIs reflect exact MVP state
    // Remaining stock after dispatch: 10 - 4 = 6 units of V2 at cost $7.50 => $45.00
    await page.goto('/dashboard');

    const activeProductsCard = getKpiCard(page, 'BusinessFlow KPIs', 'Active Products');
    const inventoryValueCard = getKpiCard(page, 'BusinessFlow KPIs', 'Inventory Value');
    const confirmedSalesCard = getKpiCard(page, 'BusinessFlow KPIs', 'Confirmed Sales Value');
    const bfSection = page.getByRole('region', { name: 'BusinessFlow KPIs' });

    await expect(activeProductsCard.getByRole('heading', { name: '1', exact: true })).toBeVisible();
    await expect(
      inventoryValueCard.getByRole('heading', { name: '$45.00', exact: true }),
    ).toBeVisible();
    await expect(inventoryValueCard.getByText('6 on hand · 0 reserved')).toBeVisible();
    await expect(
      confirmedSalesCard.getByRole('heading', { name: '$60.00', exact: true }),
    ).toBeVisible();
    await expect(bfSection.getByText('DELIVERED', { exact: true })).toBeVisible();

    const bfApiSummary = await page.evaluate(
      async ({ apiUrl, token, companyId }) => {
        const res = await fetch(`${apiUrl}/businessflow/dashboard`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Company-Id': companyId,
          },
          credentials: 'include',
        });
        if (!res.ok) {
          throw new Error(`Expected /businessflow/dashboard 200, received ${res.status}`);
        }
        const body = (await res.json()) as {
          data: {
            activeProducts: number;
            totalOnHandUnits: number;
            totalReservedUnits: number;
            inventoryValue: string;
            salesByStatus: { DELIVERED: number };
          };
        };
        return body.data;
      },
      { apiUrl: API_BASE_URL, token: sessionA.token, companyId: sessionA.companyId },
    );

    expect(bfApiSummary.activeProducts).toBe(1);
    expect(bfApiSummary.totalOnHandUnits).toBe(6);
    expect(bfApiSummary.totalReservedUnits).toBe(0);
    expect(bfApiSummary.inventoryValue).toBe('45.00');
    expect(bfApiSummary.salesByStatus.DELIVERED).toBe(1);

    const totalDeliveriesCard = getKpiCard(page, 'RoutePulse KPIs', 'Total Deliveries');
    const completionRateCard = getKpiCard(page, 'RoutePulse KPIs', 'Completion Rate');
    const rpSection = page.getByRole('region', { name: 'RoutePulse KPIs' });

    await expect(
      totalDeliveriesCard.getByRole('heading', { name: '1', exact: true }),
    ).toBeVisible();
    await expect(
      completionRateCard.getByRole('heading', { name: '100%', exact: true }),
    ).toBeVisible();
    await expect(rpSection.getByText('No deliveries need action', { exact: true })).toBeVisible();

    // 10. Verify light/dark theme toggle and mobile viewport (390x844) without horizontal overflow
    const initialIsDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    await page.getByRole('button', { name: /Switch to (dark|light) mode/i }).click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(!initialIsDark);
    await page.getByRole('button', { name: /Switch to (dark|light) mode/i }).click();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(initialIsDark);

    await page.setViewportSize({ width: 390, height: 844 });
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Confirm Owner A completed with zero runtime/console/403/500 errors
    expect(ownerACollectors.pageErrors).toEqual([]);
    expect(ownerACollectors.consoleErrors).toEqual([]);
    expect(ownerACollectors.unexpectedApiResponses).toEqual([]);

    // 11. Second isolated browser context: Company B sees strictly zero data and cannot access Company A
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    const ownerBCollectors = attachRuntimeCollectors(pageB, { trackForbidden: false });
    try {
      await registerVerifyAndOnboard(pageB, {
        name: 'Bob MVP Owner',
        email: ownerBEmail,
        password,
        companyName: `E2E MVP Beacon ${runId}`,
      });

      const bActiveProducts = getKpiCard(pageB, 'BusinessFlow KPIs', 'Active Products');
      const bTotalDeliveries = getKpiCard(pageB, 'RoutePulse KPIs', 'Total Deliveries');
      const bCompletionRate = getKpiCard(pageB, 'RoutePulse KPIs', 'Completion Rate');

      await expect(bActiveProducts.getByRole('heading', { name: '0', exact: true })).toBeVisible();
      await expect(bTotalDeliveries.getByRole('heading', { name: '0', exact: true })).toBeVisible();
      await expect(bCompletionRate.getByRole('heading', { name: '—', exact: true })).toBeVisible();
      await expect(pageB.getByText('Harbor Retail')).toHaveCount(0);
      await expect(pageB.getByText('Shipping Carton')).toHaveCount(0);

      const sessionB = await getSessionContext(pageB, API_BASE_URL);

      const crossTenantResults = await pageB.evaluate(
        async ({ apiUrl, tokenB, companyBId, companyAId, targetDeliveryId }) => {
          const readCompanyADeliveryRes = await fetch(
            `${apiUrl}/routepulse/deliveries/${targetDeliveryId}`,
            {
              headers: {
                Authorization: `Bearer ${tokenB}`,
                'X-Company-Id': companyBId,
              },
              credentials: 'include',
            },
          );

          const spoofedTenantRes = await fetch(`${apiUrl}/businessflow/dashboard`, {
            headers: {
              Authorization: `Bearer ${tokenB}`,
              'X-Company-Id': companyAId,
            },
            credentials: 'include',
          });

          return {
            readCompanyADeliveryStatus: readCompanyADeliveryRes.status,
            spoofedTenantStatus: spoofedTenantRes.status,
          };
        },
        {
          apiUrl: API_BASE_URL,
          tokenB: sessionB.token,
          companyBId: sessionB.companyId,
          companyAId: sessionA.companyId,
          targetDeliveryId: deliveryId,
        },
      );

      expect(crossTenantResults.readCompanyADeliveryStatus).toBe(404);
      expect(crossTenantResults.spoofedTenantStatus).toBe(403);
      expect(ownerBCollectors.pageErrors).toEqual([]);
      expect(ownerBCollectors.unexpectedApiResponses).toEqual([]);
    } finally {
      await contextB.close();
    }
  });
});
