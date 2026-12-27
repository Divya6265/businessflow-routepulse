import { expect, test, type Page } from '@playwright/test';
import { extractTokenFromEmail, waitForMailpitMessage } from '../helpers/mailpit';

const API_BASE_URL = (
  process.env.E2E_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4100/api/v1'
).replace(/\/+$/, '');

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

test.describe('Phase 3 RoutePulse End-to-End & Sales-to-Delivery Sync', () => {
  test('completes full MVP journey from Sales Order to Delivery + POD to SO DELIVERED and enforces Company B isolation', async ({
    page,
    browser,
  }) => {
    const runId = Date.now();
    const password = 'StrongPassword123!';
    const ownerAEmail = `e2e-rp-a-${runId}@example.com`;
    const ownerBEmail = `e2e-rp-b-${runId}@example.com`;
    const sku = `BOX-STD-${runId}`;

    // 1. Register & verify User A, create Company A
    await registerVerifyAndOnboard(page, {
      name: 'Alice Owner',
      email: ownerAEmail,
      password,
      companyName: `E2E RP Acme ${runId}`,
    });

    // 2. Create Category
    await page.getByRole('link', { name: 'Categories' }).click();
    await expect(page).toHaveURL(/\/businessflow\/categories/);
    await page.getByRole('button', { name: '+ New Category' }).click();
    await page.getByLabel(/Category name/i).fill('Packaging');
    await page.getByRole('button', { name: 'Create category' }).click();
    await expect(page.getByText('Packaging', { exact: true }).first()).toBeVisible();

    // 3. Create simple Product (hasVariants = false)
    await page.getByRole('link', { name: 'Products & Variants' }).click();
    await expect(page).toHaveURL(/\/businessflow\/products/);
    await page.getByRole('button', { name: '+ New Product' }).click();
    await page.locator('#prod-name').fill('Shipping Carton');
    await page.locator('#prod-sku').fill(sku);
    await page.locator('#prod-selling').fill('15.00');
    await page.locator('#prod-cost').fill('7.50');
    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page.getByRole('link', { name: 'Shipping Carton' })).toBeVisible();

    // 4. Create Warehouse & adjust stock (onHand = 10)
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
    await page.locator('#adj-reason').fill('Initial delivery stock');
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(page.getByText('Stock adjustment recorded', { exact: true })).toBeVisible();

    // 5. Create Customer & Sales Order (qty = 4), then confirm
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
    const salesOrderUrl = page.url();

    await page.getByRole('button', { name: 'Confirm Order' }).click();
    await page.getByRole('button', { name: 'Confirm & Reserve' }).click();
    const soStatusCard = page.getByText('Status', { exact: true }).locator('..');
    await expect(soStatusCard.getByText('CONFIRMED', { exact: true })).toBeVisible();

    // 6. Navigate to /routepulse/fleet, create Driver and Vehicle
    await page.getByRole('link', { name: 'Drivers & Vehicles' }).click();
    await expect(page).toHaveURL(/\/routepulse\/fleet/);

    await page.getByRole('button', { name: '+ New Driver' }).first().click();
    await page.locator('#driver-name').fill('Alex Rivera');
    await page.locator('#driver-license').fill(`DL-${runId}`);
    await page.getByRole('button', { name: 'Create driver' }).click();
    await expect(page.getByText('Driver created', { exact: true })).toBeVisible();
    await expect(page.getByText('Alex Rivera', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: '+ New Vehicle' }).first().click();
    await page.locator('#vehicle-registration').fill(`VAN-${String(runId).slice(-5)}`);
    await page.locator('#vehicle-type').fill('Delivery Van');
    await page.locator('#vehicle-capacity').fill('1000 kg');
    await page.getByRole('button', { name: 'Create vehicle' }).click();
    await expect(page.getByText('Vehicle created', { exact: true })).toBeVisible();

    // 7. Navigate back to Sales Order detail, click "Create Delivery", allocate qty = 4
    await page.goto(salesOrderUrl);
    await page.getByRole('link', { name: 'Create Delivery' }).click();
    await expect(page).toHaveURL(/\/routepulse\/deliveries\?salesOrderId=/);

    const qtyInput = page.getByLabel(new RegExp(`Delivery quantity for ${sku}`));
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

    // 8. Assign Driver & Vehicle (ASSIGNED)
    await page.getByRole('button', { name: 'Assign' }).click();
    await page.locator('#assign-driver').click();
    await page.getByRole('option', { name: /Alex Rivera/i }).click();
    await page.locator('#assign-vehicle').click();
    await page.getByRole('option', { name: new RegExp(`VAN-${String(runId).slice(-5)}`) }).click();
    await page.getByRole('button', { name: 'Save Assignment' }).click();
    await expect(deliveryStatusCard.getByText('ASSIGNED', { exact: true })).toBeVisible();

    // 9. Start Delivery (IN_TRANSIT)
    await page.getByRole('button', { name: 'Start Delivery' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Start Delivery' })
      .click();
    await expect(deliveryStatusCard.getByText('IN TRANSIT', { exact: true })).toBeVisible();

    // 10. Complete Delivery with receivedBy + deliveredAt (DELIVERED)
    await page.getByRole('button', { name: 'Complete + POD' }).click();
    const now = new Date();
    const localDateTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    await page.locator('#complete-delivered-at').fill(localDateTime);
    await page.locator('#complete-received-by').fill('Jamie Lee');
    await page.getByRole('button', { name: 'Complete Delivery' }).click();
    await expect(deliveryStatusCard.getByText('DELIVERED', { exact: true })).toBeVisible();
    await expect(page.getByText('Jamie Lee', { exact: true }).first()).toBeVisible();

    // 11. Navigate back to Sales Order detail and poll briefly for pg-boss outbox sync -> DELIVERED
    await page.goto(salesOrderUrl, { waitUntil: 'networkidle' });
    await expect(async () => {
      const statusCard = page.getByText('Status', { exact: true }).locator('..');
      const isDelivered = await statusCard
        .getByText('DELIVERED', { exact: true })
        .isVisible()
        .catch(() => false);
      if (!isDelivered) {
        await page.reload({ waitUntil: 'networkidle' });
      }
      await expect(statusCard.getByText('DELIVERED', { exact: true })).toBeVisible({
        timeout: 5_000,
      });
    }).toPass({
      timeout: 30_000,
      intervals: [1_000, 1_500, 2_000],
    });

    // 12. Verify Company B cannot access Company A's delivery ID via API (404)
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    try {
      await registerVerifyAndOnboard(pageB, {
        name: 'Bob Owner',
        email: ownerBEmail,
        password,
        companyName: `E2E RP Beacon ${runId}`,
      });

      const crossTenantStatus = await pageB.evaluate(
        async ({ apiUrl, targetDeliveryId }) => {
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
            data: { activeCompanyId?: string; memberships: Array<{ companyId: string }> };
          };
          const companyBId =
            meBody.data.activeCompanyId ?? meBody.data.memberships[0]?.companyId ?? '';

          const res = await fetch(`${apiUrl}/routepulse/deliveries/${targetDeliveryId}`, {
            headers: {
              Authorization: `Bearer ${token}`,
              'X-Company-Id': companyBId,
            },
            credentials: 'include',
          });
          return res.status;
        },
        { apiUrl: API_BASE_URL, targetDeliveryId: deliveryId },
      );

      expect(crossTenantStatus).toBe(404);
    } finally {
      await contextB.close();
    }
  });
});
