import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  normalizeMoneyString,
  parseMoneyToMinorUnits,
  type AllowedReceiptMimeType,
  type AttachExpenseReceiptInput,
  type CreateExpenseCategoryInput,
  type CreateExpenseInput,
  type ExpenseCategoryQuery,
  type ExpenseCategoryStatus,
  type ExpenseCategorySummary,
  type ExpenseDetail,
  type ExpenseQuery,
  type ExpenseReceiptFile,
  type ExpenseStatus,
  type ExpenseSummary,
  type PaginationMeta,
  type PresignedUploadResponse,
  type PresignExpenseReceiptInput,
  type UpdateExpenseCategoryInput,
  type UpdateExpenseInput,
  type VoidExpenseInput,
} from '@workspace/shared';
import { and, asc, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import { expenseCategories, expenses } from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { type FileRecord, FilesService } from '../../files/files.service';

function generateExpenseNumber(expenseDate: string): string {
  const compactDate = expenseDate.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `EXP-${compactDate}-${suffix}`;
}

function toCategorySummary(row: typeof expenseCategories.$inferSelect): ExpenseCategorySummary {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    description: row.description ?? null,
    status: row.status as ExpenseCategoryStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toExpenseSummary(
  expense: typeof expenses.$inferSelect,
  categoryName: string,
): ExpenseSummary {
  return {
    id: expense.id,
    companyId: expense.companyId,
    categoryId: expense.categoryId,
    categoryName,
    expenseNumber: expense.expenseNumber,
    vendorName: expense.vendorName,
    description: expense.description,
    amount: expense.amount,
    expenseDate: expense.expenseDate,
    reference: expense.reference ?? null,
    notes: expense.notes ?? null,
    status: expense.status as ExpenseStatus,
    receiptFileId: expense.receiptFileId ?? null,
    voidedAt: expense.voidedAt ? expense.voidedAt.toISOString() : null,
    voidReason: expense.voidReason ?? null,
    recordedAt: expense.recordedAt ? expense.recordedAt.toISOString() : null,
    createdBy: expense.createdBy ?? null,
    createdAt: expense.createdAt.toISOString(),
    updatedAt: expense.updatedAt.toISOString(),
  };
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
    private readonly filesService: FilesService,
  ) {}

  private normalizeAmountOrThrow(value: string): string {
    try {
      const normalized = normalizeMoneyString(value);
      if (parseMoneyToMinorUnits(normalized) <= 0n) {
        throw new Error('Amount must be greater than 0.00');
      }
      return normalized;
    } catch (error) {
      throw new AppError(
        'VALIDATION_ERROR',
        422,
        error instanceof Error ? error.message : 'Invalid expense amount.',
      );
    }
  }

  private async loadActiveCategoryOrThrow(
    tx: DrizzleTx,
    companyId: string,
    categoryId: string,
  ): Promise<{ id: string; name: string }> {
    const [category] = await tx
      .select({
        id: expenseCategories.id,
        name: expenseCategories.name,
      })
      .from(expenseCategories)
      .where(
        and(
          eq(expenseCategories.companyId, companyId),
          eq(expenseCategories.id, categoryId),
          eq(expenseCategories.status, 'ACTIVE'),
          isNull(expenseCategories.deletedAt),
        ),
      )
      .limit(1);

    if (!category) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active expense category not found.');
    }

    return category;
  }

  private async loadCategoryName(
    tx: DrizzleTx,
    companyId: string,
    categoryId: string,
  ): Promise<string> {
    const [category] = await tx
      .select({ name: expenseCategories.name })
      .from(expenseCategories)
      .where(
        and(
          eq(expenseCategories.companyId, companyId),
          eq(expenseCategories.id, categoryId),
        ),
      )
      .limit(1);

    if (!category) {
      throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense category not found.');
    }

    return category.name;
  }

  private async buildExpenseDetail(
    tx: DrizzleTx,
    companyId: string,
    expense: typeof expenses.$inferSelect,
    categoryName: string,
    preloadedFile?: FileRecord | null,
  ): Promise<ExpenseDetail> {
    let receipt: ExpenseReceiptFile | null = null;

    if (expense.receiptFileId) {
      const file =
        preloadedFile && preloadedFile.id === expense.receiptFileId
          ? preloadedFile
          : await this.filesService.getAuthorizedFile(tx, companyId, expense.receiptFileId);
      const [withUrl] = await this.filesService.attachDownloadUrls([
        { id: file.id, storageKey: file.storageKey },
      ]);

      receipt = {
        id: file.id,
        originalName: file.originalName,
        mimeType: file.mimeType,
        fileSize: file.fileSize,
        downloadUrl: withUrl.downloadUrl,
      };
    }

    return {
      ...toExpenseSummary(expense, categoryName),
      receipt,
    };
  }

  // Expense Categories

  async listCategories(
    companyId: string,
    query: ExpenseCategoryQuery,
  ): Promise<{ data: ExpenseCategorySummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [
        eq(expenseCategories.companyId, companyId),
        isNull(expenseCategories.deletedAt),
      ];

      if (query.status) {
        conditions.push(eq(expenseCategories.status, query.status));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(expenseCategories.name, pattern),
            ilike(expenseCategories.description, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(expenseCategories)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'created_at'
          ? expenseCategories.createdAt
          : query.sortBy === 'updated_at'
            ? expenseCategories.updatedAt
            : expenseCategories.name;

      const rows = await tx
        .select()
        .from(expenseCategories)
        .where(whereClause)
        .orderBy(
          query.order === 'asc' ? asc(sortColumn) : desc(sortColumn),
          asc(expenseCategories.id),
        )
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(toCategorySummary),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async createCategory(
    companyId: string,
    userId: string,
    input: CreateExpenseCategoryInput,
    ipAddress?: string | null,
  ): Promise<ExpenseCategorySummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [created] = await tx
          .insert(expenseCategories)
          .values({
            companyId,
            name: input.name.trim(),
            description: input.description ?? null,
            status: 'ACTIVE',
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'expense_category.created',
          entityType: 'expense_category',
          entityId: created.id,
          newValues: {
            name: created.name,
            description: created.description,
            status: created.status,
          },
          ipAddress: ipAddress ?? null,
        });

        return toCategorySummary(created);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'Expense category name already exists.');
      }
      throw error;
    }
  }

  async updateCategory(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateExpenseCategoryInput,
    ipAddress?: string | null,
  ): Promise<ExpenseCategorySummary> {
    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(expenseCategories)
          .where(
            and(
              eq(expenseCategories.companyId, companyId),
              eq(expenseCategories.id, id),
              isNull(expenseCategories.deletedAt),
            ),
          )
          .for('update');

        if (!existing) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense category not found.');
        }

        const now = new Date();
        const updateSet: Partial<typeof expenseCategories.$inferInsert> = {
          updatedAt: now,
        };

        if (input.name !== undefined) {
          updateSet.name = input.name.trim();
        }
        if (input.description !== undefined) {
          updateSet.description = input.description ?? null;
        }
        if (input.status !== undefined) {
          updateSet.status = input.status;
        }

        const [updated] = await tx
          .update(expenseCategories)
          .set(updateSet)
          .where(
            and(
              eq(expenseCategories.companyId, companyId),
              eq(expenseCategories.id, id),
              isNull(expenseCategories.deletedAt),
            ),
          )
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'expense_category.updated',
          entityType: 'expense_category',
          entityId: id,
          oldValues: {
            name: existing.name,
            description: existing.description,
            status: existing.status,
          },
          newValues: {
            name: updated.name,
            description: updated.description,
            status: updated.status,
          },
          ipAddress: ipAddress ?? null,
        });

        return toCategorySummary(updated);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'Expense category name already exists.');
      }
      throw error;
    }
  }

  async deleteCategory(
    companyId: string,
    userId: string,
    id: string,
    ipAddress?: string | null,
  ): Promise<{ deleted: true }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(expenseCategories)
        .where(
          and(
            eq(expenseCategories.companyId, companyId),
            eq(expenseCategories.id, id),
            isNull(expenseCategories.deletedAt),
          ),
        )
        .for('update');

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense category not found.');
      }

      const now = new Date();
      await tx
        .update(expenseCategories)
        .set({
          deletedAt: now,
          status: 'INACTIVE',
          updatedAt: now,
        })
        .where(
          and(
            eq(expenseCategories.companyId, companyId),
            eq(expenseCategories.id, id),
            isNull(expenseCategories.deletedAt),
          ),
        );

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'expense_category.deleted',
        entityType: 'expense_category',
        entityId: id,
        oldValues: {
          name: existing.name,
          status: existing.status,
          deletedAt: null,
        },
        newValues: {
          status: 'INACTIVE',
          deletedAt: now.toISOString(),
        },
        ipAddress: ipAddress ?? null,
      });

      return { deleted: true };
    });
  }

  // Expenses

  async list(
    companyId: string,
    query: ExpenseQuery,
  ): Promise<{ data: ExpenseSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(expenses.companyId, companyId)];

      if (query.status) {
        conditions.push(eq(expenses.status, query.status));
      }
      if (query.categoryId) {
        conditions.push(eq(expenses.categoryId, query.categoryId));
      }
      if (query.from) {
        conditions.push(gte(expenses.expenseDate, query.from));
      }
      if (query.to) {
        conditions.push(lte(expenses.expenseDate, query.to));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(expenses.expenseNumber, pattern),
            ilike(expenses.vendorName, pattern),
            ilike(expenses.description, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(expenses)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'expense_date'
          ? expenses.expenseDate
          : query.sortBy === 'expense_number'
            ? expenses.expenseNumber
            : query.sortBy === 'amount'
              ? expenses.amount
              : expenses.createdAt;

      // Intentionally do not filter out soft-deleted categories so historical expenses stay readable.
      const rows = await tx
        .select({
          expense: expenses,
          categoryName: expenseCategories.name,
        })
        .from(expenses)
        .innerJoin(
          expenseCategories,
          and(
            eq(expenseCategories.companyId, companyId),
            eq(expenseCategories.id, expenses.categoryId),
          ),
        )
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(expenses.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(({ expense, categoryName }) => toExpenseSummary(expense, categoryName)),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getById(companyId: string, id: string): Promise<ExpenseDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select({
          expense: expenses,
          categoryName: expenseCategories.name,
        })
        .from(expenses)
        .innerJoin(
          expenseCategories,
          and(
            eq(expenseCategories.companyId, companyId),
            eq(expenseCategories.id, expenses.categoryId),
          ),
        )
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense not found.');
      }

      return this.buildExpenseDetail(tx, companyId, row.expense, row.categoryName);
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateExpenseInput,
    ipAddress?: string | null,
  ): Promise<ExpenseDetail> {
    const normalizedAmount = this.normalizeAmountOrThrow(input.amount);

    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const category = await this.loadActiveCategoryOrThrow(tx, companyId, input.categoryId);
        const expenseNumber =
          input.expenseNumber?.trim() || generateExpenseNumber(input.expenseDate);

        const [created] = await tx
          .insert(expenses)
          .values({
            companyId,
            categoryId: category.id,
            expenseNumber,
            vendorName: input.vendorName.trim(),
            description: input.description.trim(),
            amount: normalizedAmount,
            expenseDate: input.expenseDate,
            status: 'DRAFT',
            reference: input.reference ?? null,
            notes: input.notes ?? null,
            createdBy: userId,
          })
          .returning();

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'expense.created',
          entityType: 'expense',
          entityId: created.id,
          newValues: {
            expenseNumber: created.expenseNumber,
            categoryId: created.categoryId,
            vendorName: created.vendorName,
            amount: created.amount,
            expenseDate: created.expenseDate,
            status: created.status,
          },
          ipAddress: ipAddress ?? null,
        });

        return this.buildExpenseDetail(tx, companyId, created, category.name);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'An expense with this number already exists.');
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateExpenseInput,
    ipAddress?: string | null,
  ): Promise<ExpenseDetail> {
    const normalizedAmount =
      input.amount !== undefined ? this.normalizeAmountOrThrow(input.amount) : undefined;

    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [expense] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .for('update');

      if (!expense) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense not found.');
      }

      if (expense.status !== 'DRAFT') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Cannot update expense in status ${expense.status}.`,
        );
      }

      let categoryName: string;
      if (input.categoryId !== undefined && input.categoryId !== expense.categoryId) {
        const category = await this.loadActiveCategoryOrThrow(tx, companyId, input.categoryId);
        categoryName = category.name;
      } else {
        categoryName = await this.loadCategoryName(tx, companyId, expense.categoryId);
      }

      const now = new Date();
      const updateSet: Partial<typeof expenses.$inferInsert> = {
        updatedAt: now,
      };

      if (input.categoryId !== undefined) {
        updateSet.categoryId = input.categoryId;
      }
      if (input.vendorName !== undefined) {
        updateSet.vendorName = input.vendorName.trim();
      }
      if (input.description !== undefined) {
        updateSet.description = input.description.trim();
      }
      if (normalizedAmount !== undefined) {
        updateSet.amount = normalizedAmount;
      }
      if (input.expenseDate !== undefined) {
        updateSet.expenseDate = input.expenseDate;
      }
      if (input.reference !== undefined) {
        updateSet.reference = input.reference ?? null;
      }
      if (input.notes !== undefined) {
        updateSet.notes = input.notes ?? null;
      }

      const [updated] = await tx
        .update(expenses)
        .set(updateSet)
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'expense.updated',
        entityType: 'expense',
        entityId: id,
        oldValues: {
          categoryId: expense.categoryId,
          vendorName: expense.vendorName,
          description: expense.description,
          amount: expense.amount,
          expenseDate: expense.expenseDate,
          reference: expense.reference,
          notes: expense.notes,
        },
        newValues: {
          categoryId: updated.categoryId,
          vendorName: updated.vendorName,
          description: updated.description,
          amount: updated.amount,
          expenseDate: updated.expenseDate,
          reference: updated.reference,
          notes: updated.notes,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildExpenseDetail(tx, companyId, updated, categoryName);
    });
  }

  async record(
    companyId: string,
    userId: string,
    id: string,
    ipAddress?: string | null,
  ): Promise<ExpenseDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [expense] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .for('update');

      if (!expense) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense not found.');
      }

      if (expense.status !== 'DRAFT') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Cannot record expense in status ${expense.status}.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(expenses)
        .set({
          status: 'RECORDED',
          recordedAt: now,
          updatedAt: now,
        })
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .returning();

      const categoryName = await this.loadCategoryName(tx, companyId, updated.categoryId);

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'expense.recorded',
        entityType: 'expense',
        entityId: id,
        oldValues: { status: expense.status },
        newValues: {
          status: updated.status,
          recordedAt: now.toISOString(),
          amount: updated.amount,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildExpenseDetail(tx, companyId, updated, categoryName);
    });
  }

  async voidExpense(
    companyId: string,
    userId: string,
    id: string,
    input: VoidExpenseInput,
    ipAddress?: string | null,
  ): Promise<ExpenseDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [expense] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .for('update');

      if (!expense) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense not found.');
      }

      if (expense.status !== 'DRAFT' && expense.status !== 'RECORDED') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Cannot void expense in status ${expense.status}.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(expenses)
        .set({
          status: 'VOIDED',
          voidedAt: now,
          voidReason: input.reason ?? null,
          updatedAt: now,
        })
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .returning();

      const categoryName = await this.loadCategoryName(tx, companyId, updated.categoryId);

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'expense.voided',
        entityType: 'expense',
        entityId: id,
        oldValues: { status: expense.status },
        newValues: {
          status: updated.status,
          voidedAt: now.toISOString(),
          voidReason: updated.voidReason,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildExpenseDetail(tx, companyId, updated, categoryName);
    });
  }

  async presignReceipt(
    companyId: string,
    userId: string,
    id: string,
    input: PresignExpenseReceiptInput,
  ): Promise<PresignedUploadResponse> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [expense] = await tx
        .select({ id: expenses.id, status: expenses.status })
        .from(expenses)
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .limit(1);

      if (!expense) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense not found.');
      }

      if (expense.status === 'VOIDED') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          'Cannot upload a receipt for a voided expense.',
        );
      }

      const result = await this.filesService.createPresignedExpenseReceiptUpload(tx, {
        companyId,
        userId,
        expenseId: id,
        fileName: input.fileName,
        mimeType: input.mimeType,
        fileSize: input.fileSize,
      });

      return {
        fileId: result.file.id,
        objectKey: result.file.storageKey,
        uploadUrl: result.uploadUrl,
        mimeType: result.file.mimeType as AllowedReceiptMimeType,
        fileSize: result.file.fileSize,
        expiresAt: new Date(Date.now() + result.expiresInSeconds * 1000).toISOString(),
      };
    });
  }

  async attachReceipt(
    companyId: string,
    userId: string,
    id: string,
    input: AttachExpenseReceiptInput,
    ipAddress?: string | null,
  ): Promise<ExpenseDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [expense] = await tx
        .select()
        .from(expenses)
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .for('update');

      if (!expense) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Expense not found.');
      }

      if (expense.status === 'VOIDED') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          'Cannot attach a receipt to a voided expense.',
        );
      }

      const file = await this.filesService.getAuthorizedFile(tx, companyId, input.fileId);
      const expectedPrefix = `companies/${companyId}/expenses/${id}/receipt/`;
      const isValidScope =
        file.storageKey.startsWith(expectedPrefix) &&
        file.storageKey.length > expectedPrefix.length &&
        !file.storageKey.slice(expectedPrefix.length).includes('/');

      if (!isValidScope) {
        throw new AppError(
          'PERMISSION_DENIED',
          403,
          'File does not belong to this expense receipt scope.',
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(expenses)
        .set({
          receiptFileId: file.id,
          updatedAt: now,
        })
        .where(and(eq(expenses.companyId, companyId), eq(expenses.id, id)))
        .returning();

      const categoryName = await this.loadCategoryName(tx, companyId, updated.categoryId);

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'expense.receipt_attached',
        entityType: 'expense',
        entityId: id,
        oldValues: { receiptFileId: expense.receiptFileId ?? null },
        newValues: {
          receiptFileId: file.id,
          fileName: file.originalName,
          mimeType: file.mimeType,
          fileSize: file.fileSize,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildExpenseDetail(tx, companyId, updated, categoryName, file);
    });
  }
}
