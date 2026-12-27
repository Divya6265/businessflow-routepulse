import { randomUUID } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../../common/filters/all-exceptions.filter';
import { DatabaseModule } from '../../infrastructure/database/database.module';
import { DatabaseService } from '../../infrastructure/database/database.service';
import * as schema from '../../infrastructure/database/schema';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AuditLogsModule } from '../../modules/audit-logs/audit-logs.module';
import { FilesModule } from '../../modules/files/files.module';
import { FilesService } from '../../modules/files/files.service';
import { ExpensesModule } from '../../modules/finance/expenses/expenses.module';
import { ExpensesService } from '../../modules/finance/expenses/expenses.service';
import { createTestRuntimeDatabaseService, resetTestDb } from '../helpers/test-db';

async function expectAppError(
  promise: Promise<unknown>,
  expected: { statusCode: number; code?: string },
): Promise<AppError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    const appError = err as AppError;
    expect(appError.statusCode).toBe(expected.statusCode);
    if (expected.code) {
      expect(appError.code).toBe(expected.code);
    }
    return appError;
  }
  throw new Error(
    `Expected AppError(${expected.statusCode}${expected.code ? `, ${expected.code}` : ''}) but promise resolved`,
  );
}

describe('ExpensesService — Categories, Lifecycle, Receipt Scope & Audits', () => {
  let pool: Pool;
  let dbService: DatabaseService;
  let moduleRef: TestingModule;
  let expensesService: ExpensesService;
  let filesService: FilesService;

  const stubStorageService = {
    bucket: 'test-bucket',
    createPresignedUploadUrl: async (
      key: string,
      mimeType: string,
      expiresInSeconds = 900,
    ) =>
      `https://storage.test.local/upload/${encodeURIComponent(key)}?contentType=${encodeURIComponent(mimeType)}&expiresIn=${expiresInSeconds}`,
    createPresignedDownloadUrl: async (key: string, expiresInSeconds = 900) =>
      `https://storage.test.local/download/${encodeURIComponent(key)}?expiresIn=${expiresInSeconds}`,
  };

  beforeAll(async () => {
    const runtime = createTestRuntimeDatabaseService({ max: 3 });
    pool = runtime.pool;
    dbService = runtime.dbService;

    moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, StorageModule, AuditLogsModule, FilesModule, ExpensesModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(dbService)
      .overrideProvider(StorageService)
      .useValue(stubStorageService)
      .compile();

    await moduleRef.init();

    expensesService = moduleRef.get(ExpensesService);
    filesService = moduleRef.get(FilesService);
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

    return { userId, companyId };
  }

  async function listAuditActions(companyId: string, entityType: string, entityId: string) {
    return dbService.runInTenantTransaction(companyId, async (tx) => {
      const rows = await tx
        .select({ action: schema.auditLogs.action })
        .from(schema.auditLogs)
        .where(
          and(
            eq(schema.auditLogs.companyId, companyId),
            eq(schema.auditLogs.entityType, entityType),
            eq(schema.auditLogs.entityId, entityId),
          ),
        );
      return rows.map((row) => row.action);
    });
  }

  it('supports expense category CRUD, case-insensitive uniqueness, and soft deletion preserving historical expenses', async () => {
    const companyA = await seedCompany('cat-a');
    const companyB = await seedCompany('cat-b');

    const travel = await expensesService.createCategory(
      companyA.companyId,
      companyA.userId,
      { name: 'Travel', description: 'Flights and hotels' },
      '127.0.0.1',
    );
    expect(travel.status).toBe('ACTIVE');
    expect(travel.name).toBe('Travel');

    // Case-insensitive duplicate rejected in same tenant
    await expectAppError(
      expensesService.createCategory(companyA.companyId, companyA.userId, {
        name: 'tRaVeL',
      }),
      { statusCode: 409, code: 'CONFLICT' },
    );

    // Same name allowed in another tenant
    const travelB = await expensesService.createCategory(companyB.companyId, companyB.userId, {
      name: 'travel',
    });
    expect(travelB.companyId).toBe(companyB.companyId);

    const fuel = await expensesService.createCategory(companyA.companyId, companyA.userId, {
      name: 'Fuel',
    });

    // Update to duplicate name rejected (case-insensitive)
    await expectAppError(
      expensesService.updateCategory(companyA.companyId, companyA.userId, fuel.id, {
        name: 'TRAVEL',
      }),
      { statusCode: 409, code: 'CONFLICT' },
    );

    // Update category metadata
    const updatedTravel = await expensesService.updateCategory(
      companyA.companyId,
      companyA.userId,
      travel.id,
      { name: 'Business Travel', description: 'Updated description' },
    );
    expect(updatedTravel.name).toBe('Business Travel');
    expect(updatedTravel.description).toBe('Updated description');

    // Create historical expense referencing category before soft-delete
    const expense = await expensesService.create(companyA.companyId, companyA.userId, {
      categoryId: travel.id,
      vendorName: 'Airways Inc',
      description: 'Client site visit',
      amount: '420.5',
      expenseDate: '2026-12-10',
    });
    expect(expense.amount).toBe('420.50');
    expect(expense.expenseNumber).toMatch(/^EXP-20261210-[0-9A-F]{6}$/);
    expect(expense.categoryName).toBe('Business Travel');

    // Soft-delete category
    const deletedResult = await expensesService.deleteCategory(
      companyA.companyId,
      companyA.userId,
      travel.id,
    );
    expect(deletedResult).toEqual({ deleted: true });

    // Soft-deleted category is excluded from list and cannot be updated/deleted again
    const listA = await expensesService.listCategories(companyA.companyId, {
      page: 1,
      limit: 20,
      sortBy: 'name',
      order: 'asc',
    });
    expect(listA.data.map((c) => c.id)).toEqual([fuel.id]);

    await expectAppError(
      expensesService.updateCategory(companyA.companyId, companyA.userId, travel.id, {
        name: 'Ghost',
      }),
      { statusCode: 404, code: 'RESOURCE_NOT_FOUND' },
    );

    // Historical expense still reads the soft-deleted category's name
    const fetched = await expensesService.getById(companyA.companyId, expense.id);
    expect(fetched.categoryId).toBe(travel.id);
    expect(fetched.categoryName).toBe('Business Travel');

    const listedExpenses = await expensesService.list(companyA.companyId, {
      page: 1,
      limit: 20,
      sortBy: 'created_at',
      order: 'desc',
    });
    expect(listedExpenses.data).toHaveLength(1);
    expect(listedExpenses.data[0].categoryName).toBe('Business Travel');

    // Re-creating a category with the same name works after soft-deletion
    const recreated = await expensesService.createCategory(companyA.companyId, companyA.userId, {
      name: 'business travel',
    });
    expect(recreated.id).not.toBe(travel.id);

    // Audit entries exist for category lifecycle
    const actions = await listAuditActions(companyA.companyId, 'expense_category', travel.id);
    expect(actions).toEqual(
      expect.arrayContaining([
        'expense_category.created',
        'expense_category.updated',
        'expense_category.deleted',
      ]),
    );
  });

  it('rejects creating expenses with inactive, soft-deleted, or cross-tenant categories and enforces expense lifecycle', async () => {
    const companyA = await seedCompany('life-a');
    const companyB = await seedCompany('life-b');

    const activeCat = await expensesService.createCategory(companyA.companyId, companyA.userId, {
      name: 'Office Supplies',
    });
    const inactiveCat = await expensesService.createCategory(companyA.companyId, companyA.userId, {
      name: 'Legacy',
    });
    await expensesService.updateCategory(companyA.companyId, companyA.userId, inactiveCat.id, {
      status: 'INACTIVE',
    });
    const deletedCat = await expensesService.createCategory(companyA.companyId, companyA.userId, {
      name: 'Obsolete',
    });
    await expensesService.deleteCategory(companyA.companyId, companyA.userId, deletedCat.id);

    const catB = await expensesService.createCategory(companyB.companyId, companyB.userId, {
      name: 'B Only',
    });

    for (const invalidCategoryId of [inactiveCat.id, deletedCat.id, catB.id]) {
      await expectAppError(
        expensesService.create(companyA.companyId, companyA.userId, {
          categoryId: invalidCategoryId,
          vendorName: 'Vendor',
          description: 'Invalid category expense',
          amount: '50.00',
          expenseDate: '2026-12-12',
        }),
        { statusCode: 404, code: 'RESOURCE_NOT_FOUND' },
      );
    }

    // Create DRAFT expense with explicit number and reject duplicate expenseNumber
    const draft1 = await expensesService.create(companyA.companyId, companyA.userId, {
      categoryId: activeCat.id,
      expenseNumber: 'EXP-MANUAL-001',
      vendorName: 'Staple Corp',
      description: 'Paper and ink',
      amount: '100',
      expenseDate: '2026-12-12',
    });
    expect(draft1.status).toBe('DRAFT');
    expect(draft1.amount).toBe('100.00');

    await expectAppError(
      expensesService.create(companyA.companyId, companyA.userId, {
        categoryId: activeCat.id,
        expenseNumber: 'EXP-MANUAL-001',
        vendorName: 'Staple Corp',
        description: 'Duplicate number',
        amount: '25.00',
        expenseDate: '2026-12-12',
      }),
      { statusCode: 409, code: 'CONFLICT' },
    );

    // Edit DRAFT succeeds
    const edited = await expensesService.update(companyA.companyId, companyA.userId, draft1.id, {
      vendorName: 'Staple Co.',
      amount: '125.75',
      reference: 'INV-998',
    });
    expect(edited.vendorName).toBe('Staple Co.');
    expect(edited.amount).toBe('125.75');
    expect(edited.reference).toBe('INV-998');

    // Record transitions DRAFT -> RECORDED
    const recorded = await expensesService.record(companyA.companyId, companyA.userId, draft1.id);
    expect(recorded.status).toBe('RECORDED');
    expect(recorded.recordedAt).not.toBeNull();

    // Recording twice fails (409)
    await expectAppError(
      expensesService.record(companyA.companyId, companyA.userId, draft1.id),
      { statusCode: 409, code: 'INVALID_STATUS_TRANSITION' },
    );

    // Editing a RECORDED expense fails (409)
    await expectAppError(
      expensesService.update(companyA.companyId, companyA.userId, draft1.id, {
        amount: '999.99',
      }),
      { statusCode: 409, code: 'INVALID_STATUS_TRANSITION' },
    );

    // Cross-tenant access fails (404)
    await expectAppError(expensesService.getById(companyB.companyId, draft1.id), {
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
    });
    await expectAppError(
      expensesService.voidExpense(companyB.companyId, companyB.userId, draft1.id, {
        reason: 'Sneaky',
      }),
      { statusCode: 404, code: 'RESOURCE_NOT_FOUND' },
    );

    // Voiding RECORDED expense succeeds
    const voided1 = await expensesService.voidExpense(
      companyA.companyId,
      companyA.userId,
      draft1.id,
      { reason: 'Duplicate entry' },
    );
    expect(voided1.status).toBe('VOIDED');
    expect(voided1.voidedAt).not.toBeNull();
    expect(voided1.voidReason).toBe('Duplicate entry');

    // Voiding twice fails (409)
    await expectAppError(
      expensesService.voidExpense(companyA.companyId, companyA.userId, draft1.id, {
        reason: 'Second void',
      }),
      { statusCode: 409, code: 'INVALID_STATUS_TRANSITION' },
    );

    // Voiding DRAFT expense also succeeds
    const draft2 = await expensesService.create(companyA.companyId, companyA.userId, {
      categoryId: activeCat.id,
      vendorName: 'Utility Co',
      description: 'Draft bill',
      amount: '80.00',
      expenseDate: '2026-12-15',
    });
    const voided2 = await expensesService.voidExpense(
      companyA.companyId,
      companyA.userId,
      draft2.id,
      { reason: 'Entered in error' },
    );
    expect(voided2.status).toBe('VOIDED');

    // Filters work properly
    const voidedList = await expensesService.list(companyA.companyId, {
      page: 1,
      limit: 20,
      status: 'VOIDED',
      from: '2026-12-14',
      to: '2026-12-16',
      search: 'Utility',
      sortBy: 'expense_date',
      order: 'asc',
    });
    expect(voidedList.data.map((e) => e.id)).toEqual([draft2.id]);

    const actions = await listAuditActions(companyA.companyId, 'expense', draft1.id);
    expect(actions).toEqual(
      expect.arrayContaining([
        'expense.created',
        'expense.updated',
        'expense.recorded',
        'expense.voided',
      ]),
    );
  });

  it('presigns and attaches expense receipts with strict tenant and scope checks and blocks voided expenses', async () => {
    const companyA = await seedCompany('rec-a');
    const companyB = await seedCompany('rec-b');

    const catA = await expensesService.createCategory(companyA.companyId, companyA.userId, {
      name: 'Software',
    });
    const catB = await expensesService.createCategory(companyB.companyId, companyB.userId, {
      name: 'Software',
    });

    const expA1 = await expensesService.create(companyA.companyId, companyA.userId, {
      categoryId: catA.id,
      vendorName: 'Cloud Host',
      description: 'Monthly servers',
      amount: '250.00',
      expenseDate: '2026-12-20',
    });
    const expA2 = await expensesService.create(companyA.companyId, companyA.userId, {
      categoryId: catA.id,
      vendorName: 'SaaS Tool',
      description: 'Team licenses',
      amount: '99.00',
      expenseDate: '2026-12-21',
    });
    const expB = await expensesService.create(companyB.companyId, companyB.userId, {
      categoryId: catB.id,
      vendorName: 'Vendor B',
      description: 'Company B expense',
      amount: '300.00',
      expenseDate: '2026-12-21',
    });

    // Presign receipt for expA1
    const presignA1 = await expensesService.presignReceipt(
      companyA.companyId,
      companyA.userId,
      expA1.id,
      {
        fileName: 'cloud-receipt.pdf',
        mimeType: 'application/pdf',
        fileSize: 2048,
      },
    );
    const expectedPrefix = `companies/${companyA.companyId}/expenses/${expA1.id}/receipt/`;
    expect(presignA1.objectKey.startsWith(expectedPrefix)).toBe(true);
    expect(presignA1.uploadUrl).toContain(encodeURIComponent(presignA1.objectKey));
    expect(presignA1.mimeType).toBe('application/pdf');
    expect(presignA1.fileSize).toBe(2048);

    // Presign receipt for expA2 and Company B
    const presignA2 = await expensesService.presignReceipt(
      companyA.companyId,
      companyA.userId,
      expA2.id,
      {
        fileName: 'saas-receipt.png',
        mimeType: 'image/png',
        fileSize: 1024,
      },
    );
    const presignB = await expensesService.presignReceipt(
      companyB.companyId,
      companyB.userId,
      expB.id,
      {
        fileName: 'b-receipt.pdf',
        mimeType: 'application/pdf',
        fileSize: 512,
      },
    );

    // Create a delivery-proof scoped file in Company A
    const podUpload = await dbService.runInTenantTransaction(companyA.companyId, (tx) =>
      filesService.createPresignedDeliveryProofUpload(tx, {
        companyId: companyA.companyId,
        userId: companyA.userId,
        deliveryId: randomUUID(),
        fileName: 'pod.png',
        mimeType: 'image/png',
        fileSize: 1500,
      }),
    );

    // Reject delivery-proof scoped file on expA1
    await expectAppError(
      expensesService.attachReceipt(companyA.companyId, companyA.userId, expA1.id, {
        fileId: podUpload.file.id,
      }),
      { statusCode: 403, code: 'PERMISSION_DENIED' },
    );

    // Reject another expense's file on expA1
    await expectAppError(
      expensesService.attachReceipt(companyA.companyId, companyA.userId, expA1.id, {
        fileId: presignA2.fileId,
      }),
      { statusCode: 403, code: 'PERMISSION_DENIED' },
    );

    // Reject Company B's file on expA1 (404 via tenant isolation)
    await expectAppError(
      expensesService.attachReceipt(companyA.companyId, companyA.userId, expA1.id, {
        fileId: presignB.fileId,
      }),
      { statusCode: 404, code: 'RESOURCE_NOT_FOUND' },
    );

    // Record expA1 first, then confirm attaching its own receipt still works
    await expensesService.record(companyA.companyId, companyA.userId, expA1.id);

    const attached = await expensesService.attachReceipt(
      companyA.companyId,
      companyA.userId,
      expA1.id,
      { fileId: presignA1.fileId },
    );
    expect(attached.receiptFileId).toBe(presignA1.fileId);
    expect(attached.receipt).toEqual({
      id: presignA1.fileId,
      originalName: 'cloud-receipt.pdf',
      mimeType: 'application/pdf',
      fileSize: 2048,
      downloadUrl: expect.stringContaining(encodeURIComponent(presignA1.objectKey)),
    });

    // getById returns receipt metadata and presigned downloadUrl
    const reloaded = await expensesService.getById(companyA.companyId, expA1.id);
    expect(reloaded.receipt?.id).toBe(presignA1.fileId);
    expect(reloaded.receipt?.downloadUrl).toContain('https://storage.test.local/download/');

    // Void expA2 and confirm presign and attach are rejected (409)
    await expensesService.voidExpense(companyA.companyId, companyA.userId, expA2.id, {
      reason: 'Cancelled order',
    });
    await expectAppError(
      expensesService.presignReceipt(companyA.companyId, companyA.userId, expA2.id, {
        fileName: 'late.pdf',
        mimeType: 'application/pdf',
        fileSize: 100,
      }),
      { statusCode: 409, code: 'INVALID_STATUS_TRANSITION' },
    );
    await expectAppError(
      expensesService.attachReceipt(companyA.companyId, companyA.userId, expA2.id, {
        fileId: presignA2.fileId,
      }),
      { statusCode: 409, code: 'INVALID_STATUS_TRANSITION' },
    );

    const actions = await listAuditActions(companyA.companyId, 'expense', expA1.id);
    expect(actions).toContain('expense.receipt_attached');
  });
});
