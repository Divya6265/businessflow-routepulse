import * as React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateOrderHeaderTotals, formatMoneyDisplay } from '@workspace/shared';
import { clearClientSession } from '../lib/api-client';
import { AppProviders } from '../providers/auth-provider';
import ProductDetailPage from '../app/(app)/businessflow/products/[id]/page';
import InventoryPage from '../app/(app)/businessflow/inventory/page';
import PurchaseOrderDetailPage from '../app/(app)/businessflow/purchase-orders/[id]/page';
import SalesOrderDetailPage from '../app/(app)/businessflow/sales-orders/[id]/page';
import { CreateTransferDialog } from '../modules/businessflow/inventory/create-transfer-dialog';

let mockRouteId = 'prod-1';
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: mockRouteId }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/businessflow/products/prod-1',
}));

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const ALL_BF_PERMS = [
  'products.category.view',
  'products.product.view',
  'products.product.create',
  'products.product.update',
  'products.product.delete',
  'inventory.warehouse.view',
  'inventory.warehouse.create',
  'inventory.warehouse.update',
  'inventory.warehouse.delete',
  'inventory.stock.view',
  'inventory.stock.adjust',
  'inventory.stock.transfer',
  'customers.customer.view',
  'suppliers.supplier.view',
  'purchases.order.view',
  'purchases.order.create',
  'purchases.order.update',
  'purchases.order.approve',
  'purchases.order.receive',
  'purchases.order.cancel',
  'sales.order.view',
  'sales.order.create',
  'sales.order.update',
  'sales.order.approve',
  'sales.order.cancel',
];

function makeMe(permissions: string[]) {
  return {
    user: {
      id: 'user-1',
      name: 'Alice Owner',
      email: 'owner@acme.local',
      status: 'ACTIVE',
      emailVerifiedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    activeCompanyId: 'comp-a',
    memberships: [
      {
        membershipId: 'mem-1',
        companyId: 'comp-a',
        companyName: 'Acme Commerce',
        companySlug: 'acme-commerce',
        companyStatus: 'ACTIVE',
        membershipStatus: 'ACTIVE',
        roles: [{ id: 'role-owner', name: 'Owner', slug: 'owner' }],
      },
    ],
    permissions,
  };
}

const META = { page: 1, limit: 20, total: 1, totalPages: 1 };

describe('BusinessFlow UI Workflows & Idempotency-Key Stability (RTL)', () => {
  beforeAll(() => {
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
    }
    if (!Element.prototype.setPointerCapture) {
      Element.prototype.setPointerCapture = () => undefined;
    }
    if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => undefined;
    }
    if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = () => undefined;
    }
  });

  beforeEach(() => {
    clearClientSession();
    document.documentElement.classList.remove('dark');
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('computes exact decimal order totals without floating-point drift (19.99 * 3 - 5.00 + 2.48 = 57.45)', () => {
    const totals = calculateOrderHeaderTotals([
      {
        quantity: 3,
        unitAmount: '19.99',
        discountAmount: '5.00',
        taxAmount: '2.48',
      },
    ]);
    expect(totals.subtotal).toBe('59.97');
    expect(totals.discountAmount).toBe('5.00');
    expect(totals.taxAmount).toBe('2.48');
    expect(totals.totalAmount).toBe('57.45');
    expect(formatMoneyDisplay(totals.totalAmount)).toBe('57.45');
  });

  it('requires selecting replacementDefaultVariantId before deleting the active default variant', async () => {
    const user = userEvent.setup();
    mockRouteId = 'prod-1';
    let deleteBody: unknown = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, { success: true, data: makeMe(ALL_BF_PERMS) });
        }
        if (url.includes('/businessflow/categories')) {
          return jsonResponse(200, { success: true, data: [], meta: META });
        }
        if (url.endsWith('/businessflow/products/prod-1/variants/var-1') && method === 'DELETE') {
          deleteBody = JSON.parse(String(init?.body));
          return jsonResponse(204, null);
        }
        if (url.endsWith('/businessflow/products/prod-1')) {
          return jsonResponse(200, {
            success: true,
            data: {
              id: 'prod-1',
              companyId: 'comp-a',
              categoryId: null,
              categoryName: null,
              name: 'Cotton Tee',
              description: 'Heavyweight cotton',
              productType: 'STOCKED',
              status: 'ACTIVE',
              hasVariants: true,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              defaultVariant: {
                id: 'var-1',
                companyId: 'comp-a',
                productId: 'prod-1',
                name: 'Medium',
                sku: 'TEE-M',
                barcode: null,
                attributes: {},
                sellingPrice: '20.00',
                costPrice: '10.00',
                isDefault: true,
                status: 'ACTIVE',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              variants: [
                {
                  id: 'var-1',
                  companyId: 'comp-a',
                  productId: 'prod-1',
                  name: 'Medium',
                  sku: 'TEE-M',
                  barcode: null,
                  attributes: {},
                  sellingPrice: '20.00',
                  costPrice: '10.00',
                  isDefault: true,
                  status: 'ACTIVE',
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
                {
                  id: 'var-2',
                  companyId: 'comp-a',
                  productId: 'prod-1',
                  name: 'Large',
                  sku: 'TEE-L',
                  barcode: null,
                  attributes: {},
                  sellingPrice: '22.00',
                  costPrice: '11.00',
                  isDefault: false,
                  status: 'ACTIVE',
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
              ],
            },
          });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    render(
      <AppProviders>
        <ProductDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Cotton Tee')).toBeInTheDocument();
    expect(screen.getByText('Default')).toBeInTheDocument();

    const deleteButtons = screen.getAllByRole('button', { name: 'Delete' });
    // First Delete button is page header product delete; second is Medium (default variant) delete.
    await user.click(deleteButtons[1]!);

    expect(await screen.findByText('This is the active default variant')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete variant' }));
    expect(
      await screen.findByText(/Select an active replacement default variant/i),
    ).toBeInTheDocument();
    expect(deleteBody).toBeNull();

    // Select replacement and confirm delete
    await user.click(screen.getByRole('combobox', { name: /Replacement default variant/i }));
    await user.click(await screen.findByRole('option', { name: /Large \(TEE-L\)/i }));
    await user.click(screen.getByRole('button', { name: 'Delete variant' }));

    await waitFor(() => {
      expect(deleteBody).toEqual({ replacementDefaultVariantId: 'var-2' });
    });
  });

  it('reuses the exact same Idempotency-Key across failed PO receipt retries', async () => {
    const user = userEvent.setup();
    mockRouteId = 'po-1';
    const capturedKeys: string[] = [];
    let attempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, { success: true, data: makeMe(ALL_BF_PERMS) });
        }
        if (url.includes('/businessflow/warehouses')) {
          return jsonResponse(200, {
            success: true,
            data: [
              {
                id: 'wh-1',
                companyId: 'comp-a',
                name: 'Main WH',
                code: 'WH-MAIN',
                address: null,
                status: 'ACTIVE',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
            meta: META,
          });
        }
        if (url.endsWith('/businessflow/purchase-orders/po-1/receive') && method === 'POST') {
          const headers = init?.headers as Record<string, string>;
          capturedKeys.push(headers['Idempotency-Key']!);
          attempt += 1;
          if (attempt === 1) {
            return jsonResponse(500, {
              success: false,
              error: { code: 'INTERNAL_ERROR', message: 'Transient server error' },
            });
          }
          return jsonResponse(200, {
            success: true,
            data: {
              id: 'po-1',
              status: 'RECEIVED',
            },
          });
        }
        if (url.endsWith('/businessflow/purchase-orders/po-1')) {
          return jsonResponse(200, {
            success: true,
            data: {
              id: 'po-1',
              companyId: 'comp-a',
              supplierId: 'sup-1',
              supplierName: 'Textile Supply',
              defaultWarehouseId: 'wh-1',
              defaultWarehouseName: 'Main WH',
              orderNumber: 'PO-1001',
              orderDate: '2026-12-19',
              expectedDate: null,
              status: 'CONFIRMED',
              subtotal: '125.00',
              taxAmount: '0.00',
              discountAmount: '0.00',
              totalAmount: '125.00',
              notes: null,
              createdBy: 'user-1',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              items: [
                {
                  id: 'poi-1',
                  purchaseOrderId: 'po-1',
                  productVariantId: 'var-1',
                  productNameSnapshot: 'Cotton Tee',
                  variantNameSnapshot: 'Large',
                  skuSnapshot: 'TEE-L',
                  quantity: 10,
                  receivedQuantity: 0,
                  unitCost: '12.50',
                  discountAmount: '0.00',
                  taxAmount: '0.00',
                  totalAmount: '125.00',
                },
              ],
            },
          });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    render(
      <AppProviders>
        <PurchaseOrderDetailPage />
      </AppProviders>,
    );

    expect(await screen.findByText('Purchase Order PO-1001')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Receive Goods' }));

    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    expect(await screen.findByText('Transient server error')).toBeInTheDocument();

    // Retry WITHOUT changing inputs -> MUST send exact same Idempotency-Key
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => {
      expect(capturedKeys).toHaveLength(2);
    });
    expect(capturedKeys[0]).toBeTruthy();
    expect(capturedKeys[1]).toBe(capturedKeys[0]);
  });

  it('displays Low Stock / Out of Stock badges on InventoryPage and hides SO Confirm/Cancel without approve/cancel permissions', async () => {
    const user = userEvent.setup();
    mockRouteId = 'so-1';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, {
            success: true,
            data: makeMe(['inventory.stock.view', 'inventory.warehouse.view', 'sales.order.view', 'sales.order.create']),
          });
        }
        if (url.includes('/businessflow/warehouses')) {
          return jsonResponse(200, {
            success: true,
            data: [
              {
                id: 'wh-1',
                companyId: 'comp-a',
                name: 'Main WH',
                code: 'WH-MAIN',
                address: null,
                status: 'ACTIVE',
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
            meta: META,
          });
        }
        if (url.includes('/businessflow/inventory')) {
          return jsonResponse(200, {
            success: true,
            data: [
              {
                id: 'inv-1',
                companyId: 'comp-a',
                warehouseId: 'wh-1',
                warehouseName: 'Main WH',
                warehouseCode: 'WH-MAIN',
                productId: 'prod-1',
                productName: 'Cotton Tee',
                productVariantId: 'var-1',
                variantName: 'Medium',
                sku: 'TEE-M',
                quantityOnHand: 5,
                quantityReserved: 5,
                quantityAvailable: 0,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              {
                id: 'inv-2',
                companyId: 'comp-a',
                warehouseId: 'wh-1',
                warehouseName: 'Main WH',
                warehouseCode: 'WH-MAIN',
                productId: 'prod-1',
                productName: 'Cotton Tee',
                productVariantId: 'var-2',
                variantName: 'Large',
                sku: 'TEE-L',
                quantityOnHand: 8,
                quantityReserved: 2,
                quantityAvailable: 6,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
            meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
          });
        }
        if (url.endsWith('/businessflow/sales-orders/so-1/deliveries')) {
          return jsonResponse(200, { success: true, data: [] });
        }
        if (url.endsWith('/businessflow/sales-orders/so-1')) {
          return jsonResponse(200, {
            success: true,
            data: {
              id: 'so-1',
              companyId: 'comp-a',
              customerId: 'cust-1',
              customerName: 'Retail Buyer',
              warehouseId: 'wh-1',
              warehouseName: 'Main WH',
              orderNumber: 'SO-1001',
              orderDate: '2026-12-19',
              status: 'DRAFT',
              subtotal: '20.00',
              taxAmount: '0.00',
              discountAmount: '0.00',
              totalAmount: '20.00',
              notes: null,
              createdBy: 'user-1',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              items: [
                {
                  id: 'soi-1',
                  salesOrderId: 'so-1',
                  productVariantId: 'var-1',
                  productNameSnapshot: 'Cotton Tee',
                  variantNameSnapshot: 'Medium',
                  skuSnapshot: 'TEE-M',
                  quantity: 1,
                  unitPrice: '20.00',
                  discountAmount: '0.00',
                  taxAmount: '0.00',
                  totalAmount: '20.00',
                },
              ],
            },
          });
        }
        return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: url } });
      }),
    );

    const invRender = render(
      <AppProviders>
        <InventoryPage />
      </AppProviders>,
    );
    expect(await screen.findByText('Out of Stock')).toBeInTheDocument();
    expect(screen.getByText('Low Stock')).toBeInTheDocument();

    const warehousesTab = screen.getByRole('tab', { name: 'Warehouses' });
    await user.click(warehousesTab);
    expect(warehousesTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('WH-MAIN')).toBeInTheDocument();
    invRender.unmount();

    render(
      <AppProviders>
        <SalesOrderDetailPage />
      </AppProviders>,
    );
    expect(await screen.findByText('Sales Order SO-1001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument();
  });

  it('prevents selecting identical source and destination warehouses in CreateTransferDialog', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(200, { success: true, data: { accessToken: 'tok', expiresIn: 900 } });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, { success: true, data: makeMe(ALL_BF_PERMS) });
        }
        if (url.includes('/businessflow/products')) {
          return jsonResponse(200, { success: true, data: [], meta: META });
        }
        if (url.includes('/businessflow/inventory')) {
          return jsonResponse(200, { success: true, data: [], meta: META });
        }
        return jsonResponse(200, { success: true, data: [], meta: META });
      }),
    );

    const user = userEvent.setup();
    render(
      <AppProviders>
        <CreateTransferDialog
          open
          onOpenChange={vi.fn()}
          warehouses={[
            {
              id: 'wh-1',
              companyId: 'comp-a',
              name: 'Main WH',
              code: 'WH-MAIN',
              address: null,
              status: 'ACTIVE',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            {
              id: 'wh-2',
              companyId: 'comp-a',
              name: 'East WH',
              code: 'WH-EAST',
              address: null,
              status: 'ACTIVE',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ]}
        />
      </AppProviders>,
    );

    await user.click(await screen.findByLabelText(/Destination warehouse/i));
    const mainOption = await screen.findByRole('option', { name: /Main WH \(WH-MAIN\)/i });
    expect(mainOption).toHaveAttribute('data-disabled');
  });
});
