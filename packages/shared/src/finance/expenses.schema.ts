import { z } from 'zod';
import { ExpenseCategoryStatusSchema, ExpenseStatusSchema } from '../common/enums';
import { PositiveMoneyStringSchema } from '../common/money';
import { PaginationQuerySchema } from '../common/pagination.schema';
import { InvoiceDateSchema } from './invoices.schema';

// Matches ALLOWED_POD_MIME_TYPES and MAX_POD_FILE_BYTES without coupling finance to routepulse.
export const ALLOWED_RECEIPT_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
] as const;
export type AllowedReceiptMimeType = (typeof ALLOWED_RECEIPT_MIME_TYPES)[number];

export const MAX_RECEIPT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

// Expense Categories
export const CreateExpenseCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(120),
  description: z.string().trim().max(500).nullable().optional(),
});
export type CreateExpenseCategoryInput = z.infer<typeof CreateExpenseCategorySchema>;

export const UpdateExpenseCategorySchema = z
  .object({
    name: z.string().trim().min(1, 'Category name cannot be empty').max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    status: ExpenseCategoryStatusSchema.optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.description !== undefined || v.status !== undefined,
    { message: 'At least one expense category field must be provided' },
  );
export type UpdateExpenseCategoryInput = z.infer<typeof UpdateExpenseCategorySchema>;

export const ExpenseCategoryQuerySchema = PaginationQuerySchema.extend({
  status: ExpenseCategoryStatusSchema.optional(),
  sortBy: z.enum(['name', 'created_at', 'updated_at']).default('name'),
});
export type ExpenseCategoryQuery = z.infer<typeof ExpenseCategoryQuerySchema>;

export const ExpenseCategorySummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  status: ExpenseCategoryStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ExpenseCategorySummary = z.infer<typeof ExpenseCategorySummarySchema>;

// Expenses (receipt upload/attach is a separate post-creation flow)
export const CreateExpenseSchema = z.object({
  categoryId: z.string().uuid('Expense category is required'),
  expenseNumber: z.string().trim().min(1).max(60).optional(),
  vendorName: z.string().trim().min(1, 'Vendor name is required').max(160),
  description: z.string().trim().min(1, 'Description is required').max(500),
  amount: PositiveMoneyStringSchema,
  expenseDate: InvoiceDateSchema,
  reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
export type CreateExpenseInput = z.infer<typeof CreateExpenseSchema>;

export const UpdateExpenseSchema = z
  .object({
    categoryId: z.string().uuid('Invalid expense category ID').optional(),
    vendorName: z.string().trim().min(1, 'Vendor name cannot be empty').max(160).optional(),
    description: z.string().trim().min(1, 'Description cannot be empty').max(500).optional(),
    amount: PositiveMoneyStringSchema.optional(),
    expenseDate: InvoiceDateSchema.optional(),
    reference: z.string().trim().max(120).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(
    (v) =>
      v.categoryId !== undefined ||
      v.vendorName !== undefined ||
      v.description !== undefined ||
      v.amount !== undefined ||
      v.expenseDate !== undefined ||
      v.reference !== undefined ||
      v.notes !== undefined,
    { message: 'At least one expense field must be provided' },
  );
export type UpdateExpenseInput = z.infer<typeof UpdateExpenseSchema>;

export const VoidExpenseSchema = z.object({
  reason: z.string().trim().max(500).nullable().optional(),
});
export type VoidExpenseInput = z.infer<typeof VoidExpenseSchema>;

export const ExpenseQuerySchema = PaginationQuerySchema.extend({
  status: ExpenseStatusSchema.optional(),
  categoryId: z.string().uuid().optional(),
  from: InvoiceDateSchema.optional(),
  to: InvoiceDateSchema.optional(),
  sortBy: z.enum(['created_at', 'expense_date', 'expense_number', 'amount']).default('created_at'),
});
export type ExpenseQuery = z.infer<typeof ExpenseQuerySchema>;

export const PresignExpenseReceiptSchema = z.object({
  fileName: z.string().trim().min(1, 'File name is required').max(255),
  mimeType: z.enum(ALLOWED_RECEIPT_MIME_TYPES),
  fileSize: z
    .number()
    .int('File size must be a whole integer')
    .min(1, 'File size must be at least 1 byte')
    .max(MAX_RECEIPT_FILE_BYTES, 'File size must not exceed 10 MB'),
});
export type PresignExpenseReceiptInput = z.infer<typeof PresignExpenseReceiptSchema>;

export const AttachExpenseReceiptSchema = z.object({
  fileId: z.string().uuid('File ID is required'),
});
export type AttachExpenseReceiptInput = z.infer<typeof AttachExpenseReceiptSchema>;

export const ExpenseReceiptFileSchema = z.object({
  id: z.string().uuid(),
  originalName: z.string(),
  mimeType: z.string(),
  fileSize: z.number().int(),
  downloadUrl: z.string().url(),
});
export type ExpenseReceiptFile = z.infer<typeof ExpenseReceiptFileSchema>;

export const ExpenseSummarySchema = z.object({
  id: z.string().uuid(),
  companyId: z.string().uuid(),
  categoryId: z.string().uuid(),
  categoryName: z.string(),
  expenseNumber: z.string(),
  vendorName: z.string(),
  description: z.string(),
  amount: z.string(),
  expenseDate: z.string(),
  reference: z.string().nullable(),
  notes: z.string().nullable(),
  status: ExpenseStatusSchema,
  receiptFileId: z.string().uuid().nullable(),
  voidedAt: z.string().datetime().nullable(),
  voidReason: z.string().nullable(),
  recordedAt: z.string().datetime().nullable(),
  createdBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ExpenseSummary = z.infer<typeof ExpenseSummarySchema>;

export const ExpenseDetailSchema = ExpenseSummarySchema.extend({
  receipt: ExpenseReceiptFileSchema.nullable(),
});
export type ExpenseDetail = z.infer<typeof ExpenseDetailSchema>;
