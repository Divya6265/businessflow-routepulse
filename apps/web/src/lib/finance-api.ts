import type {
  AttachExpenseReceiptInput,
  CreateExpenseCategoryInput,
  CreateExpenseInput,
  CreateInvoiceFromSalesOrderInput,
  CreateInvoiceInput,
  CreatePaymentInput,
  ExpenseCategoryQuery,
  ExpenseCategorySummary,
  ExpenseDetail,
  ExpenseQuery,
  ExpenseSummary,
  FinanceDashboardQuery,
  FinanceDashboardSummary,
  InvoiceableSalesOrder,
  InvoiceDetail,
  InvoiceQuery,
  InvoiceSummary,
  PaymentQuery,
  PaymentSummary,
  PresignExpenseReceiptInput,
  PresignedUploadResponse,
  UpdateExpenseCategoryInput,
  UpdateExpenseInput,
  UpdateInvoiceInput,
  VoidExpenseInput,
  VoidInvoiceInput,
  VoidPaymentInput,
} from '@workspace/shared';
import { apiRequest, apiRequestPaginated } from './api-client';
import type { PaginatedResult } from './routepulse-api';

export type { PaginatedResult } from './routepulse-api';
export { uploadFileToPresignedUrl } from './routepulse-api';

function toQueryString(params?: Record<string, unknown>): string {
  if (!params) {
    return '';
  }
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    searchParams.set(key, String(value));
  }
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

// Invoices
export function listInvoices(
  query?: Partial<InvoiceQuery>,
): Promise<PaginatedResult<InvoiceSummary>> {
  return apiRequestPaginated<InvoiceSummary>(`/finance/invoices${toQueryString(query)}`);
}

export function getInvoice(id: string): Promise<InvoiceDetail> {
  return apiRequest<InvoiceDetail>(`/finance/invoices/${id}`);
}

export function createInvoice(input: CreateInvoiceInput): Promise<InvoiceDetail> {
  return apiRequest<InvoiceDetail>('/finance/invoices', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createInvoiceFromSalesOrder(
  input: CreateInvoiceFromSalesOrderInput,
  idempotencyKey?: string,
): Promise<InvoiceDetail> {
  return apiRequest<InvoiceDetail>('/finance/invoices/from-sales-order', {
    method: 'POST',
    body: JSON.stringify(input),
    idempotencyKey,
  });
}

export function updateInvoice(id: string, input: UpdateInvoiceInput): Promise<InvoiceDetail> {
  return apiRequest<InvoiceDetail>(`/finance/invoices/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function issueInvoice(id: string, idempotencyKey?: string): Promise<InvoiceDetail> {
  return apiRequest<InvoiceDetail>(`/finance/invoices/${id}/issue`, {
    method: 'POST',
    idempotencyKey,
  });
}

export function voidInvoice(id: string, input?: VoidInvoiceInput): Promise<InvoiceDetail> {
  return apiRequest<InvoiceDetail>(`/finance/invoices/${id}/void`, {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
}

export function getInvoiceableSalesOrderItems(
  salesOrderId: string,
): Promise<InvoiceableSalesOrder> {
  return apiRequest<InvoiceableSalesOrder>(
    `/finance/sales-orders/${salesOrderId}/invoiceable-items`,
  );
}

// Payments
export function listPayments(
  query?: Partial<PaymentQuery>,
): Promise<PaginatedResult<PaymentSummary>> {
  return apiRequestPaginated<PaymentSummary>(`/finance/payments${toQueryString(query)}`);
}

export function getPayment(id: string): Promise<PaymentSummary> {
  return apiRequest<PaymentSummary>(`/finance/payments/${id}`);
}

export function recordPayment(
  input: CreatePaymentInput,
  idempotencyKey?: string,
): Promise<PaymentSummary> {
  return apiRequest<PaymentSummary>('/finance/payments', {
    method: 'POST',
    body: JSON.stringify(input),
    idempotencyKey,
  });
}

export function voidPayment(id: string, input?: VoidPaymentInput): Promise<PaymentSummary> {
  return apiRequest<PaymentSummary>(`/finance/payments/${id}/void`, {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
}

// Expense Categories
export function listExpenseCategories(
  query?: Partial<ExpenseCategoryQuery>,
): Promise<PaginatedResult<ExpenseCategorySummary>> {
  return apiRequestPaginated<ExpenseCategorySummary>(
    `/finance/expense-categories${toQueryString(query)}`,
  );
}

export function createExpenseCategory(
  input: CreateExpenseCategoryInput,
): Promise<ExpenseCategorySummary> {
  return apiRequest<ExpenseCategorySummary>('/finance/expense-categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateExpenseCategory(
  id: string,
  input: UpdateExpenseCategoryInput,
): Promise<ExpenseCategorySummary> {
  return apiRequest<ExpenseCategorySummary>(`/finance/expense-categories/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteExpenseCategory(id: string): Promise<{ deleted: boolean }> {
  return apiRequest<{ deleted: boolean }>(`/finance/expense-categories/${id}`, {
    method: 'DELETE',
  });
}

// Expenses
export function listExpenses(
  query?: Partial<ExpenseQuery>,
): Promise<PaginatedResult<ExpenseSummary>> {
  return apiRequestPaginated<ExpenseSummary>(`/finance/expenses${toQueryString(query)}`);
}

export function getExpense(id: string): Promise<ExpenseDetail> {
  return apiRequest<ExpenseDetail>(`/finance/expenses/${id}`);
}

export function createExpense(input: CreateExpenseInput): Promise<ExpenseDetail> {
  return apiRequest<ExpenseDetail>('/finance/expenses', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateExpense(id: string, input: UpdateExpenseInput): Promise<ExpenseDetail> {
  return apiRequest<ExpenseDetail>(`/finance/expenses/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function recordExpense(id: string): Promise<ExpenseDetail> {
  return apiRequest<ExpenseDetail>(`/finance/expenses/${id}/record`, {
    method: 'POST',
  });
}

export function voidExpense(id: string, input?: VoidExpenseInput): Promise<ExpenseDetail> {
  return apiRequest<ExpenseDetail>(`/finance/expenses/${id}/void`, {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
}

export function presignExpenseReceipt(
  id: string,
  input: PresignExpenseReceiptInput,
): Promise<PresignedUploadResponse> {
  return apiRequest<PresignedUploadResponse>(`/finance/expenses/${id}/receipt/presign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function attachExpenseReceipt(
  id: string,
  input: AttachExpenseReceiptInput,
): Promise<ExpenseDetail> {
  return apiRequest<ExpenseDetail>(`/finance/expenses/${id}/receipt`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// Dashboard
export function getFinanceDashboard(
  query?: Partial<FinanceDashboardQuery>,
): Promise<FinanceDashboardSummary> {
  return apiRequest<FinanceDashboardSummary>(`/finance/dashboard${toQueryString(query)}`);
}
