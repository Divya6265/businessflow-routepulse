import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { parseMoneyToMinorUnits } from '@workspace/shared';
import { and, eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { AuditLogsModule } from '../../modules/audit-logs/audit-logs.module';
import { BusinessFlowModule } from '../../modules/businessflow/businessflow.module';
import { ProductsService } from '../../modules/businessflow/catalog/products.service';
import { InventoryService } from '../../modules/businessflow/inventory/inventory.service';
import { WarehousesService } from '../../modules/businessflow/inventory/warehouses.service';
import { SalesOrdersService } from '../../modules/businessflow/orders/sales-orders.service';
import { CustomersService } from '../../modules/businessflow/partners/customers.service';
import { InvoicesModule } from '../../modules/finance/invoices/invoices.module';
import { InvoicesService } from '../../modules/finance/invoices/invoices.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

describe('InvoicesService — Standalone, SO Allocation, Concurrency, Idempotency & Lifecycle', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let moduleRef: TestingModule;
  let invoicesService: InvoicesService;
  let soService: SalesOrdersService;
  let productsService: ProductsService;
  let warehousesService: WarehousesService;
  let inventoryService: InventoryService;
  let customersService: CustomersService;

  beforeAll(async () => {
    const runtime = createTestRuntimeDatabaseService({ max: 5 });
    pool = runtime.pool;
    dbService = runtime.dbService;

    moduleRef = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        AuditLogsModule,
        IdempotencyModule,
        BusinessFlowModule,
        InvoicesModule,
      ],
    })
      .overrideProvider(DatabaseService)
      .useValue(dbService)
      .compile();

    await moduleRef.init();

    invoicesService = moduleRef.get(InvoicesService);
    soService = moduleRef.get(SalesOrdersService);
    productsService = moduleRef.get(ProductsService);
    warehousesService = moduleRef.get(WarehousesService);
    inventoryService = moduleRef.get(InventoryService);
    customersService = moduleRef.get(CustomersService);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await moduleRef.close();
    await pool.end();
  });

  async function seedCompany(label: string) {
    const userId = randomUUID();
    const companyId = randomUUID();
    const slug = `${label}-${companyId.slice(0, 8)}`;
    const email = `${slug}@test.local`;

    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values({
        id: userId,
        name: `User ${label}`,
        email,
        passwordHash: 'hash',
      });
    });

    await dbService.runInUserTransaction(
      userId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyId,
          name: `Company ${label}`,
          slug,
        });
        await tx.insert(schema.companyMemberships).values({
          companyId,
          userId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyId, userEmail: email },
    );

    const warehouse = await warehousesService.create(companyId, userId, {
      name: `WH ${label}`,
      code: `WH-${label.toUpperCase()}`,
      status: 'ACTIVE',
    });

    const customer = await customersService.create(companyId, userId, {
      name: `Acme ${label}`,
      email: `billing-${slug}@acme.test`,
      billingAddress: '100 Main St, Suite 200',
      status: 'ACTIVE',
    });

    const product = await productsService.create(companyId, userId, {
      name: 'Precision Widget',
      productType: 'STOCKED',
      status: 'ACTIVE',
      hasVariants: false,
      sku: `PW-${label.toUpperCase()}`,
      sellingPrice: '19.99',
      costPrice: '8.00',
    });

    await inventoryService.adjustStock(companyId, userId, {
      warehouseId: warehouse.id,
      productVariantId: product.defaultVariant!.id,
      quantityChange: 50,
      reason: 'Opening stock',
    });

    return {
      userId,
      companyId,
      warehouse,
      customer,
      product,
      variant: product.defaultVariant!,
    };
  }

  async function createConfirmedSalesOrder(
    fixture: Awaited<ReturnType<typeof seedCompany>>,
    options?: {
      quantity?: number;
      unitPrice?: string;
      discountAmount?: string;
      taxAmount?: string;
      status?: 'CONFIRMED' | 'DELIVERED' | 'CANCELLED' | 'DRAFT';
    },
  ) {
    const so = await soService.create(fixture.companyId, fixture.userId, {
      customerId: fixture.customer.id,
      warehouseId: fixture.warehouse.id,
      orderDate: '2026-12-20',
      items: [
        {
          productVariantId: fixture.variant.id,
          quantity: options?.quantity ?? 3,
          unitPrice: options?.unitPrice ?? '19.99',
          discountAmount: options?.discountAmount ?? '1.00',
          taxAmount: options?.taxAmount ?? '1.01',
        },
      ],
    });

    const targetStatus = options?.status ?? 'CONFIRMED';
    if (targetStatus === 'DRAFT') {
      return so;
    }

    const confirmed = await soService.confirm(fixture.companyId, fixture.userId, so.id);
    if (targetStatus === 'CANCELLED') {
      return soService.cancel(fixture.companyId, fixture.userId, confirmed.id);
    }
    if (targetStatus === 'DELIVERED') {
      await dbService.runInTenantTransaction(fixture.companyId, async (tx) => {
        await tx
          .update(schema.salesOrders)
          .set({ status: 'DELIVERED', updatedAt: new Date() })
          .where(
            and(
              eq(schema.salesOrders.companyId, fixture.companyId),
              eq(schema.salesOrders.id, confirmed.id),
            ),
          );
      });
      return soService.getById(fixture.companyId, confirmed.id);
    }

    return confirmed;
  }

  it('creates standalone invoice with customer snapshot, SKU snapshot, exact decimal totals, and rejects dueDate < issueDate', async () => {
    const fx = await seedCompany('a');

    const created = await invoicesService.create(fx.companyId, fx.userId, {
      customerId: fx.customer.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
      notes: 'Net 30',
      items: [
        {
          productVariantId: fx.variant.id,
          description: 'Precision Widget',
          quantity: 3,
          unitPrice: '19.99',
          discountAmount: '5.00',
          taxAmount: '4.40',
        },
      ],
    });

    expect(created.status).toBe('DRAFT');
    expect(created.effectiveStatus).toBe('DRAFT');
    expect(created.isOverdue).toBe(false);
    expect(created.subtotal).toBe('59.97');
    expect(created.discountAmount).toBe('5.00');
    expect(created.taxAmount).toBe('4.40');
    expect(created.totalAmount).toBe('59.37');
    expect(created.amountPaid).toBe('0.00');
    expect(created.amountDue).toBe('59.37');
    expect(created.customerNameSnapshot).toBe(fx.customer.name);
    expect(created.customerEmailSnapshot).toBe(fx.customer.email);
    expect(created.billingAddressSnapshot).toBe('100 Main St, Suite 200');
    expect(created.items[0]?.skuSnapshot).toBe(fx.variant.sku);

    // Mutate customer name afterwards to confirm snapshot immutability
    await customersService.update(fx.companyId, fx.userId, fx.customer.id, {
      name: 'Acme Renamed',
    });
    const reloaded = await invoicesService.getById(fx.companyId, created.id);
    expect(reloaded.customerNameSnapshot).toBe('Acme a');

    await expect(
      invoicesService.create(fx.companyId, fx.userId, {
        customerId: fx.customer.id,
        issueDate: '2026-12-20',
        dueDate: '2026-12-19',
        items: [
          {
            description: 'Bad date line',
            quantity: 1,
            unitPrice: '10.00',
            discountAmount: '0.00',
            taxAmount: '0.00',
          },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'VALIDATION_ERROR' });
  });

  it('rejects DRAFT and CANCELLED SOs and allows CONFIRMED and DELIVERED SOs', async () => {
    const fx = await seedCompany('b');

    const draftSo = await createConfirmedSalesOrder(fx, { status: 'DRAFT' });
    await expect(
      invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
        salesOrderId: draftSo.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    const cancelledSo = await createConfirmedSalesOrder(fx, { status: 'CANCELLED' });
    await expect(
      invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
        salesOrderId: cancelledSo.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    const confirmedSo = await createConfirmedSalesOrder(fx, { status: 'CONFIRMED' });
    const inv1 = await invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
      salesOrderId: confirmedSo.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
    });
    expect(inv1.salesOrderId).toBe(confirmedSo.id);
    expect(inv1.salesOrderNumber).toBe(confirmedSo.orderNumber);

    const deliveredSo = await createConfirmedSalesOrder(fx, { status: 'DELIVERED' });
    const inv2 = await invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
      salesOrderId: deliveredSo.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
    });
    expect(inv2.salesOrderId).toBe(deliveredSo.id);
    expect(inv2.totalAmount).toBe(deliveredSo.totalAmount);
  });

  it('allocates partial SO invoices with exact penny conservation and prevents over-invoicing', async () => {
    const fx = await seedCompany('c');
    const so = await createConfirmedSalesOrder(fx, {
      quantity: 3,
      unitPrice: '19.99',
      discountAmount: '1.00',
      taxAmount: '1.01',
    });
    const soItemId = so.items[0]!.id;

    // First chunk: 1 of 3 units
    const inv1 = await invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
      salesOrderId: so.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
      items: [{ salesOrderItemId: soItemId, quantity: 1 }],
    });
    expect(inv1.discountAmount).toBe('0.33');
    expect(inv1.taxAmount).toBe('0.33');

    const invoiceable = await invoicesService.getInvoiceableSalesOrderItems(fx.companyId, so.id);
    expect(invoiceable.items[0]).toMatchObject({
      salesOrderItemId: soItemId,
      orderedQuantity: 3,
      invoicedQuantity: 1,
      remainingQuantity: 2,
      discountAmount: '0.67',
      taxAmount: '0.68',
    });

    // Attempt over-invoicing 3 when only 2 remain
    await expect(
      invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
        salesOrderId: so.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
        items: [{ salesOrderItemId: soItemId, quantity: 3 }],
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    // Second chunk (omitting items allocates all remaining 2 units with exact remainder pennies)
    const inv2 = await invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
      salesOrderId: so.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
    });
    expect(inv2.items[0]?.quantity).toBe(2);
    expect(inv2.discountAmount).toBe('0.67');
    expect(inv2.taxAmount).toBe('0.68');

    const sumDiscount =
      parseMoneyToMinorUnits(inv1.discountAmount) + parseMoneyToMinorUnits(inv2.discountAmount);
    const sumTax = parseMoneyToMinorUnits(inv1.taxAmount) + parseMoneyToMinorUnits(inv2.taxAmount);
    const sumTotal =
      parseMoneyToMinorUnits(inv1.totalAmount) + parseMoneyToMinorUnits(inv2.totalAmount);

    expect(sumDiscount).toBe(parseMoneyToMinorUnits(so.discountAmount));
    expect(sumTax).toBe(parseMoneyToMinorUnits(so.taxAmount));
    expect(sumTotal).toBe(parseMoneyToMinorUnits(so.totalAmount));

    // Attempt invoicing a 4th unit when 0 remain
    await expect(
      invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
        salesOrderId: so.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
        items: [{ salesOrderItemId: soItemId, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    await expect(
      invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
        salesOrderId: so.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
  });

  it('prevents concurrent over-invoicing via FOR UPDATE lock on sales_orders', async () => {
    const fx = await seedCompany('d');
    const so = await createConfirmedSalesOrder(fx, {
      quantity: 3,
      unitPrice: '15.00',
      discountAmount: '0.00',
      taxAmount: '0.00',
    });
    const soItemId = so.items[0]!.id;

    const results = await Promise.allSettled([
      invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
        salesOrderId: so.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
        items: [{ salesOrderItemId: soItemId, quantity: 2 }],
      }),
      invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
        salesOrderId: so.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
        items: [{ salesOrderItemId: soItemId, quantity: 2 }],
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('supports Idempotency-Key replay and rejects payload mismatch on createFromSalesOrder and issue', async () => {
    const fx = await seedCompany('e');
    const so = await createConfirmedSalesOrder(fx, { quantity: 2 });

    const created = await invoicesService.createFromSalesOrder(
      fx.companyId,
      fx.userId,
      {
        salesOrderId: so.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
      },
      'inv-so-idem-001',
    );
    const replayedCreate = await invoicesService.createFromSalesOrder(
      fx.companyId,
      fx.userId,
      {
        salesOrderId: so.id,
        issueDate: '2026-12-20',
        dueDate: '2027-01-19',
      },
      'inv-so-idem-001',
    );
    expect(replayedCreate.id).toBe(created.id);
    expect(replayedCreate.invoiceNumber).toBe(created.invoiceNumber);

    await expect(
      invoicesService.createFromSalesOrder(
        fx.companyId,
        fx.userId,
        {
          salesOrderId: so.id,
          issueDate: '2026-12-20',
          dueDate: '2027-02-01',
        },
        'inv-so-idem-001',
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_IDEMPOTENCY_KEY' });

    const issued = await invoicesService.issue(fx.companyId, fx.userId, created.id, 'inv-issue-1');
    expect(issued.status).toBe('ISSUED');
    expect(issued.issuedAt).not.toBeNull();

    const replayedIssue = await invoicesService.issue(
      fx.companyId,
      fx.userId,
      created.id,
      'inv-issue-1',
    );
    expect(replayedIssue.id).toBe(issued.id);
    expect(replayedIssue.issuedAt).toBe(issued.issuedAt);

    // Re-issue without matching key fails with 409
    await expect(invoicesService.issue(fx.companyId, fx.userId, created.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'INVALID_STATUS_TRANSITION',
    });

    // Using same issue idempotency key for a different invoice throws 409 DUPLICATE_IDEMPOTENCY_KEY
    const other = await invoicesService.create(fx.companyId, fx.userId, {
      customerId: fx.customer.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
      items: [
        {
          description: 'Other item',
          quantity: 1,
          unitPrice: '5.00',
          discountAmount: '0.00',
          taxAmount: '0.00',
        },
      ],
    });
    await expect(
      invoicesService.issue(fx.companyId, fx.userId, other.id, 'inv-issue-1'),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_IDEMPOTENCY_KEY' });
  });

  it('rejects issuing $0.00 invoice, rejects PATCH on SO-linked items or ISSUED invoice, and guards VOID with active payments', async () => {
    const fx = await seedCompany('f');

    const zeroInv = await invoicesService.create(fx.companyId, fx.userId, {
      customerId: fx.customer.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
      items: [
        {
          description: 'Freebie',
          quantity: 1,
          unitPrice: '10.00',
          discountAmount: '10.00',
          taxAmount: '0.00',
        },
      ],
    });
    expect(zeroInv.totalAmount).toBe('0.00');
    await expect(invoicesService.issue(fx.companyId, fx.userId, zeroInv.id)).rejects.toMatchObject({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
    });

    // Voiding DRAFT frees SO items for re-invoicing
    const so = await createConfirmedSalesOrder(fx, { quantity: 2 });
    const draftFromSo = await invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
      salesOrderId: so.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
    });

    // Updating items on SO-linked draft is rejected; notes edit is allowed
    await expect(
      invoicesService.update(fx.companyId, fx.userId, draftFromSo.id, {
        items: [
          {
            description: 'Override',
            quantity: 1,
            unitPrice: '1.00',
            discountAmount: '0.00',
            taxAmount: '0.00',
          },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    const edited = await invoicesService.update(fx.companyId, fx.userId, draftFromSo.id, {
      notes: 'Updated note',
    });
    expect(edited.notes).toBe('Updated note');

    const voidedDraft = await invoicesService.voidInvoice(fx.companyId, fx.userId, draftFromSo.id, {
      reason: 'Wrong due date',
    });
    expect(voidedDraft.status).toBe('VOID');
    expect(voidedDraft.voidReason).toBe('Wrong due date');

    // Remaining qty is back to 2 and can be re-invoiced
    const invoiceableAfterVoid = await invoicesService.getInvoiceableSalesOrderItems(
      fx.companyId,
      so.id,
    );
    expect(invoiceableAfterVoid.items[0]?.remainingQuantity).toBe(2);

    const reInvoiced = await invoicesService.createFromSalesOrder(fx.companyId, fx.userId, {
      salesOrderId: so.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-25',
    });
    const issued = await invoicesService.issue(fx.companyId, fx.userId, reInvoiced.id);

    await expect(
      invoicesService.update(fx.companyId, fx.userId, issued.id, { notes: 'Illegal edit' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    // Voiding unpaid ISSUED works
    const voidedIssued = await invoicesService.voidInvoice(fx.companyId, fx.userId, issued.id, {
      reason: 'Customer cancelled',
    });
    expect(voidedIssued.status).toBe('VOID');

    // Create another issued invoice and attach an ACTIVE payment row directly
    const withPayment = await invoicesService.create(fx.companyId, fx.userId, {
      customerId: fx.customer.id,
      issueDate: '2026-12-20',
      dueDate: '2027-01-19',
      items: [
        {
          description: 'Paid service',
          quantity: 1,
          unitPrice: '50.00',
          discountAmount: '0.00',
          taxAmount: '0.00',
        },
      ],
    });
    await invoicesService.issue(fx.companyId, fx.userId, withPayment.id);

    await dbService.runInTenantTransaction(fx.companyId, async (tx) => {
      await tx.insert(schema.payments).values({
        companyId: fx.companyId,
        invoiceId: withPayment.id,
        paymentNumber: 'PAY-TEST-001',
        amount: '10.00',
        paymentDate: '2026-12-21',
        paymentMethod: 'BANK_TRANSFER',
        status: 'ACTIVE',
        recordedBy: fx.userId,
      });
    });

    await expect(
      invoicesService.voidInvoice(fx.companyId, fx.userId, withPayment.id, {
        reason: 'Should fail',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'INVALID_STATUS_TRANSITION' });

    // Verify audit log entries exist
    const audits = await dbService.runInTenantTransaction(fx.companyId, async (tx) =>
      tx
        .select({ action: schema.auditLogs.action })
        .from(schema.auditLogs)
        .where(eq(schema.auditLogs.companyId, fx.companyId)),
    );
    const actions = new Set(audits.map((row) => row.action));
    expect(actions.has('invoice.created')).toBe(true);
    expect(actions.has('invoice.created_from_sales_order')).toBe(true);
    expect(actions.has('invoice.updated')).toBe(true);
    expect(actions.has('invoice.issued')).toBe(true);
    expect(actions.has('invoice.voided')).toBe(true);
  });

  it('computes OVERDUE dynamically in UTC and scopes SalesOrdersService reader hook by companyId', async () => {
    const fxA = await seedCompany('g');
    const fxB = await seedCompany('h');

    const pastDraft = await invoicesService.create(fxA.companyId, fxA.userId, {
      customerId: fxA.customer.id,
      issueDate: '2020-01-01',
      dueDate: '2020-01-15',
      items: [
        {
          description: 'Old service',
          quantity: 1,
          unitPrice: '25.00',
          discountAmount: '0.00',
          taxAmount: '0.00',
        },
      ],
    });
    expect(pastDraft.isOverdue).toBe(false);
    expect(pastDraft.effectiveStatus).toBe('DRAFT');

    const pastIssued = await invoicesService.issue(fxA.companyId, fxA.userId, pastDraft.id);
    expect(pastIssued.isOverdue).toBe(true);
    expect(pastIssued.effectiveStatus).toBe('OVERDUE');

    const futureDraft = await invoicesService.create(fxA.companyId, fxA.userId, {
      customerId: fxA.customer.id,
      issueDate: '2026-12-20',
      dueDate: '2099-12-31',
      items: [
        {
          description: 'Future service',
          quantity: 1,
          unitPrice: '40.00',
          discountAmount: '0.00',
          taxAmount: '0.00',
        },
      ],
    });
    const futureIssued = await invoicesService.issue(fxA.companyId, fxA.userId, futureDraft.id);
    expect(futureIssued.isOverdue).toBe(false);
    expect(futureIssued.effectiveStatus).toBe('ISSUED');

    const overdueList = await invoicesService.list(fxA.companyId, {
      page: 1,
      limit: 20,
      order: 'desc',
      sortBy: 'created_at',
      status: 'OVERDUE',
    });
    expect(overdueList.data.map((i) => i.id)).toEqual([pastIssued.id]);

    // Reader callback integration on SalesOrdersService + strict tenant isolation
    const soA = await createConfirmedSalesOrder(fxA, { quantity: 1 });
    const linkedInv = await invoicesService.createFromSalesOrder(fxA.companyId, fxA.userId, {
      salesOrderId: soA.id,
      issueDate: '2026-12-20',
      dueDate: '2099-12-31',
    });

    const readerResults = (await soService.listInvoices(fxA.companyId, soA.id)) as Array<{
      id: string;
    }>;
    expect(readerResults.map((r) => r.id)).toEqual([linkedInv.id]);

    expect(await invoicesService.listBySalesOrder(fxB.companyId, soA.id)).toEqual([]);
    await expect(soService.listInvoices(fxB.companyId, soA.id)).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });
  });
});
