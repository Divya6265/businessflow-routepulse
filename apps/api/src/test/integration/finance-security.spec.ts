import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import type { SystemRoleSlug } from '@workspace/shared';
import * as argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module';
import { configureAppSecurity } from '../../common/config/app-security';
import { getEnv } from '../../common/config/env.config';
import {
  companies,
  companyMemberships,
  membershipRoles,
  roles,
  users,
} from '../../infrastructure/database/schema';
import { MailService } from '../../infrastructure/mail/mail.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import {
  getTestMigrationUrl,
  getTestRuntimeUrl,
  resetTestDb,
} from '../helpers/test-db';

interface SeededActor {
  userId: string;
  email: string;
  token: string;
  headers: {
    Authorization: string;
    'X-Company-Id': string;
  };
}

interface SalesBaseFixture {
  warehouseId: string;
  variantId: string;
  customerId: string;
  salesOrderId: string;
  salesOrderItemId: string;
}

async function createFinanceTestApp(): Promise<INestApplication> {
  process.env.DATABASE_URL = getTestRuntimeUrl();
  process.env.JOBS_POLLING_ENABLED = 'false';
  const env = getEnv(true);

  const storageStub: Partial<StorageService> = {
    bucket: 'finance-test-bucket',
    createPresignedUploadUrl: async (key: string) =>
      `https://storage.test.local/upload/${encodeURIComponent(key)}`,
    createPresignedDownloadUrl: async (key: string) =>
      `https://storage.test.local/download/${encodeURIComponent(key)}`,
    putObject: async () => undefined,
    headObject: async () => ({}) as Awaited<ReturnType<StorageService['headObject']>>,
    deleteObject: async () => undefined,
    onModuleDestroy: () => undefined,
  };

  const mailStub: Partial<MailService> = {
    sendVerificationEmail: async () => undefined,
    sendPasswordResetEmail: async () => undefined,
    sendCompanyInvitationEmail: async () => undefined,
  };

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(StorageService)
    .useValue(storageStub)
    .overrideProvider(MailService)
    .useValue(mailStub)
    .compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  configureAppSecurity(app, env);
  await app.init();

  return app;
}

async function seedCompany(
  ownerDb: ReturnType<typeof drizzle>,
  name: string,
  slugPrefix: string,
): Promise<string> {
  const [company] = await ownerDb
    .insert(companies)
    .values({
      name,
      slug: `${slugPrefix}-${randomUUID().slice(0, 8)}`,
      status: 'ACTIVE',
    })
    .returning({ id: companies.id });
  return company!.id;
}

async function seedActor(
  app: INestApplication,
  ownerDb: ReturnType<typeof drizzle>,
  companyId: string,
  roleSlug: SystemRoleSlug,
  emailPrefix: string,
  name: string,
): Promise<SeededActor> {
  const email = `${emailPrefix}-${randomUUID().slice(0, 8)}@finance-sec.local`;
  const password = 'Password123!';
  const passwordHash = await argon2.hash(password);

  const [user] = await ownerDb
    .insert(users)
    .values({
      email,
      passwordHash,
      name,
      emailVerifiedAt: new Date(),
      status: 'ACTIVE',
    })
    .returning({ id: users.id });

  const [membership] = await ownerDb
    .insert(companyMemberships)
    .values({
      companyId,
      userId: user!.id,
      status: 'ACTIVE',
    })
    .returning({ id: companyMemberships.id });

  const [role] = await ownerDb
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.slug, roleSlug), isNull(roles.companyId), eq(roles.isSystem, true)))
    .limit(1);

  if (!role) {
    throw new Error(`System role not found: ${roleSlug}`);
  }

  await ownerDb.insert(membershipRoles).values({
    companyId,
    membershipId: membership!.id,
    roleId: role.id,
  });

  const loginRes = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password })
    .expect(200);

  const token = loginRes.body.data.accessToken as string;
  return {
    userId: user!.id,
    email,
    token,
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Company-Id': companyId,
    },
  };
}

async function seedConfirmedSalesBase(
  app: INestApplication,
  headers: SeededActor['headers'],
  tag: string,
  openingStock = 50,
  orderQty = 10,
): Promise<SalesBaseFixture> {
  const whRes = await request(app.getHttpServer())
    .post('/api/v1/businessflow/warehouses')
    .set(headers)
    .send({ name: `WH ${tag}`, code: `WH-FIN-${tag}` })
    .expect(201);
  const warehouseId = whRes.body.data.id as string;

  const prodRes = await request(app.getHttpServer())
    .post('/api/v1/businessflow/products')
    .set(headers)
    .send({
      name: `Widget ${tag}`,
      hasVariants: false,
      sku: `SKU-FIN-${tag}`,
      sellingPrice: '50.00',
      costPrice: '25.00',
    })
    .expect(201);
  const variantId = prodRes.body.data.variants[0].id as string;

  await request(app.getHttpServer())
    .post('/api/v1/businessflow/inventory/adjustments')
    .set(headers)
    .send({
      warehouseId,
      productVariantId: variantId,
      quantityChange: openingStock,
      reason: 'Opening stock for finance security test',
    })
    .expect(201);

  const custRes = await request(app.getHttpServer())
    .post('/api/v1/businessflow/customers')
    .set(headers)
    .send({
      name: `Customer ${tag}`,
      email: `customer-${tag.toLowerCase()}@finance-sec.local`,
      billingAddress: `100 ${tag} Plaza`,
    })
    .expect(201);
  const customerId = custRes.body.data.id as string;

  const soRes = await request(app.getHttpServer())
    .post('/api/v1/businessflow/sales-orders')
    .set(headers)
    .send({
      customerId,
      warehouseId,
      orderDate: '2026-12-26',
      items: [{ productVariantId: variantId, quantity: orderQty, unitPrice: '50.00' }],
    })
    .expect(201);
  const salesOrderId = soRes.body.data.id as string;
  const salesOrderItemId = soRes.body.data.items[0].id as string;

  await request(app.getHttpServer())
    .post(`/api/v1/businessflow/sales-orders/${salesOrderId}/confirm`)
    .set(headers)
    .expect(200);

  return { warehouseId, variantId, customerId, salesOrderId, salesOrderItemId };
}

describe('Finance API Authentication & Cross-Company Isolation (Supertest)', () => {
  let app: INestApplication;
  let ownerPool: Pool;
  let ownerDb: ReturnType<typeof drizzle>;

  beforeAll(async () => {
    app = await createFinanceTestApp();
    ownerPool = new Pool({ connectionString: getTestMigrationUrl(), max: 2 });
    ownerDb = drizzle(ownerPool);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await app.close();
    await ownerPool.end();
  });

  it('rejects unauthenticated requests to all primary Finance endpoints with 401', async () => {
    const paths = [
      '/api/v1/finance/invoices',
      '/api/v1/finance/payments',
      '/api/v1/finance/expenses',
      '/api/v1/finance/expense-categories',
      '/api/v1/finance/dashboard',
    ];

    for (const path of paths) {
      await request(app.getHttpServer()).get(path).expect(401);
    }
  });

  it('isolates Company A resources from Company B across invoices, payments, expenses, receipts, and dashboard', async () => {
    const companyAId = await seedCompany(ownerDb, 'Finance Alpha Co', 'fin-alpha');
    const companyBId = await seedCompany(ownerDb, 'Finance Beta Co', 'fin-beta');
    const ownerA = await seedActor(app, ownerDb, companyAId, 'owner', 'owner-a', 'Owner A');
    const ownerB = await seedActor(app, ownerDb, companyBId, 'owner', 'owner-b', 'Owner B');

    const baseA = await seedConfirmedSalesBase(app, ownerA.headers, 'ALFA');

    // Company A creates SO-linked invoice, issues it, and records a payment.
    const soInvRes = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices/from-sales-order')
      .set(ownerA.headers)
      .send({
        salesOrderId: baseA.salesOrderId,
        issueDate: '2026-12-26',
        dueDate: '2027-01-25',
        items: [{ salesOrderItemId: baseA.salesOrderItemId, quantity: 4 }],
      })
      .expect(201);
    const soInvoiceAId = soInvRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${soInvoiceAId}/issue`)
      .set(ownerA.headers)
      .expect(200);

    const paymentARes = await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set(ownerA.headers)
      .send({
        invoiceId: soInvoiceAId,
        amount: '100.00',
        paymentDate: '2026-12-26',
        paymentMethod: 'BANK_TRANSFER',
        reference: 'TXN-ALPHA-001',
      })
      .expect(201);
    const paymentAId = paymentARes.body.data.id as string;

    // Company A creates a standalone draft invoice.
    const standaloneInvRes = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set(ownerA.headers)
      .send({
        customerId: baseA.customerId,
        issueDate: '2026-12-26',
        dueDate: '2027-01-25',
        items: [{ description: 'Advisory Retainer', quantity: 1, unitPrice: '250.00' }],
      })
      .expect(201);
    const standaloneInvoiceAId = standaloneInvRes.body.data.id as string;

    // Company A creates expense category, expense, and receipt file.
    const catARes = await request(app.getHttpServer())
      .post('/api/v1/finance/expense-categories')
      .set(ownerA.headers)
      .send({ name: 'Alpha Utilities', description: 'Power and internet' })
      .expect(201);
    const categoryAId = catARes.body.data.id as string;

    const expARes = await request(app.getHttpServer())
      .post('/api/v1/finance/expenses')
      .set(ownerA.headers)
      .send({
        categoryId: categoryAId,
        vendorName: 'Grid Power Co',
        description: 'December electricity bill',
        amount: '75.00',
        expenseDate: '2026-12-26',
      })
      .expect(201);
    const expenseAId = expARes.body.data.id as string;

    const presignARes = await request(app.getHttpServer())
      .post(`/api/v1/finance/expenses/${expenseAId}/receipt/presign`)
      .set(ownerA.headers)
      .send({
        fileName: 'alpha-receipt.pdf',
        mimeType: 'application/pdf',
        fileSize: 2048,
      })
      .expect(201);
    const receiptFileAId = presignARes.body.data.fileId as string;

    await request(app.getHttpServer())
      .post(`/api/v1/finance/expenses/${expenseAId}/receipt`)
      .set(ownerA.headers)
      .send({ fileId: receiptFileAId })
      .expect(200);

    // Company B creates its own category and expense for cross-tenant receipt attachment test.
    const catBRes = await request(app.getHttpServer())
      .post('/api/v1/finance/expense-categories')
      .set(ownerB.headers)
      .send({ name: 'Beta Travel' })
      .expect(201);
    const categoryBId = catBRes.body.data.id as string;

    const expBRes = await request(app.getHttpServer())
      .post('/api/v1/finance/expenses')
      .set(ownerB.headers)
      .send({
        categoryId: categoryBId,
        vendorName: 'City Transit',
        description: 'Courier fare',
        amount: '20.00',
        expenseDate: '2026-12-26',
      })
      .expect(201);
    const expenseBId = expBRes.body.data.id as string;

    // Company B attempting X-Company-Id spoofing -> 403 TENANT_ACCESS_DENIED.
    const spoofRes = await request(app.getHttpServer())
      .get('/api/v1/finance/invoices')
      .set({ Authorization: `Bearer ${ownerB.token}`, 'X-Company-Id': companyAId })
      .expect(403);
    expect(spoofRes.body.error.code).toBe('TENANT_ACCESS_DENIED');

    // Company B direct access & mutations on Company A resources -> 404.
    const notFoundChecks: Array<Promise<request.Response>> = [
      request(app.getHttpServer())
        .get(`/api/v1/finance/invoices/${standaloneInvoiceAId}`)
        .set(ownerB.headers),
      request(app.getHttpServer())
        .patch(`/api/v1/finance/invoices/${standaloneInvoiceAId}`)
        .set(ownerB.headers)
        .send({ notes: 'Cross-tenant edit' }),
      request(app.getHttpServer())
        .post(`/api/v1/finance/invoices/${standaloneInvoiceAId}/issue`)
        .set(ownerB.headers),
      request(app.getHttpServer())
        .post(`/api/v1/finance/invoices/${standaloneInvoiceAId}/void`)
        .set(ownerB.headers)
        .send({ reason: 'Cross-tenant void' }),
      request(app.getHttpServer())
        .get(`/api/v1/finance/payments/${paymentAId}`)
        .set(ownerB.headers),
      request(app.getHttpServer())
        .post(`/api/v1/finance/payments/${paymentAId}/void`)
        .set(ownerB.headers)
        .send({ reason: 'Cross-tenant void' }),
      request(app.getHttpServer())
        .get(`/api/v1/finance/expenses/${expenseAId}`)
        .set(ownerB.headers),
      request(app.getHttpServer())
        .patch(`/api/v1/finance/expenses/${expenseAId}`)
        .set(ownerB.headers)
        .send({ notes: 'Cross-tenant edit' }),
      request(app.getHttpServer())
        .post(`/api/v1/finance/expenses/${expenseAId}/record`)
        .set(ownerB.headers),
      request(app.getHttpServer())
        .post(`/api/v1/finance/expenses/${expenseAId}/void`)
        .set(ownerB.headers)
        .send({ reason: 'Cross-tenant void' }),
      request(app.getHttpServer())
        .post(`/api/v1/finance/expenses/${expenseAId}/receipt/presign`)
        .set(ownerB.headers)
        .send({ fileName: 'evil.pdf', mimeType: 'application/pdf', fileSize: 512 }),
      request(app.getHttpServer())
        .post(`/api/v1/finance/expenses/${expenseAId}/receipt`)
        .set(ownerB.headers)
        .send({ fileId: receiptFileAId }),
      // Cross-tenant file attach onto Company B's own expense -> 404.
      request(app.getHttpServer())
        .post(`/api/v1/finance/expenses/${expenseBId}/receipt`)
        .set(ownerB.headers)
        .send({ fileId: receiptFileAId }),
      // Linked invoices endpoint for Company A's sales order -> 404.
      request(app.getHttpServer())
        .get(`/api/v1/businessflow/sales-orders/${baseA.salesOrderId}/invoices`)
        .set(ownerB.headers),
    ];

    for (const check of notFoundChecks) {
      const res = await check;
      expect(res.status).toBe(404);
    }

    // Company B lists & dashboard contain zero Company A records.
    const invListB = await request(app.getHttpServer())
      .get('/api/v1/finance/invoices')
      .set(ownerB.headers)
      .expect(200);
    expect(invListB.body.data).toHaveLength(0);

    const payListB = await request(app.getHttpServer())
      .get('/api/v1/finance/payments')
      .set(ownerB.headers)
      .expect(200);
    expect(payListB.body.data).toHaveLength(0);

    const expListB = await request(app.getHttpServer())
      .get('/api/v1/finance/expenses')
      .set(ownerB.headers)
      .expect(200);
    expect((expListB.body.data as Array<{ id: string }>).map((e) => e.id)).toEqual([expenseBId]);

    const catListB = await request(app.getHttpServer())
      .get('/api/v1/finance/expense-categories')
      .set(ownerB.headers)
      .expect(200);
    expect((catListB.body.data as Array<{ id: string }>).map((c) => c.id)).toEqual([categoryBId]);

    const dashB = await request(app.getHttpServer())
      .get('/api/v1/finance/dashboard')
      .set(ownerB.headers)
      .expect(200);
    expect(dashB.body.data.totalInvoiced).toBe('0.00');
    expect(dashB.body.data.totalCollected).toBe('0.00');
    expect(dashB.body.data.totalRecordedExpenses).toBe('0.00');
    expect(dashB.body.data.recentPayments).toEqual([]);
    expect(dashB.body.data.recentExpenses.map((e: { id: string }) => e.id)).toEqual([expenseBId]);
    expect(dashB.body.data.topOverdueInvoices).toEqual([]);
  });
});

describe('Finance RBAC Matrix, Concurrency, Idempotency & OpenAPI (Supertest)', () => {
  let app: INestApplication;
  let ownerPool: Pool;
  let ownerDb: ReturnType<typeof drizzle>;

  beforeAll(async () => {
    app = await createFinanceTestApp();
    ownerPool = new Pool({ connectionString: getTestMigrationUrl(), max: 2 });
    ownerDb = drizzle(ownerPool);
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await app.close();
    await ownerPool.end();
  });

  it('enforces the RBAC matrix for Owner, Admin, Accountant, Manager, and Sales Staff', async () => {
    const companyId = await seedCompany(ownerDb, 'Finance RBAC Co', 'fin-rbac');
    const owner = await seedActor(app, ownerDb, companyId, 'owner', 'owner', 'Owner');
    const admin = await seedActor(app, ownerDb, companyId, 'admin', 'admin', 'Admin');
    const accountant = await seedActor(
      app,
      ownerDb,
      companyId,
      'accountant',
      'accountant',
      'Accountant',
    );
    const manager = await seedActor(app, ownerDb, companyId, 'manager', 'manager', 'Manager');
    const salesStaff = await seedActor(
      app,
      ownerDb,
      companyId,
      'sales_staff',
      'sales',
      'Sales Staff',
    );

    const base = await seedConfirmedSalesBase(app, owner.headers, 'RBAC');

    // Owner and Admin succeed across full finance lifecycle.
    for (const [label, actor] of [
      ['Owner', owner],
      ['Admin', admin],
    ] as const) {
      const invRes = await request(app.getHttpServer())
        .post('/api/v1/finance/invoices')
        .set(actor.headers)
        .send({
          customerId: base.customerId,
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          items: [{ description: `${label} Consulting`, quantity: 1, unitPrice: '100.00' }],
        })
        .expect(201);
      const invoiceId = invRes.body.data.id as string;

      await request(app.getHttpServer())
        .post(`/api/v1/finance/invoices/${invoiceId}/issue`)
        .set(actor.headers)
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/finance/payments')
        .set(actor.headers)
        .send({
          invoiceId,
          amount: '50.00',
          paymentDate: '2026-12-26',
          paymentMethod: 'CARD',
        })
        .expect(201);

      const catRes = await request(app.getHttpServer())
        .post('/api/v1/finance/expense-categories')
        .set(actor.headers)
        .send({ name: `${label} Operations` })
        .expect(201);
      const categoryId = catRes.body.data.id as string;

      const expRes = await request(app.getHttpServer())
        .post('/api/v1/finance/expenses')
        .set(actor.headers)
        .send({
          categoryId,
          vendorName: `${label} Vendor`,
          description: `${label} Expense`,
          amount: '30.00',
          expenseDate: '2026-12-26',
        })
        .expect(201);
      const expenseId = expRes.body.data.id as string;

      await request(app.getHttpServer())
        .post(`/api/v1/finance/expenses/${expenseId}/record`)
        .set(actor.headers)
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/v1/finance/dashboard')
        .set(actor.headers)
        .expect(200);
    }

    // Accountant: full finance write + BusinessFlow read-only + BusinessFlow write denied.
    const acctInvRes = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set(accountant.headers)
      .send({
        customerId: base.customerId,
        issueDate: '2026-12-26',
        dueDate: '2027-01-25',
        items: [{ description: 'Accountant Fee', quantity: 1, unitPrice: '80.00' }],
      })
      .expect(201);
    const acctInvId = acctInvRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${acctInvId}/issue`)
      .set(accountant.headers)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set(accountant.headers)
      .send({
        invoiceId: acctInvId,
        amount: '80.00',
        paymentDate: '2026-12-26',
        paymentMethod: 'BANK_TRANSFER',
      })
      .expect(201);

    const acctCatRes = await request(app.getHttpServer())
      .post('/api/v1/finance/expense-categories')
      .set(accountant.headers)
      .send({ name: 'Accountant Category' })
      .expect(201);
    const acctCatId = acctCatRes.body.data.id as string;

    const acctExpRes = await request(app.getHttpServer())
      .post('/api/v1/finance/expenses')
      .set(accountant.headers)
      .send({
        categoryId: acctCatId,
        vendorName: 'Cloud Host',
        description: 'Hosting bill',
        amount: '40.00',
        expenseDate: '2026-12-26',
      })
      .expect(201);
    const acctExpId = acctExpRes.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/finance/expenses/${acctExpId}/record`)
      .set(accountant.headers)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/finance/dashboard')
      .set(accountant.headers)
      .expect(200);

    const accountantReadPaths = [
      '/api/v1/businessflow/sales-orders',
      `/api/v1/businessflow/sales-orders/${base.salesOrderId}/invoices`,
      '/api/v1/businessflow/purchase-orders',
      '/api/v1/businessflow/customers',
      '/api/v1/businessflow/suppliers',
      '/api/v1/businessflow/dashboard',
    ];
    for (const path of accountantReadPaths) {
      await request(app.getHttpServer()).get(path).set(accountant.headers).expect(200);
    }

    const acctSoWriteRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/sales-orders')
      .set(accountant.headers)
      .send({
        customerId: base.customerId,
        warehouseId: base.warehouseId,
        orderDate: '2026-12-26',
        items: [{ productVariantId: base.variantId, quantity: 1, unitPrice: '50.00' }],
      })
      .expect(403);
    expect(acctSoWriteRes.body.error.code).toBe('PERMISSION_DENIED');

    const acctPoWriteRes = await request(app.getHttpServer())
      .post('/api/v1/businessflow/purchase-orders')
      .set(accountant.headers)
      .send({
        supplierId: randomUUID(),
        defaultWarehouseId: base.warehouseId,
        orderDate: '2026-12-26',
        items: [{ productVariantId: base.variantId, quantity: 1, unitCost: '25.00' }],
      })
      .expect(403);
    expect(acctPoWriteRes.body.error.code).toBe('PERMISSION_DENIED');

    // Manager: Finance read-only + linked SO invoices read; Finance writes denied.
    const managerReadPaths = [
      '/api/v1/finance/invoices',
      '/api/v1/finance/payments',
      '/api/v1/finance/expenses',
      '/api/v1/finance/expense-categories',
      '/api/v1/finance/dashboard',
      `/api/v1/businessflow/sales-orders/${base.salesOrderId}/invoices`,
    ];
    for (const path of managerReadPaths) {
      await request(app.getHttpServer()).get(path).set(manager.headers).expect(200);
    }

    const managerDeniedWrites: Array<Promise<request.Response>> = [
      request(app.getHttpServer())
        .post('/api/v1/finance/invoices')
        .set(manager.headers)
        .send({
          customerId: base.customerId,
          issueDate: '2026-12-26',
          dueDate: '2027-01-25',
          items: [{ description: 'Denied', quantity: 1, unitPrice: '10.00' }],
        }),
      request(app.getHttpServer())
        .post('/api/v1/finance/payments')
        .set(manager.headers)
        .send({
          invoiceId: acctInvId,
          amount: '10.00',
          paymentDate: '2026-12-26',
          paymentMethod: 'CASH',
        }),
      request(app.getHttpServer())
        .post('/api/v1/finance/expenses')
        .set(manager.headers)
        .send({
          categoryId: acctCatId,
          vendorName: 'Denied Vendor',
          description: 'Denied Expense',
          amount: '10.00',
          expenseDate: '2026-12-26',
        }),
      request(app.getHttpServer())
        .post('/api/v1/finance/expense-categories')
        .set(manager.headers)
        .send({ name: 'Denied Category' }),
    ];
    for (const reqPromise of managerDeniedWrites) {
      const res = await reqPromise;
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PERMISSION_DENIED');
    }

    // Sales Staff: can read SO details, denied finance routes AND linked SO invoices endpoint.
    await request(app.getHttpServer())
      .get(`/api/v1/businessflow/sales-orders/${base.salesOrderId}`)
      .set(salesStaff.headers)
      .expect(200);

    for (const deniedPath of [
      '/api/v1/finance/invoices',
      '/api/v1/finance/dashboard',
      `/api/v1/businessflow/sales-orders/${base.salesOrderId}/invoices`,
    ]) {
      const res = await request(app.getHttpServer())
        .get(deniedPath)
        .set(salesStaff.headers)
        .expect(403);
      expect(res.body.error.code).toBe('PERMISSION_DENIED');
    }
  });

  it('enforces Idempotency-Key replay/mismatch and prevents overpayment under concurrent POST /payments', async () => {
    const companyId = await seedCompany(ownerDb, 'Finance Idem Co', 'fin-idem');
    const owner = await seedActor(app, ownerDb, companyId, 'owner', 'idem-owner', 'Idem Owner');
    const base = await seedConfirmedSalesBase(app, owner.headers, 'IDEM');

    // 1. Idempotency for POST /finance/invoices/from-sales-order.
    const soKey = `so-inv-${randomUUID()}`;
    const soPayload = {
      salesOrderId: base.salesOrderId,
      issueDate: '2026-12-26',
      dueDate: '2027-01-25',
      items: [{ salesOrderItemId: base.salesOrderItemId, quantity: 2 }],
    };
    const soFirst = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices/from-sales-order')
      .set({ ...owner.headers, 'Idempotency-Key': soKey })
      .send(soPayload)
      .expect(201);
    const soInvoiceId = soFirst.body.data.id as string;

    const soReplay = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices/from-sales-order')
      .set({ ...owner.headers, 'Idempotency-Key': soKey })
      .send(soPayload)
      .expect(201);
    expect(soReplay.body.data.id).toBe(soInvoiceId);

    const soMismatch = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices/from-sales-order')
      .set({ ...owner.headers, 'Idempotency-Key': soKey })
      .send({
        ...soPayload,
        items: [{ salesOrderItemId: base.salesOrderItemId, quantity: 3 }],
      })
      .expect(409);
    expect(soMismatch.body.error.code).toBe('DUPLICATE_IDEMPOTENCY_KEY');

    // Create a second draft invoice to exercise mismatched :id on POST /invoices/:id/issue.
    const secondInvRes = await request(app.getHttpServer())
      .post('/api/v1/finance/invoices')
      .set(owner.headers)
      .send({
        customerId: base.customerId,
        issueDate: '2026-12-26',
        dueDate: '2027-01-25',
        items: [{ description: 'Race Invoice', quantity: 1, unitPrice: '100.00' }],
      })
      .expect(201);
    const raceInvoiceId = secondInvRes.body.data.id as string;

    // 2. Idempotency for POST /finance/invoices/:id/issue.
    const issueKey = `issue-${randomUUID()}`;
    const issueFirst = await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${soInvoiceId}/issue`)
      .set({ ...owner.headers, 'Idempotency-Key': issueKey })
      .expect(200);
    expect(issueFirst.body.data.id).toBe(soInvoiceId);
    expect(issueFirst.body.data.status).toBe('ISSUED');

    const issueReplay = await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${soInvoiceId}/issue`)
      .set({ ...owner.headers, 'Idempotency-Key': issueKey })
      .expect(200);
    expect(issueReplay.body.data.id).toBe(soInvoiceId);

    const issueMismatch = await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${raceInvoiceId}/issue`)
      .set({ ...owner.headers, 'Idempotency-Key': issueKey })
      .expect(409);
    expect(issueMismatch.body.error.code).toBe('DUPLICATE_IDEMPOTENCY_KEY');

    // 3. Idempotency for POST /finance/payments.
    const payKey = `pay-${randomUUID()}`;
    const payPayload = {
      invoiceId: soInvoiceId,
      amount: '40.00',
      paymentDate: '2026-12-26',
      paymentMethod: 'CASH' as const,
      reference: 'PAY-IDEM-001',
    };
    const payFirst = await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set({ ...owner.headers, 'Idempotency-Key': payKey })
      .send(payPayload)
      .expect(201);
    const paymentId = payFirst.body.data.id as string;

    const payReplay = await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set({ ...owner.headers, 'Idempotency-Key': payKey })
      .send(payPayload)
      .expect(201);
    expect(payReplay.body.data.id).toBe(paymentId);

    const payMismatch = await request(app.getHttpServer())
      .post('/api/v1/finance/payments')
      .set({ ...owner.headers, 'Idempotency-Key': payKey })
      .send({ ...payPayload, amount: '45.00' })
      .expect(409);
    expect(payMismatch.body.error.code).toBe('DUPLICATE_IDEMPOTENCY_KEY');

    // 4. Simultaneous payments of 60.00 on a 100.00 issued invoice -> exactly one 201 and one 409.
    await request(app.getHttpServer())
      .post(`/api/v1/finance/invoices/${raceInvoiceId}/issue`)
      .set(owner.headers)
      .expect(200);

    const [raceA, raceB] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/finance/payments')
        .set(owner.headers)
        .send({
          invoiceId: raceInvoiceId,
          amount: '60.00',
          paymentDate: '2026-12-26',
          paymentMethod: 'BANK_TRANSFER',
          reference: 'RACE-A',
        }),
      request(app.getHttpServer())
        .post('/api/v1/finance/payments')
        .set(owner.headers)
        .send({
          invoiceId: raceInvoiceId,
          amount: '60.00',
          paymentDate: '2026-12-26',
          paymentMethod: 'BANK_TRANSFER',
          reference: 'RACE-B',
        }),
    ]);

    expect([raceA.status, raceB.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const raceDetail = await request(app.getHttpServer())
      .get(`/api/v1/finance/invoices/${raceInvoiceId}`)
      .set(owner.headers)
      .expect(200);
    expect(raceDetail.body.data.status).toBe('PARTIALLY_PAID');
    expect(raceDetail.body.data.amountPaid).toBe('60.00');
    expect(raceDetail.body.data.amountDue).toBe('40.00');
    expect(raceDetail.body.data.payments).toHaveLength(1);
  });

  it('exposes all Finance endpoints and SO linked invoices endpoint in OpenAPI', () => {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('BusinessFlow + RoutePulse API')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();

    const rawDoc = SwaggerModule.createDocument(app, swaggerConfig);
    const cleanDoc = cleanupOpenApiDoc(rawDoc);

    expect(cleanDoc.paths).toBeDefined();
    expect(cleanDoc.paths['/api/v1/finance/invoices']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/finance/invoices/from-sales-order']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/finance/payments']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/finance/expenses']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/finance/expense-categories']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/finance/dashboard']).toBeDefined();
    expect(cleanDoc.paths['/api/v1/businessflow/sales-orders/{id}/invoices']).toBeDefined();
  });
});
