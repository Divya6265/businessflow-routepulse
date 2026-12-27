import { createZodDto } from 'nestjs-zod';
import {
  AttachExpenseReceiptSchema,
  CreateExpenseCategorySchema,
  CreateExpenseSchema,
  ExpenseCategoryQuerySchema,
  ExpenseQuerySchema,
  PresignExpenseReceiptSchema,
  UpdateExpenseCategorySchema,
  UpdateExpenseSchema,
  VoidExpenseSchema,
} from '@workspace/shared';

export class ExpenseCategoryQueryDto extends createZodDto(ExpenseCategoryQuerySchema) {}
export class CreateExpenseCategoryDto extends createZodDto(CreateExpenseCategorySchema) {}
export class UpdateExpenseCategoryDto extends createZodDto(UpdateExpenseCategorySchema) {}
export class ExpenseQueryDto extends createZodDto(ExpenseQuerySchema) {}
export class CreateExpenseDto extends createZodDto(CreateExpenseSchema) {}
export class UpdateExpenseDto extends createZodDto(UpdateExpenseSchema) {}
export class VoidExpenseDto extends createZodDto(VoidExpenseSchema) {}
export class PresignExpenseReceiptDto extends createZodDto(PresignExpenseReceiptSchema) {}
export class AttachExpenseReceiptDto extends createZodDto(AttachExpenseReceiptSchema) {}
