import type {
  CategoryQuery,
  CategorySummary,
  CreateCategoryInput,
  CreateCustomerInput,
  CreateInventoryTransferInput,
  CreateProductInput,
  CreateProductVariantInput,
  CreatePurchaseOrderInput,
  CreateSalesOrderInput,
  CreateSalesReturnInput,
  CreateStockAdjustmentInput,
  CreateSupplierInput,
  CreateWarehouseInput,
  CustomerQuery,
  CustomerSummary,
  DeleteVariantInput,
  InventoryBalanceSummary,
  InventoryQuery,
  InventoryTransferDetail,
  InventoryTransferSummary,
  PaginationMeta,
  ProductDetail,
  ProductQuery,
  ProductSummary,
  ProductVariantSummary,
  PurchaseOrderDetail,
  PurchaseOrderQuery,
  PurchaseOrderSummary,
  ReceivePurchaseOrderInput,
  ReceiveSalesReturnInput,
  RefundSalesReturnInput,
  RejectSalesReturnInput,
  SalesOrderDetail,
  SalesOrderQuery,
  SalesOrderSummary,
  SalesReturnDetail,
  SalesReturnQuery,
  SalesReturnSummary,
  SetDefaultVariantInput,
  StockMovementQuery,
  StockMovementSummary,
  SupplierQuery,
  SupplierSummary,
  TransferQuery,
  UpdateCategoryInput,
  UpdateCustomerInput,
  UpdateProductInput,
  UpdateVariantInput,
  UpdatePurchaseOrderInput,
  UpdateSalesOrderInput,
  UpdateSupplierInput,
  UpdateWarehouseInput,
  WarehouseQuery,
  WarehouseSummary,
} from '@workspace/shared';
import { apiRequest, apiRequestPaginated } from './api-client';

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

export type PaginatedResult<T> = { data: T[]; meta: PaginationMeta };

export interface SalesOrderDeliveryLink {
  id: string;
  status: string;
  createdAt: string;
}

// Categories
export function listCategories(
  query?: Partial<CategoryQuery>,
): Promise<PaginatedResult<CategorySummary>> {
  return apiRequestPaginated<CategorySummary>(`/businessflow/categories${toQueryString(query)}`);
}

export function getCategory(id: string): Promise<CategorySummary> {
  return apiRequest<CategorySummary>(`/businessflow/categories/${id}`);
}

export function createCategory(input: CreateCategoryInput): Promise<CategorySummary> {
  return apiRequest<CategorySummary>('/businessflow/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateCategory(id: string, input: UpdateCategoryInput): Promise<CategorySummary> {
  return apiRequest<CategorySummary>(`/businessflow/categories/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteCategory(id: string): Promise<void> {
  return apiRequest<void>(`/businessflow/categories/${id}`, {
    method: 'DELETE',
  });
}

// Products & Variants
export function listProducts(
  query?: Partial<ProductQuery>,
): Promise<PaginatedResult<ProductSummary>> {
  return apiRequestPaginated<ProductSummary>(`/businessflow/products${toQueryString(query)}`);
}

export function getProduct(id: string): Promise<ProductDetail> {
  return apiRequest<ProductDetail>(`/businessflow/products/${id}`);
}

export function createProduct(input: CreateProductInput): Promise<ProductDetail> {
  return apiRequest<ProductDetail>('/businessflow/products', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateProduct(id: string, input: UpdateProductInput): Promise<ProductDetail> {
  return apiRequest<ProductDetail>(`/businessflow/products/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteProduct(id: string): Promise<void> {
  return apiRequest<void>(`/businessflow/products/${id}`, {
    method: 'DELETE',
  });
}

export function listVariants(productId: string): Promise<ProductVariantSummary[]> {
  return apiRequest<ProductVariantSummary[]>(`/businessflow/products/${productId}/variants`);
}

export function createVariant(
  productId: string,
  input: CreateProductVariantInput,
): Promise<ProductVariantSummary> {
  return apiRequest<ProductVariantSummary>(`/businessflow/products/${productId}/variants`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateVariant(
  productId: string,
  variantId: string,
  input: UpdateVariantInput,
): Promise<ProductVariantSummary> {
  return apiRequest<ProductVariantSummary>(
    `/businessflow/products/${productId}/variants/${variantId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function deleteVariant(
  productId: string,
  variantId: string,
  input?: DeleteVariantInput,
): Promise<void> {
  return apiRequest<void>(`/businessflow/products/${productId}/variants/${variantId}`, {
    method: 'DELETE',
    body: JSON.stringify(input ?? {}),
  });
}

export function setDefaultVariant(
  productId: string,
  input: SetDefaultVariantInput,
): Promise<ProductDetail> {
  return apiRequest<ProductDetail>(`/businessflow/products/${productId}/default-variant`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

// Warehouses
export function listWarehouses(
  query?: Partial<WarehouseQuery>,
): Promise<PaginatedResult<WarehouseSummary>> {
  return apiRequestPaginated<WarehouseSummary>(`/businessflow/warehouses${toQueryString(query)}`);
}

export function createWarehouse(input: CreateWarehouseInput): Promise<WarehouseSummary> {
  return apiRequest<WarehouseSummary>('/businessflow/warehouses', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateWarehouse(
  id: string,
  input: UpdateWarehouseInput,
): Promise<WarehouseSummary> {
  return apiRequest<WarehouseSummary>(`/businessflow/warehouses/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteWarehouse(id: string): Promise<void> {
  return apiRequest<void>(`/businessflow/warehouses/${id}`, {
    method: 'DELETE',
  });
}

// Inventory Balances, Movements & Transfers
export function listInventory(
  query?: Partial<InventoryQuery>,
): Promise<PaginatedResult<InventoryBalanceSummary>> {
  return apiRequestPaginated<InventoryBalanceSummary>(
    `/businessflow/inventory${toQueryString(query)}`,
  );
}

export function listStockMovements(
  query?: Partial<StockMovementQuery>,
): Promise<PaginatedResult<StockMovementSummary>> {
  return apiRequestPaginated<StockMovementSummary>(
    `/businessflow/inventory/movements${toQueryString(query)}`,
  );
}

export function createStockAdjustment(
  input: CreateStockAdjustmentInput,
): Promise<InventoryBalanceSummary> {
  return apiRequest<InventoryBalanceSummary>('/businessflow/inventory/adjustments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listTransfers(
  query?: Partial<TransferQuery>,
): Promise<PaginatedResult<InventoryTransferSummary>> {
  return apiRequestPaginated<InventoryTransferSummary>(
    `/businessflow/inventory/transfers${toQueryString(query)}`,
  );
}

export function getTransfer(id: string): Promise<InventoryTransferDetail> {
  return apiRequest<InventoryTransferDetail>(`/businessflow/inventory/transfers/${id}`);
}

export function createTransfer(
  input: CreateInventoryTransferInput,
): Promise<InventoryTransferDetail> {
  return apiRequest<InventoryTransferDetail>('/businessflow/inventory/transfers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// Customers
export function listCustomers(
  query?: Partial<CustomerQuery>,
): Promise<PaginatedResult<CustomerSummary>> {
  return apiRequestPaginated<CustomerSummary>(`/businessflow/customers${toQueryString(query)}`);
}

export function createCustomer(input: CreateCustomerInput): Promise<CustomerSummary> {
  return apiRequest<CustomerSummary>('/businessflow/customers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateCustomer(id: string, input: UpdateCustomerInput): Promise<CustomerSummary> {
  return apiRequest<CustomerSummary>(`/businessflow/customers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteCustomer(id: string): Promise<void> {
  return apiRequest<void>(`/businessflow/customers/${id}`, {
    method: 'DELETE',
  });
}

// Suppliers
export function listSuppliers(
  query?: Partial<SupplierQuery>,
): Promise<PaginatedResult<SupplierSummary>> {
  return apiRequestPaginated<SupplierSummary>(`/businessflow/suppliers${toQueryString(query)}`);
}

export function createSupplier(input: CreateSupplierInput): Promise<SupplierSummary> {
  return apiRequest<SupplierSummary>('/businessflow/suppliers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateSupplier(id: string, input: UpdateSupplierInput): Promise<SupplierSummary> {
  return apiRequest<SupplierSummary>(`/businessflow/suppliers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteSupplier(id: string): Promise<void> {
  return apiRequest<void>(`/businessflow/suppliers/${id}`, {
    method: 'DELETE',
  });
}

// Purchase Orders
export function listPurchaseOrders(
  query?: Partial<PurchaseOrderQuery>,
): Promise<PaginatedResult<PurchaseOrderSummary>> {
  return apiRequestPaginated<PurchaseOrderSummary>(
    `/businessflow/purchase-orders${toQueryString(query)}`,
  );
}

export function getPurchaseOrder(id: string): Promise<PurchaseOrderDetail> {
  return apiRequest<PurchaseOrderDetail>(`/businessflow/purchase-orders/${id}`);
}

export function createPurchaseOrder(input: CreatePurchaseOrderInput): Promise<PurchaseOrderDetail> {
  return apiRequest<PurchaseOrderDetail>('/businessflow/purchase-orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updatePurchaseOrder(
  id: string,
  input: UpdatePurchaseOrderInput,
): Promise<PurchaseOrderDetail> {
  return apiRequest<PurchaseOrderDetail>(`/businessflow/purchase-orders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function confirmPurchaseOrder(
  id: string,
  idempotencyKey?: string,
): Promise<PurchaseOrderDetail> {
  return apiRequest<PurchaseOrderDetail>(`/businessflow/purchase-orders/${id}/confirm`, {
    method: 'POST',
    idempotencyKey,
  });
}

export function receivePurchaseOrder(
  id: string,
  input: ReceivePurchaseOrderInput,
  idempotencyKey?: string,
): Promise<PurchaseOrderDetail> {
  return apiRequest<PurchaseOrderDetail>(`/businessflow/purchase-orders/${id}/receive`, {
    method: 'POST',
    body: JSON.stringify(input),
    idempotencyKey,
  });
}

export function cancelPurchaseOrder(
  id: string,
  idempotencyKey?: string,
): Promise<PurchaseOrderDetail> {
  return apiRequest<PurchaseOrderDetail>(`/businessflow/purchase-orders/${id}/cancel`, {
    method: 'POST',
    idempotencyKey,
  });
}

// Sales Orders
export function listSalesOrders(
  query?: Partial<SalesOrderQuery>,
): Promise<PaginatedResult<SalesOrderSummary>> {
  return apiRequestPaginated<SalesOrderSummary>(
    `/businessflow/sales-orders${toQueryString(query)}`,
  );
}

export function getSalesOrder(id: string): Promise<SalesOrderDetail> {
  return apiRequest<SalesOrderDetail>(`/businessflow/sales-orders/${id}`);
}

export function createSalesOrder(input: CreateSalesOrderInput): Promise<SalesOrderDetail> {
  return apiRequest<SalesOrderDetail>('/businessflow/sales-orders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateSalesOrder(
  id: string,
  input: UpdateSalesOrderInput,
): Promise<SalesOrderDetail> {
  return apiRequest<SalesOrderDetail>(`/businessflow/sales-orders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function confirmSalesOrder(
  id: string,
  idempotencyKey?: string,
): Promise<SalesOrderDetail> {
  return apiRequest<SalesOrderDetail>(`/businessflow/sales-orders/${id}/confirm`, {
    method: 'POST',
    idempotencyKey,
  });
}

export function cancelSalesOrder(
  id: string,
  idempotencyKey?: string,
): Promise<SalesOrderDetail> {
  return apiRequest<SalesOrderDetail>(`/businessflow/sales-orders/${id}/cancel`, {
    method: 'POST',
    idempotencyKey,
  });
}

export function listSalesOrderDeliveries(id: string): Promise<SalesOrderDeliveryLink[]> {
  return apiRequest<SalesOrderDeliveryLink[]>(`/businessflow/sales-orders/${id}/deliveries`);
}

// Customer Returns (RMA)
export function listSalesReturns(
  query?: Partial<SalesReturnQuery>,
): Promise<PaginatedResult<SalesReturnSummary>> {
  return apiRequestPaginated<SalesReturnSummary>(
    `/businessflow/returns${toQueryString(query)}`,
  );
}

export function getSalesReturn(id: string): Promise<SalesReturnDetail> {
  return apiRequest<SalesReturnDetail>(`/businessflow/returns/${id}`);
}

export function createSalesReturn(
  input: CreateSalesReturnInput,
  idempotencyKey?: string,
): Promise<SalesReturnDetail> {
  return apiRequest<SalesReturnDetail>('/businessflow/returns', {
    method: 'POST',
    body: JSON.stringify(input),
    idempotencyKey,
  });
}

export function approveSalesReturn(id: string): Promise<SalesReturnDetail> {
  return apiRequest<SalesReturnDetail>(`/businessflow/returns/${id}/approve`, {
    method: 'POST',
  });
}

export function rejectSalesReturn(
  id: string,
  input?: RejectSalesReturnInput,
): Promise<SalesReturnDetail> {
  return apiRequest<SalesReturnDetail>(`/businessflow/returns/${id}/reject`, {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
}

export function cancelSalesReturn(id: string): Promise<SalesReturnDetail> {
  return apiRequest<SalesReturnDetail>(`/businessflow/returns/${id}/cancel`, {
    method: 'POST',
  });
}

export function receiveSalesReturn(
  id: string,
  input?: ReceiveSalesReturnInput,
): Promise<SalesReturnDetail> {
  return apiRequest<SalesReturnDetail>(`/businessflow/returns/${id}/receive`, {
    method: 'POST',
    body: JSON.stringify(input ?? {}),
  });
}

export function refundSalesReturn(
  id: string,
  input: RefundSalesReturnInput,
  idempotencyKey?: string,
): Promise<SalesReturnDetail> {
  return apiRequest<SalesReturnDetail>(`/businessflow/returns/${id}/refund`, {
    method: 'POST',
    body: JSON.stringify(input),
    idempotencyKey,
  });
}
