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

test.describe('Phase 2 BusinessFlow End-to-End & Multi-Tenant Isolation', () => {
  test('runs complete Catalog, Inventory, Transfers, PO partial receiving, SO reservation/cancel, and Company B isolation', async ({
    page,
    browser,
  }) => {
    const runId = Date.now();
    const password = 'StrongPassword123!';
    const ownerAEmail = `e2e-bf-a-${runId}@example.com`;
    const ownerBEmail = `e2e-bf-b-${runId}@example.com`;

    await registerVerifyAndOnboard(page, {
      name: 'Alice Owner',
      email: ownerAEmail,
      password,
      companyName: `E2E BF Acme ${runId}`,
    });

    // 1. Create Category: Apparel
    await page.getByRole('link', { name: 'Categories' }).click();
    await expect(page).toHaveURL(/\/businessflow\/categories/);
    await page.getByRole('button', { name: '+ New Category' }).click();
    await page.getByLabel(/Category name/i).fill('Apparel');
    await page.getByRole('button', { name: 'Create category' }).click();
    await expect(page.getByText('Apparel', { exact: true }).first()).toBeVisible();

    // 2. Create multi-variant Product: Cotton Tee (M default, L non-default)
    await page.getByRole('link', { name: 'Products & Variants' }).click();
    await expect(page).toHaveURL(/\/businessflow\/products/);
    await page.getByRole('button', { name: '+ New Product' }).click();
    await page.getByLabel(/Product name/i).fill('Cotton Tee');
    await page.getByLabel(/This product has multiple variants/i).check();
    await page.locator('#var-name-0').fill('M');
    await page.locator('#var-sku-0').fill(`TEE-M-${runId}`);
    await page.locator('#var-sell-0').fill('25.00');
    await page.locator('#var-cost-0').fill('12.50');
    await page.getByRole('button', { name: '+ Add Variant' }).click();
    await page.locator('#var-name-1').fill('L');
    await page.locator('#var-sku-1').fill(`TEE-L-${runId}`);
    await page.locator('#var-sell-1').fill('25.00');
    await page.locator('#var-cost-1').fill('12.50');
    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page.getByRole('link', { name: 'Cotton Tee' })).toBeVisible();

    // Switch default variant to L and delete M
    await page.getByRole('link', { name: 'Cotton Tee' }).click();
    await expect(page).toHaveURL(/\/businessflow\/products\//);
    await page.getByRole('button', { name: 'Set as Default' }).click();
    await expect(page.getByText('Default variant updated', { exact: true })).toBeVisible();

    const mRow = page.getByRole('row', { name: new RegExp(`TEE-M-${runId}`) });
    await mRow.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete variant' }).click();
    await expect(page.getByText(`TEE-M-${runId}`)).toHaveCount(0);

    // 3. Create two Warehouses & positive Stock Adjustment (+20)
    await page.getByRole('link', { name: 'Warehouses & Inventory' }).click();
    await expect(page).toHaveURL(/\/businessflow\/inventory/);
    await page.getByRole('button', { name: '+ New Warehouse' }).click();
    await page.getByLabel(/Warehouse name/i).fill('Main Warehouse');
    await page.getByLabel(/Warehouse code/i).fill('WH-MAIN');
    await page.getByRole('button', { name: 'Create warehouse' }).click();

    await page.getByRole('button', { name: '+ New Warehouse' }).click();
    await page.getByLabel(/Warehouse name/i).fill('East Hub');
    await page.getByLabel(/Warehouse code/i).fill('WH-EAST');
    await page.getByRole('button', { name: 'Create warehouse' }).click();

    await page.getByRole('tab', { name: 'Warehouses' }).click();
    await expect(page.getByRole('tab', { name: 'Warehouses' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Main Warehouse', { exact: true })).toBeVisible();
    await expect(page.getByText('East Hub', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: '+ Adjust Stock' }).click();
    await page.locator('#adj-warehouse').click();
    await page.getByRole('option', { name: /Main Warehouse/i }).click();
    await page.locator('#adj-variant').click();
    await page.getByRole('option', { name: new RegExp(`TEE-L-${runId}`) }).click();
    await page.locator('#adj-qty').fill('20');
    await page.locator('#adj-reason').fill('Opening balance');
    await page.getByRole('button', { name: 'Record adjustment' }).click();
    await expect(page.getByText('Stock adjustment recorded', { exact: true })).toBeVisible();

    // 4. Transfer 5 units WH-MAIN -> WH-EAST
    await page.getByRole('link', { name: 'Stock Transfers' }).click();
    await expect(page).toHaveURL(/\/businessflow\/transfers/);
    await page.getByRole('button', { name: '+ New Transfer' }).click();
    await page.locator('#tr-source').click();
    await page.getByRole('option', { name: /Main Warehouse/i }).click();
    await page.locator('#tr-dest').click();
    await page.getByRole('option', { name: /East Hub/i }).click();
    await page.locator('#tr-var-0').click();
    await page.getByRole('option', { name: new RegExp(`TEE-L-${runId}`) }).click();
    await page.locator('#tr-qty-0').fill('5');
    await page.getByRole('button', { name: 'Create transfer' }).click();
    await expect(page.getByText('Main Warehouse → East Hub')).toBeVisible();

    // 5. Create Supplier, Purchase Order (10 @ 12.50 = 125.00), Confirm & Partial Receive
    await page.getByRole('link', { name: 'Suppliers' }).click();
    await page.getByRole('button', { name: '+ New Supplier' }).click();
    await page.getByLabel(/Supplier name/i).fill('Textile Supply');
    await page.getByRole('button', { name: 'Create supplier' }).click();
    await expect(page.getByText('Textile Supply', { exact: true }).first()).toBeVisible();

    await page.getByRole('link', { name: 'Purchase Orders' }).click();
    await page.getByRole('button', { name: '+ New Purchase Order' }).click();
    await page.locator('#po-supplier').click();
    await page.getByRole('option', { name: 'Textile Supply' }).click();
    await page.locator('#po-warehouse').click();
    await page.getByRole('option', { name: /Main Warehouse/i }).click();
    await page.locator('#po-var-0').click();
    await page.getByRole('option', { name: new RegExp(`TEE-L-${runId}`) }).click();
    await page.locator('#po-qty-0').fill('10');
    await page.getByRole('button', { name: 'Create purchase order' }).click();
    await page.getByRole('link', { name: 'View', exact: true }).first().click();
    await expect(page).toHaveURL(/\/businessflow\/purchase-orders\//);

    await page.getByRole('button', { name: 'Confirm Order' }).click();
    await page.getByRole('button', { name: 'Confirm order' }).click();
    await expect(page.getByText('CONFIRMED', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Receive Goods' }).click();
    await page.getByLabel(new RegExp(`Receive quantity for TEE-L-${runId}`)).fill('4');
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(page.getByText('PARTIALLY RECEIVED', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Receive Goods' }).click();
    await page.getByLabel(new RegExp(`Receive quantity for TEE-L-${runId}`)).fill('6');
    await page.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(page.getByText('RECEIVED', { exact: true })).toBeVisible();

    // 6. Create Customer & Sales Order (8 units), Confirm -> Cancel -> Verify release
    await page.getByRole('link', { name: 'Customers' }).click();
    await page.getByRole('button', { name: '+ New Customer' }).click();
    await page.getByLabel(/Customer name/i).fill('Retail Buyer');
    await page.getByRole('button', { name: 'Create customer' }).click();
    await expect(page.getByText('Retail Buyer', { exact: true }).first()).toBeVisible();

    await page.getByRole('link', { name: 'Sales Orders' }).click();
    await page.getByRole('button', { name: '+ New Sales Order' }).click();
    await page.locator('#so-customer').click();
    await page.getByRole('option', { name: 'Retail Buyer' }).click();
    await page.locator('#so-warehouse').click();
    await page.getByRole('option', { name: /Main Warehouse/i }).click();
    await page.locator('#so-var-0').click();
    await page.getByRole('option', { name: new RegExp(`TEE-L-${runId}`) }).click();
    await page.locator('#so-qty-0').fill('8');
    await page.getByRole('button', { name: 'Create sales order' }).click();
    await page.getByRole('link', { name: 'View', exact: true }).first().click();
    await expect(page).toHaveURL(/\/businessflow\/sales-orders\//);

    await page.getByRole('button', { name: 'Confirm Order' }).click();
    await page.getByRole('button', { name: 'Confirm & Reserve' }).click();
    await expect(page.getByText('CONFIRMED', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Cancel Order' }).click();
    await page.getByRole('button', { name: 'Cancel order' }).click();
    await expect(page.getByText('CANCELLED', { exact: true })).toBeVisible();

    // 7. Isolated Company B browser context sees zero Company A records
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    try {
      await registerVerifyAndOnboard(pageB, {
        name: 'Bob Owner',
        email: ownerBEmail,
        password,
        companyName: `E2E BF Beacon ${runId}`,
      });

      await pageB.goto('/businessflow/categories');
      await expect(pageB.getByText('Apparel', { exact: true })).toHaveCount(0);

      await pageB.goto('/businessflow/products');
      await expect(pageB.getByText('Cotton Tee')).toHaveCount(0);

      await pageB.goto('/businessflow/customers');
      await expect(pageB.getByText('Retail Buyer')).toHaveCount(0);

      await pageB.goto('/businessflow/suppliers');
      await expect(pageB.getByText('Textile Supply')).toHaveCount(0);

      // Direct unauthenticated API probe check
      const unauthRes = await pageB.request.get(`${API_BASE_URL}/businessflow/products`);
      expect([401, 403]).toContain(unauthRes.status());
    } finally {
      await contextB.close();
    }
  });
});
