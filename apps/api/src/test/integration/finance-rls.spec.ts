import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

async function capturePgError(fn: () => Promise<unknown>): Promise<{
  code?: string;
  message?: string;
  constraint?: string;
}> {
  let captured: unknown;
  try {
    await fn();
  } catch (error) {
    captured = error;
  }
  expect(captured).toBeDefined();
  return ((captured as { cause?: unknown })?.cause ?? captured) as {
    code?: string;
    message?: string;
    constraint?: string;
  };
}

describe('Phase 5 Finance RLS, Composite FKs, Partial Indexes, and CHECK Constraints (app_runtime)', () => {
  let pool: Pool;
  let dbService: DatabaseService;

  beforeAll(() => {
    const runtime = createTestRuntimeDatabaseService({ max: 1 });
    pool = runtime.pool;
    dbService = runtime.dbService;
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedCompanyFixture(companyId: string, userId: string, suffix: string) {
    return dbService.runInTenantTransaction(companyId, async (tx) => {
      const [category] = await tx
        .insert(schema.categories)
        .values({ companyId, name: `Category ${suffix}` })
        .returning();
      const [product] = await tx
        .insert(schema.products)
        .values({
          companyId,
          categoryId: category.id,
          name: `Product ${suffix}`,
          hasVariants: false,
        })
        .returning();
      const [variant] = await tx
        .insert(schema.productVariants)
        .values({
          companyId,
          productId: product.id,
          name: 'Default',
          sku: `FIN-SKU-${suffix}`,
          sellingPrice: '50.00',
          costPrice: '20.00',
          isDefault: true,
        })
        .returning();
      const [warehouse] = await tx
        .insert(schema.warehouses)
        .values({ companyId, name: `WH ${suffix}`, code: `FIN-WH-${suffix}` })
        .returning();
      const [customer] = await tx
        .insert(schema.customers)
        .values({
          companyId,
          name: `Customer ${suffix}`,
          email: `customer-${suffix.toLowerCase()}@test.local`,
          shippingAddress: `${suffix} Main St`,
        })
        .returning();
      const [salesOrder] = await tx
        .insert(schema.salesOrders)
        .values({
          companyId,
          customerId: customer.id,
          warehouseId: warehouse.id,
          orderNumber: `SO-FIN-${suffix}-1`,
          orderDate: '2026-12-26',
          status: 'CONFIRMED',
          subtotal: '100.00',
          totalAmount: '100.00',
          createdBy: userId,
        })
        .returning();
      const [salesOrderItem] = await tx
        .insert(schema.salesOrderItems)
        .values({
          companyId,
          salesOrderId: salesOrder.id,
          productVariantId: variant.id,
          productNameSnapshot: `Product ${suffix}`,
          skuSnapshot: `FIN-SKU-${suffix}`,
          quantity: 2,
          unitPrice: '50.00',
          totalAmount: '100.00',
        })
        .returning();
      const [receiptFile] = await tx
        .insert(schema.files)
        .values({
          companyId,
          uploadedBy: userId,
          bucket: 'finance-test',
          storageKey: `companies/${companyId}/expenses/receipt-${suffix}.pdf`,
          originalName: `receipt-${suffix}.pdf`,
          mimeType: 'application/pdf',
          fileSize: 2048,
        })
        .returning();
      const [expenseCategory] = await tx
        .insert(schema.expenseCategories)
        .values({
          companyId,
          name: `Office Supplies ${suffix}`,
          description: `Operating supplies for ${suffix}`,
        })
        .returning();
      const [invoice] = await tx
        .insert(schema.invoices)
        .values({
          companyId,
          customerId: customer.id,
          salesOrderId: salesOrder.id,
          invoiceNumber: `INV-${suffix}-1`,
          status: 'ISSUED',
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          customerNameSnapshot: `Customer ${suffix}`,
          customerEmailSnapshot: `customer-${suffix.toLowerCase()}@test.local`,
          billingAddressSnapshot: `${suffix} Main St`,
          subtotal: '100.00',
          discountAmount: '10.00',
          taxAmount: '9.00',
          totalAmount: '99.00',
          amountPaid: '25.00',
          issuedAt: new Date('2026-12-26T10:00:00Z'),
          createdBy: userId,
        })
        .returning();
      const [invoiceItem] = await tx
        .insert(schema.invoiceItems)
        .values({
          companyId,
          invoiceId: invoice.id,
          salesOrderItemId: salesOrderItem.id,
          productVariantId: variant.id,
          description: `Product ${suffix}`,
          skuSnapshot: `FIN-SKU-${suffix}`,
          quantity: 2,
          unitPrice: '50.00',
          discountAmount: '10.00',
          taxAmount: '9.00',
          totalAmount: '99.00',
        })
        .returning();
      const [payment] = await tx
        .insert(schema.payments)
        .values({
          companyId,
          invoiceId: invoice.id,
          paymentNumber: `PAY-${suffix}-1`,
          amount: '25.00',
          paymentDate: '2026-12-26',
          paymentMethod: 'BANK_TRANSFER',
          reference: `REF-${suffix}-1`,
          recordedBy: userId,
        })
        .returning();
      const [expense] = await tx
        .insert(schema.expenses)
        .values({
          companyId,
          categoryId: expenseCategory.id,
          expenseNumber: `EXP-${suffix}-1`,
          vendorName: `Vendor ${suffix}`,
          description: `Expense item ${suffix}`,
          amount: '45.50',
          expenseDate: '2026-12-26',
          status: 'RECORDED',
          receiptFileId: receiptFile.id,
          recordedAt: new Date('2026-12-26T11:00:00Z'),
          createdBy: userId,
        })
        .returning();

      return {
        category,
        product,
        variant,
        warehouse,
        customer,
        salesOrder,
        salesOrderItem,
        receiptFile,
        expenseCategory,
        invoice,
        invoiceItem,
        payment,
        expense,
      };
    });
  }

  async function seedTwoCompaniesWithFixtures() {
    const userAId = randomUUID();
    const userBId = randomUUID();
    const companyAId = randomUUID();
    const companyBId = randomUUID();

    await dbService.runSystemTransaction(async (tx) => {
      await tx.insert(schema.users).values([
        { id: userAId, name: 'User A', email: 'fin-a@test.local', passwordHash: 'hash-a' },
        { id: userBId, name: 'User B', email: 'fin-b@test.local', passwordHash: 'hash-b' },
      ]);
    });

    await dbService.runInUserTransaction(
      userAId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyAId,
          name: 'Finance Company A',
          slug: 'fin-company-a',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyAId,
          userId: userAId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyAId, userEmail: 'fin-a@test.local' },
    );

    await dbService.runInUserTransaction(
      userBId,
      async (tx) => {
        await tx.insert(schema.companies).values({
          id: companyBId,
          name: 'Finance Company B',
          slug: 'fin-company-b',
        });
        await tx.insert(schema.companyMemberships).values({
          companyId: companyBId,
          userId: userBId,
          status: 'ACTIVE',
          joinedAt: new Date(),
        });
      },
      { onboardingCompanyId: companyBId, userEmail: 'fin-b@test.local' },
    );

    const fixtureA = await seedCompanyFixture(companyAId, userAId, 'A');
    const fixtureB = await seedCompanyFixture(companyBId, userBId, 'B');

    return { userAId, userBId, companyAId, companyBId, fixtureA, fixtureB };
  }

  it('fails closed when app.current_company_id is missing across all 5 Finance tables', async () => {
    const { companyAId, fixtureA } = await seedTwoCompaniesWithFixtures();

    await dbService.runSystemTransaction(async (tx) => {
      expect(await tx.select().from(schema.expenseCategories)).toHaveLength(0);
      expect(await tx.select().from(schema.invoices)).toHaveLength(0);
      expect(await tx.select().from(schema.invoiceItems)).toHaveLength(0);
      expect(await tx.select().from(schema.payments)).toHaveLength(0);
      expect(await tx.select().from(schema.expenses)).toHaveLength(0);
    });

    const rogueAttempts: Array<() => Promise<unknown>> = [
      () =>
        dbService.runSystemTransaction((tx) =>
          tx.insert(schema.expenseCategories).values({
            companyId: companyAId,
            name: 'Rogue Category',
          }),
        ),
      () =>
        dbService.runSystemTransaction((tx) =>
          tx.insert(schema.invoices).values({
            companyId: companyAId,
            customerId: fixtureA.customer.id,
            invoiceNumber: 'INV-ROGUE',
            issueDate: '2026-12-26',
            dueDate: '2027-01-25',
            customerNameSnapshot: 'Rogue Customer',
            subtotal: '10.00',
            totalAmount: '10.00',
          }),
        ),
      () =>
        dbService.runSystemTransaction((tx) =>
          tx.insert(schema.invoiceItems).values({
            companyId: companyAId,
            invoiceId: fixtureA.invoice.id,
            description: 'Rogue Line',
            quantity: 1,
            unitPrice: '10.00',
            totalAmount: '10.00',
          }),
        ),
      () =>
        dbService.runSystemTransaction((tx) =>
          tx.insert(schema.payments).values({
            companyId: companyAId,
            invoiceId: fixtureA.invoice.id,
            paymentNumber: 'PAY-ROGUE',
            amount: '10.00',
            paymentDate: '2026-12-26',
            paymentMethod: 'CASH',
          }),
        ),
      () =>
        dbService.runSystemTransaction((tx) =>
          tx.insert(schema.expenses).values({
            companyId: companyAId,
            categoryId: fixtureA.expenseCategory.id,
            expenseNumber: 'EXP-ROGUE',
            vendorName: 'Rogue Vendor',
            description: 'Rogue Expense',
            amount: '10.00',
            expenseDate: '2026-12-26',
          }),
        ),
    ];

    for (const attempt of rogueAttempts) {
      const err = await capturePgError(attempt);
      expect(err.code).toBe('42501');
      expect(err.message).toMatch(/row-level security/i);
    }
  });

  it('isolates Company A and Company B rows for read, insert, and update across sequential pooled transactions', async () => {
    const { companyAId, companyBId, fixtureA, fixtureB } = await seedTwoCompaniesWithFixtures();

    const rowsInA = await dbService.runInTenantTransaction(companyAId, async (tx) => ({
      expenseCategories: await tx.select().from(schema.expenseCategories),
      invoices: await tx.select().from(schema.invoices),
      invoiceItems: await tx.select().from(schema.invoiceItems),
      payments: await tx.select().from(schema.payments),
      expenses: await tx.select().from(schema.expenses),
    }));

    expect(rowsInA.expenseCategories).toHaveLength(1);
    expect(rowsInA.expenseCategories[0]?.id).toBe(fixtureA.expenseCategory.id);
    expect(rowsInA.invoices).toHaveLength(1);
    expect(rowsInA.invoices[0]?.id).toBe(fixtureA.invoice.id);
    expect(rowsInA.invoiceItems).toHaveLength(1);
    expect(rowsInA.invoiceItems[0]?.id).toBe(fixtureA.invoiceItem.id);
    expect(rowsInA.payments).toHaveLength(1);
    expect(rowsInA.payments[0]?.id).toBe(fixtureA.payment.id);
    expect(rowsInA.expenses).toHaveLength(1);
    expect(rowsInA.expenses[0]?.id).toBe(fixtureA.expense.id);

    // Same max:1 pooled connection immediately reused for Company B: updates against Company A must touch 0 rows
    const updatesFromB = await dbService.runInTenantTransaction(companyBId, async (tx) => ({
      expenseCategories: await tx
        .update(schema.expenseCategories)
        .set({ name: 'Hijacked Category' })
        .where(eq(schema.expenseCategories.companyId, companyAId))
        .returning(),
      invoices: await tx
        .update(schema.invoices)
        .set({ notes: 'Hijacked Invoice' })
        .where(eq(schema.invoices.companyId, companyAId))
        .returning(),
      invoiceItems: await tx
        .update(schema.invoiceItems)
        .set({ description: 'Hijacked Item' })
        .where(eq(schema.invoiceItems.companyId, companyAId))
        .returning(),
      payments: await tx
        .update(schema.payments)
        .set({ notes: 'Hijacked Payment' })
        .where(eq(schema.payments.companyId, companyAId))
        .returning(),
      expenses: await tx
        .update(schema.expenses)
        .set({ vendorName: 'Hijacked Vendor' })
        .where(eq(schema.expenses.companyId, companyAId))
        .returning(),
    }));

    expect(updatesFromB.expenseCategories).toHaveLength(0);
    expect(updatesFromB.invoices).toHaveLength(0);
    expect(updatesFromB.invoiceItems).toHaveLength(0);
    expect(updatesFromB.payments).toHaveLength(0);
    expect(updatesFromB.expenses).toHaveLength(0);

    // Company A cannot insert rows tagged with Company B's company_id
    const crossInsertAttempts: Array<() => Promise<unknown>> = [
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.expenseCategories).values({
            companyId: companyBId,
            name: 'Spoof Category',
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.invoices).values({
            companyId: companyBId,
            customerId: fixtureB.customer.id,
            invoiceNumber: 'INV-SPOOF',
            issueDate: '2026-12-26',
            dueDate: '2027-01-25',
            customerNameSnapshot: 'Spoof Customer',
            subtotal: '10.00',
            totalAmount: '10.00',
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.invoiceItems).values({
            companyId: companyBId,
            invoiceId: fixtureB.invoice.id,
            description: 'Spoof Item',
            quantity: 1,
            unitPrice: '10.00',
            totalAmount: '10.00',
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.payments).values({
            companyId: companyBId,
            invoiceId: fixtureB.invoice.id,
            paymentNumber: 'PAY-SPOOF',
            amount: '10.00',
            paymentDate: '2026-12-26',
            paymentMethod: 'CARD',
          }),
        ),
      () =>
        dbService.runInTenantTransaction(companyAId, (tx) =>
          tx.insert(schema.expenses).values({
            companyId: companyBId,
            categoryId: fixtureB.expenseCategory.id,
            expenseNumber: 'EXP-SPOOF',
            vendorName: 'Spoof Vendor',
            description: 'Spoof Expense',
            amount: '10.00',
            expenseDate: '2026-12-26',
          }),
        ),
    ];

    for (const attempt of crossInsertAttempts) {
      const err = await capturePgError(attempt);
      expect(err.code).toBe('42501');
      expect(err.message).toMatch(/row-level security/i);
    }

    const rowsInB = await dbService.runInTenantTransaction(companyBId, async (tx) => ({
      expenseCategories: await tx.select().from(schema.expenseCategories),
      invoices: await tx.select().from(schema.invoices),
      invoiceItems: await tx.select().from(schema.invoiceItems),
      payments: await tx.select().from(schema.payments),
      expenses: await tx.select().from(schema.expenses),
    }));
    expect(rowsInB.expenseCategories[0]?.id).toBe(fixtureB.expenseCategory.id);
    expect(rowsInB.invoices[0]?.id).toBe(fixtureB.invoice.id);
    expect(rowsInB.invoiceItems[0]?.id).toBe(fixtureB.invoiceItem.id);
    expect(rowsInB.payments[0]?.id).toBe(fixtureB.payment.id);
    expect(rowsInB.expenses[0]?.id).toBe(fixtureB.expense.id);
  });

  it('enforces composite foreign keys against cross-company relationships', async () => {
    const { companyAId, fixtureA, fixtureB } = await seedTwoCompaniesWithFixtures();

    const invoiceCustomerFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoices).values({
          companyId: companyAId,
          customerId: fixtureB.customer.id,
          invoiceNumber: 'INV-CROSS-CUST',
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          customerNameSnapshot: 'Cross Tenant Customer',
          subtotal: '10.00',
          totalAmount: '10.00',
        }),
      ),
    );
    expect(invoiceCustomerFkErr.code).toBe('23503');
    expect(invoiceCustomerFkErr.constraint).toBe('invoices_company_customer_fk');

    const invoiceSoFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoices).values({
          companyId: companyAId,
          customerId: fixtureA.customer.id,
          salesOrderId: fixtureB.salesOrder.id,
          invoiceNumber: 'INV-CROSS-SO',
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          customerNameSnapshot: 'Customer A',
          subtotal: '10.00',
          totalAmount: '10.00',
        }),
      ),
    );
    expect(invoiceSoFkErr.code).toBe('23503');
    expect(invoiceSoFkErr.constraint).toBe('invoices_company_so_fk');

    const itemInvoiceFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoiceItems).values({
          companyId: companyAId,
          invoiceId: fixtureB.invoice.id,
          description: 'Cross Invoice Item',
          quantity: 1,
          unitPrice: '10.00',
          totalAmount: '10.00',
        }),
      ),
    );
    expect(itemInvoiceFkErr.code).toBe('23503');
    expect(itemInvoiceFkErr.constraint).toBe('invoice_items_company_invoice_fk');

    const itemSoItemFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoiceItems).values({
          companyId: companyAId,
          invoiceId: fixtureA.invoice.id,
          salesOrderItemId: fixtureB.salesOrderItem.id,
          description: 'Cross SO Item',
          quantity: 1,
          unitPrice: '10.00',
          totalAmount: '10.00',
        }),
      ),
    );
    expect(itemSoItemFkErr.code).toBe('23503');
    expect(itemSoItemFkErr.constraint).toBe('invoice_items_company_so_item_fk');

    const itemVariantFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoiceItems).values({
          companyId: companyAId,
          invoiceId: fixtureA.invoice.id,
          productVariantId: fixtureB.variant.id,
          description: 'Cross Variant Item',
          quantity: 1,
          unitPrice: '10.00',
          totalAmount: '10.00',
        }),
      ),
    );
    expect(itemVariantFkErr.code).toBe('23503');
    expect(itemVariantFkErr.constraint).toBe('invoice_items_company_variant_fk');

    const paymentInvoiceFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.payments).values({
          companyId: companyAId,
          invoiceId: fixtureB.invoice.id,
          paymentNumber: 'PAY-CROSS-INV',
          amount: '10.00',
          paymentDate: '2026-12-26',
          paymentMethod: 'CASH',
        }),
      ),
    );
    expect(paymentInvoiceFkErr.code).toBe('23503');
    expect(paymentInvoiceFkErr.constraint).toBe('payments_company_invoice_fk');

    const expenseCategoryFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.expenses).values({
          companyId: companyAId,
          categoryId: fixtureB.expenseCategory.id,
          expenseNumber: 'EXP-CROSS-CAT',
          vendorName: 'Vendor A',
          description: 'Cross Category',
          amount: '15.00',
          expenseDate: '2026-12-26',
        }),
      ),
    );
    expect(expenseCategoryFkErr.code).toBe('23503');
    expect(expenseCategoryFkErr.constraint).toBe('expenses_company_category_fk');

    const expenseFileFkErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.expenses).values({
          companyId: companyAId,
          categoryId: fixtureA.expenseCategory.id,
          expenseNumber: 'EXP-CROSS-FILE',
          vendorName: 'Vendor A',
          description: 'Cross File',
          amount: '15.00',
          expenseDate: '2026-12-26',
          receiptFileId: fixtureB.receiptFile.id,
        }),
      ),
    );
    expect(expenseFileFkErr.code).toBe('23503');
    expect(expenseFileFkErr.constraint).toBe('expenses_company_receipt_file_fk');
  });

  it('enforces unique indexes, case-insensitive soft-delete category uniqueness, and CHECK constraints', async () => {
    const { companyAId, companyBId, fixtureA, fixtureB } = await seedTwoCompaniesWithFixtures();

    // Duplicate invoice_number within same company fails
    const dupInvoiceNumErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoices).values({
          companyId: companyAId,
          customerId: fixtureA.customer.id,
          invoiceNumber: 'INV-A-1',
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          customerNameSnapshot: 'Customer A',
          subtotal: '50.00',
          totalAmount: '50.00',
        }),
      ),
    );
    expect(dupInvoiceNumErr.code).toBe('23505');
    expect(dupInvoiceNumErr.constraint).toBe('invoices_company_invoice_number_uq');

    // Same invoice_number in a different company is allowed
    await dbService.runInTenantTransaction(companyBId, async (tx) => {
      const [otherCoInvoice] = await tx
        .insert(schema.invoices)
        .values({
          companyId: companyBId,
          customerId: fixtureB.customer.id,
          invoiceNumber: 'INV-A-1',
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          customerNameSnapshot: 'Customer B',
          subtotal: '50.00',
          totalAmount: '50.00',
        })
        .returning();
      expect(otherCoInvoice.invoiceNumber).toBe('INV-A-1');
    });

    // Case-insensitive duplicate active expense_categories.name fails
    const dupCategoryNameErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.expenseCategories).values({
          companyId: companyAId,
          name: 'office supplies a',
        }),
      ),
    );
    expect(dupCategoryNameErr.code).toBe('23505');
    expect(dupCategoryNameErr.constraint).toBe('expense_categories_company_name_uq');

    // Soft-deleting allows reusing the name (different casing too)
    await dbService.runInTenantTransaction(companyAId, async (tx) => {
      await tx
        .update(schema.expenseCategories)
        .set({ deletedAt: new Date() })
        .where(eq(schema.expenseCategories.id, fixtureA.expenseCategory.id));
      const [reused] = await tx
        .insert(schema.expenseCategories)
        .values({
          companyId: companyAId,
          name: 'office supplies a',
        })
        .returning();
      expect(reused.name).toBe('office supplies a');
    });

    // payments.amount = 0.00 fails CHECK
    const badPaymentAmountErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.payments).values({
          companyId: companyAId,
          invoiceId: fixtureA.invoice.id,
          paymentNumber: 'PAY-ZERO',
          amount: '0.00',
          paymentDate: '2026-12-26',
          paymentMethod: 'CASH',
        }),
      ),
    );
    expect(badPaymentAmountErr.code).toBe('23514');
    expect(badPaymentAmountErr.constraint).toBe('payments_amount_pos_chk');

    // expenses.amount = 0.00 fails CHECK
    const badExpenseAmountErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.expenses).values({
          companyId: companyAId,
          categoryId: fixtureA.expenseCategory.id,
          expenseNumber: 'EXP-ZERO',
          vendorName: 'Vendor A',
          description: 'Zero Expense',
          amount: '0.00',
          expenseDate: '2026-12-26',
        }),
      ),
    );
    expect(badExpenseAmountErr.code).toBe('23514');
    expect(badExpenseAmountErr.constraint).toBe('expenses_amount_pos_chk');

    // invoices.amount_paid > total_amount fails CHECK
    const badAmountPaidErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoices).values({
          companyId: companyAId,
          customerId: fixtureA.customer.id,
          invoiceNumber: 'INV-OVERPAID',
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          customerNameSnapshot: 'Customer A',
          subtotal: '50.00',
          totalAmount: '50.00',
          amountPaid: '50.01',
        }),
      ),
    );
    expect(badAmountPaidErr.code).toBe('23514');
    expect(badAmountPaidErr.constraint).toBe('invoices_amount_paid_lte_total_chk');

    // invoices.due_date < issue_date fails CHECK
    const badDueDateErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoices).values({
          companyId: companyAId,
          customerId: fixtureA.customer.id,
          invoiceNumber: 'INV-BAD-DATE',
          issueDate: '2026-12-26',
          dueDate: '2026-12-25',
          customerNameSnapshot: 'Customer A',
          subtotal: '50.00',
          totalAmount: '50.00',
        }),
      ),
    );
    expect(badDueDateErr.code).toBe('23514');
    expect(badDueDateErr.constraint).toBe('invoices_due_date_gte_issue_date_chk');

    // Mismatched invoices.total_amount fails CHECK
    const badTotalEquationErr = await capturePgError(() =>
      dbService.runInTenantTransaction(companyAId, (tx) =>
        tx.insert(schema.invoices).values({
          companyId: companyAId,
          customerId: fixtureA.customer.id,
          invoiceNumber: 'INV-BAD-TOTAL',
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          customerNameSnapshot: 'Customer A',
          subtotal: '100.00',
          discountAmount: '10.00',
          taxAmount: '5.00',
          totalAmount: '99.00',
        }),
      ),
    );
    expect(badTotalEquationErr.code).toBe('23514');
    expect(badTotalEquationErr.constraint).toBe('invoices_total_equation_chk');
  });
});
