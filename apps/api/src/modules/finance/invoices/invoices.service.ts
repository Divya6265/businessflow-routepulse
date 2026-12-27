import { randomBytes } from 'node:crypto';
import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import {
  calculateOrderHeaderTotals,
  formatMinorUnitsToMoney,
  INVOICE_ELIGIBLE_SO_STATUSES,
  parseMoneyToMinorUnits,
  type CreateInvoiceFromSalesOrderInput,
  type CreateInvoiceInput,
  type InvoiceableSalesOrder,
  type InvoiceableSalesOrderItem,
  type InvoiceDetail,
  type InvoiceEffectiveStatus,
  type InvoiceItemSummary,
  type InvoiceLineInput,
  type InvoicePaymentSummary,
  type InvoiceQuery,
  type InvoiceStatus,
  type InvoiceSummary,
  type PaginationMeta,
  type PaymentMethod,
  type PaymentStatus,
  type SalesOrderStatus,
  type UpdateInvoiceInput,
  type VoidInvoiceInput,
} from '@workspace/shared';
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { extractPgError } from '../../../common/database/pg-error';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  customers,
  invoiceItems,
  invoices,
  payments,
  productVariants,
  salesOrderItems,
  salesOrders,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';
import { SalesOrdersService } from '../../businessflow/orders/sales-orders.service';

const ELIGIBLE_SO_STATUS_SET = new Set<string>(INVOICE_ELIGIBLE_SO_STATUSES);

function generateInvoiceNumber(issueDate: string): string {
  const compactDate = issueDate.replace(/-/g, '');
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `INV-${compactDate}-${suffix}`;
}

function getTodayIsoUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

interface ComputedStatusFields {
  amountDue: string;
  isOverdue: boolean;
  effectiveStatus: InvoiceEffectiveStatus;
}

function computeStatusFields(
  status: InvoiceStatus,
  dueDate: string,
  totalAmount: string,
  amountPaid: string,
  todayUtc: string,
): ComputedStatusFields {
  const totalMinor = parseMoneyToMinorUnits(totalAmount);
  const paidMinor = parseMoneyToMinorUnits(amountPaid);
  const amountDueMinor = totalMinor - paidMinor;
  const isOverdue =
    (status === 'ISSUED' || status === 'PARTIALLY_PAID') &&
    dueDate < todayUtc &&
    amountDueMinor > 0n;

  return {
    amountDue: formatMinorUnitsToMoney(amountDueMinor),
    isOverdue,
    effectiveStatus: isOverdue ? 'OVERDUE' : status,
  };
}

function toInvoiceSummary(
  invoice: typeof invoices.$inferSelect,
  salesOrderNumber: string | null,
  todayUtc: string,
): InvoiceSummary {
  const status = invoice.status as InvoiceStatus;
  const computed = computeStatusFields(
    status,
    invoice.dueDate,
    invoice.totalAmount,
    invoice.amountPaid,
    todayUtc,
  );

  return {
    id: invoice.id,
    companyId: invoice.companyId,
    customerId: invoice.customerId,
    customerNameSnapshot: invoice.customerNameSnapshot,
    salesOrderId: invoice.salesOrderId ?? null,
    salesOrderNumber,
    invoiceNumber: invoice.invoiceNumber,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    status,
    effectiveStatus: computed.effectiveStatus,
    isOverdue: computed.isOverdue,
    subtotal: invoice.subtotal,
    discountAmount: invoice.discountAmount,
    taxAmount: invoice.taxAmount,
    totalAmount: invoice.totalAmount,
    amountPaid: invoice.amountPaid,
    amountDue: computed.amountDue,
    notes: invoice.notes ?? null,
    createdBy: invoice.createdBy ?? null,
    createdAt: invoice.createdAt.toISOString(),
    updatedAt: invoice.updatedAt.toISOString(),
  };
}

interface AllocatedSoItemTotals {
  quantity: number;
  discountMinor: bigint;
  taxMinor: bigint;
}

@Injectable()
export class InvoicesService implements OnModuleInit {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly idempotencyService: IdempotencyService,
    private readonly auditLogsService: AuditLogsService,
    @Optional() private readonly salesOrdersService?: SalesOrdersService,
  ) {}

  onModuleInit(): void {
    this.salesOrdersService?.registerInvoiceReader((companyId, salesOrderId) =>
      this.listBySalesOrder(companyId, salesOrderId),
    );
  }

  private assertValidDateRange(issueDate: string, dueDate: string): void {
    if (dueDate < issueDate) {
      throw new AppError(
        'VALIDATION_ERROR',
        422,
        'Due date must be on or after issue date.',
      );
    }
  }

  private computeTotalsOrThrow(
    items: readonly {
      quantity: number;
      unitAmount: string;
      discountAmount?: string;
      taxAmount?: string;
    }[],
  ) {
    try {
      return calculateOrderHeaderTotals(items);
    } catch (error) {
      throw new AppError(
        'VALIDATION_ERROR',
        422,
        error instanceof Error ? error.message : 'Invalid invoice monetary calculation.',
      );
    }
  }

  private async loadActiveVariantsMap(
    tx: DrizzleTx,
    companyId: string,
    items: readonly InvoiceLineInput[],
  ): Promise<Map<string, { id: string; sku: string }>> {
    const variantIds = Array.from(
      new Set(
        items
          .map((item) => item.productVariantId)
          .filter((id): id is string => typeof id === 'string'),
      ),
    );

    if (variantIds.length === 0) {
      return new Map();
    }

    const rows = await tx
      .select({
        id: productVariants.id,
        sku: productVariants.sku,
      })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.companyId, companyId),
          inArray(productVariants.id, variantIds),
          eq(productVariants.status, 'ACTIVE'),
          isNull(productVariants.deletedAt),
        ),
      );

    if (rows.length !== variantIds.length) {
      throw new AppError(
        'RESOURCE_NOT_FOUND',
        404,
        'One or more active product variants were not found in this company.',
      );
    }

    return new Map(rows.map((row) => [row.id, row]));
  }

  private async loadAllocatedBySalesOrderItem(
    tx: DrizzleTx,
    companyId: string,
    salesOrderId: string,
  ): Promise<Map<string, AllocatedSoItemTotals>> {
    const rows = await tx
      .select({
        salesOrderItemId: invoiceItems.salesOrderItemId,
        quantity: sql<number>`COALESCE(SUM(${invoiceItems.quantity}), 0)::int`,
        discountAmount: sql<string>`COALESCE(SUM(${invoiceItems.discountAmount}), 0)::numeric(12,2)::text`,
        taxAmount: sql<string>`COALESCE(SUM(${invoiceItems.taxAmount}), 0)::numeric(12,2)::text`,
      })
      .from(invoiceItems)
      .innerJoin(
        invoices,
        and(
          eq(invoices.companyId, companyId),
          eq(invoices.id, invoiceItems.invoiceId),
        ),
      )
      .where(
        and(
          eq(invoiceItems.companyId, companyId),
          eq(invoices.salesOrderId, salesOrderId),
          ne(invoices.status, 'VOID'),
          isNotNull(invoiceItems.salesOrderItemId),
        ),
      )
      .groupBy(invoiceItems.salesOrderItemId);

    const map = new Map<string, AllocatedSoItemTotals>();
    for (const row of rows) {
      if (!row.salesOrderItemId) {
        continue;
      }
      map.set(row.salesOrderItemId, {
        quantity: Number(row.quantity),
        discountMinor: parseMoneyToMinorUnits(row.discountAmount),
        taxMinor: parseMoneyToMinorUnits(row.taxAmount),
      });
    }
    return map;
  }

  private async buildDetail(
    tx: DrizzleTx,
    companyId: string,
    invoice: typeof invoices.$inferSelect,
    salesOrderNumberOverride?: string | null,
  ): Promise<InvoiceDetail> {
    const todayUtc = getTodayIsoUtc();

    let salesOrderNumber: string | null = salesOrderNumberOverride ?? null;
    if (salesOrderNumberOverride === undefined && invoice.salesOrderId) {
      const [so] = await tx
        .select({ orderNumber: salesOrders.orderNumber })
        .from(salesOrders)
        .where(
          and(
            eq(salesOrders.companyId, companyId),
            eq(salesOrders.id, invoice.salesOrderId),
          ),
        )
        .limit(1);
      salesOrderNumber = so?.orderNumber ?? null;
    }

    const itemRows = await tx
      .select()
      .from(invoiceItems)
      .where(
        and(
          eq(invoiceItems.companyId, companyId),
          eq(invoiceItems.invoiceId, invoice.id),
        ),
      )
      .orderBy(asc(invoiceItems.createdAt), asc(invoiceItems.id));

    const paymentRows = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.companyId, companyId),
          eq(payments.invoiceId, invoice.id),
        ),
      )
      .orderBy(desc(payments.createdAt), asc(payments.id));

    const summary = toInvoiceSummary(invoice, salesOrderNumber, todayUtc);

    const items: InvoiceItemSummary[] = itemRows.map((item) => ({
      id: item.id,
      invoiceId: item.invoiceId,
      salesOrderItemId: item.salesOrderItemId ?? null,
      productVariantId: item.productVariantId ?? null,
      description: item.description,
      skuSnapshot: item.skuSnapshot ?? null,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      taxAmount: item.taxAmount,
      totalAmount: item.totalAmount,
    }));

    const paymentSummaries: InvoicePaymentSummary[] = paymentRows.map((payment) => ({
      id: payment.id,
      paymentNumber: payment.paymentNumber,
      amount: payment.amount,
      paymentDate: payment.paymentDate,
      paymentMethod: payment.paymentMethod as PaymentMethod,
      reference: payment.reference ?? null,
      status: payment.status as PaymentStatus,
      voidedAt: payment.voidedAt ? payment.voidedAt.toISOString() : null,
      voidReason: payment.voidReason ?? null,
      createdAt: payment.createdAt.toISOString(),
    }));

    return {
      ...summary,
      items,
      payments: paymentSummaries,
      customerEmailSnapshot: invoice.customerEmailSnapshot ?? null,
      billingAddressSnapshot: invoice.billingAddressSnapshot ?? null,
      voidReason: invoice.voidReason ?? null,
      voidedAt: invoice.voidedAt ? invoice.voidedAt.toISOString() : null,
      issuedAt: invoice.issuedAt ? invoice.issuedAt.toISOString() : null,
      paidAt: invoice.paidAt ? invoice.paidAt.toISOString() : null,
    };
  }

  async list(
    companyId: string,
    query: InvoiceQuery,
  ): Promise<{ data: InvoiceSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const todayUtc = getTodayIsoUtc();
      const conditions = [eq(invoices.companyId, companyId)];

      if (query.status === 'OVERDUE') {
        conditions.push(
          sql`${invoices.status} IN ('ISSUED', 'PARTIALLY_PAID') AND ${invoices.dueDate} < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date AND (${invoices.totalAmount} - ${invoices.amountPaid}) > 0`,
        );
      } else if (query.status) {
        conditions.push(eq(invoices.status, query.status));
      }

      if (query.customerId) {
        conditions.push(eq(invoices.customerId, query.customerId));
      }
      if (query.salesOrderId) {
        conditions.push(eq(invoices.salesOrderId, query.salesOrderId));
      }
      if (query.from) {
        conditions.push(gte(invoices.issueDate, query.from));
      }
      if (query.to) {
        conditions.push(lte(invoices.issueDate, query.to));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(invoices.invoiceNumber, pattern),
            ilike(invoices.customerNameSnapshot, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(invoices)
        .where(whereClause);

      const sortColumn =
        query.sortBy === 'issue_date'
          ? invoices.issueDate
          : query.sortBy === 'due_date'
            ? invoices.dueDate
            : query.sortBy === 'invoice_number'
              ? invoices.invoiceNumber
              : invoices.createdAt;

      const rows = await tx
        .select({
          invoice: invoices,
          salesOrderNumber: salesOrders.orderNumber,
        })
        .from(invoices)
        .leftJoin(
          salesOrders,
          and(
            eq(salesOrders.companyId, companyId),
            eq(salesOrders.id, invoices.salesOrderId),
          ),
        )
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(sortColumn) : desc(sortColumn), asc(invoices.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map(({ invoice, salesOrderNumber }) =>
          toInvoiceSummary(invoice, salesOrderNumber ?? null, todayUtc),
        ),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async listBySalesOrder(companyId: string, salesOrderId: string): Promise<InvoiceSummary[]> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const todayUtc = getTodayIsoUtc();
      const rows = await tx
        .select({
          invoice: invoices,
          salesOrderNumber: salesOrders.orderNumber,
        })
        .from(invoices)
        .leftJoin(
          salesOrders,
          and(
            eq(salesOrders.companyId, companyId),
            eq(salesOrders.id, invoices.salesOrderId),
          ),
        )
        .where(
          and(
            eq(invoices.companyId, companyId),
            eq(invoices.salesOrderId, salesOrderId),
          ),
        )
        .orderBy(desc(invoices.createdAt), asc(invoices.id));

      return rows.map(({ invoice, salesOrderNumber }) =>
        toInvoiceSummary(invoice, salesOrderNumber ?? null, todayUtc),
      );
    });
  }

  async getById(companyId: string, id: string): Promise<InvoiceDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select({
          invoice: invoices,
          salesOrderNumber: salesOrders.orderNumber,
        })
        .from(invoices)
        .leftJoin(
          salesOrders,
          and(
            eq(salesOrders.companyId, companyId),
            eq(salesOrders.id, invoices.salesOrderId),
          ),
        )
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)))
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Invoice not found.');
      }

      return this.buildDetail(tx, companyId, row.invoice, row.salesOrderNumber ?? null);
    });
  }

  async getInvoiceableSalesOrderItems(
    companyId: string,
    salesOrderId: string,
  ): Promise<InvoiceableSalesOrder> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [soRow] = await tx
        .select({
          id: salesOrders.id,
          orderNumber: salesOrders.orderNumber,
          orderDate: salesOrders.orderDate,
          status: salesOrders.status,
          customerId: salesOrders.customerId,
          customerName: customers.name,
          totalAmount: salesOrders.totalAmount,
        })
        .from(salesOrders)
        .innerJoin(
          customers,
          and(
            eq(customers.companyId, companyId),
            eq(customers.id, salesOrders.customerId),
          ),
        )
        .where(
          and(
            eq(salesOrders.companyId, companyId),
            eq(salesOrders.id, salesOrderId),
          ),
        )
        .limit(1);

      if (!soRow) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
      }

      if (!ELIGIBLE_SO_STATUS_SET.has(soRow.status)) {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Sales order in status ${soRow.status} is not eligible for invoicing.`,
        );
      }

      const itemRows = await tx
        .select({
          id: salesOrderItems.id,
          productVariantId: salesOrderItems.productVariantId,
          productNameSnapshot: salesOrderItems.productNameSnapshot,
          skuSnapshot: salesOrderItems.skuSnapshot,
          quantity: salesOrderItems.quantity,
          unitPrice: salesOrderItems.unitPrice,
          discountAmount: salesOrderItems.discountAmount,
          taxAmount: salesOrderItems.taxAmount,
          variantName: productVariants.name,
        })
        .from(salesOrderItems)
        .leftJoin(
          productVariants,
          and(
            eq(productVariants.companyId, companyId),
            eq(productVariants.id, salesOrderItems.productVariantId),
          ),
        )
        .where(
          and(
            eq(salesOrderItems.companyId, companyId),
            eq(salesOrderItems.salesOrderId, salesOrderId),
          ),
        )
        .orderBy(asc(salesOrderItems.createdAt), asc(salesOrderItems.id));

      const allocatedMap = await this.loadAllocatedBySalesOrderItem(tx, companyId, salesOrderId);

      const items: InvoiceableSalesOrderItem[] = itemRows.map((item) => {
        const allocated = allocatedMap.get(item.id);
        const invoicedQuantity = allocated?.quantity ?? 0;
        const remainingQuantity = Math.max(0, item.quantity - invoicedQuantity);
        const origDiscountMinor = parseMoneyToMinorUnits(item.discountAmount);
        const origTaxMinor = parseMoneyToMinorUnits(item.taxAmount);
        const allocatedDiscountMinor = allocated?.discountMinor ?? 0n;
        const allocatedTaxMinor = allocated?.taxMinor ?? 0n;
        const remainingDiscountMinor =
          origDiscountMinor > allocatedDiscountMinor
            ? origDiscountMinor - allocatedDiscountMinor
            : 0n;
        const remainingTaxMinor =
          origTaxMinor > allocatedTaxMinor ? origTaxMinor - allocatedTaxMinor : 0n;

        return {
          salesOrderItemId: item.id,
          productVariantId: item.productVariantId,
          productNameSnapshot: item.productNameSnapshot,
          variantNameSnapshot: item.variantName ?? item.skuSnapshot,
          skuSnapshot: item.skuSnapshot,
          orderedQuantity: item.quantity,
          invoicedQuantity,
          remainingQuantity,
          unitPrice: item.unitPrice,
          discountAmount: formatMinorUnitsToMoney(remainingDiscountMinor),
          taxAmount: formatMinorUnitsToMoney(remainingTaxMinor),
        };
      });

      return {
        salesOrderId: soRow.id,
        salesOrderNumber: soRow.orderNumber,
        orderDate: soRow.orderDate,
        status: soRow.status as SalesOrderStatus,
        customerId: soRow.customerId,
        customerName: soRow.customerName,
        totalAmount: soRow.totalAmount,
        items,
      };
    });
  }

  async create(
    companyId: string,
    userId: string,
    input: CreateInvoiceInput,
    ipAddress?: string | null,
  ): Promise<InvoiceDetail> {
    this.assertValidDateRange(input.issueDate, input.dueDate);
    const calculated = this.computeTotalsOrThrow(
      input.items.map((item) => ({
        quantity: item.quantity,
        unitAmount: item.unitPrice,
        discountAmount: item.discountAmount ?? '0.00',
        taxAmount: item.taxAmount ?? '0.00',
      })),
    );

    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const [customer] = await tx
          .select({
            id: customers.id,
            name: customers.name,
            email: customers.email,
            billingAddress: customers.billingAddress,
          })
          .from(customers)
          .where(
            and(
              eq(customers.companyId, companyId),
              eq(customers.id, input.customerId),
              eq(customers.status, 'ACTIVE'),
              isNull(customers.deletedAt),
            ),
          )
          .limit(1);

        if (!customer) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active customer not found.');
        }

        const variantMap = await this.loadActiveVariantsMap(tx, companyId, input.items);
        const invoiceNumber =
          input.invoiceNumber?.trim() || generateInvoiceNumber(input.issueDate);

        const [created] = await tx
          .insert(invoices)
          .values({
            companyId,
            customerId: customer.id,
            salesOrderId: null,
            invoiceNumber,
            status: 'DRAFT',
            issueDate: input.issueDate,
            dueDate: input.dueDate,
            customerNameSnapshot: customer.name.slice(0, 160),
            customerEmailSnapshot: customer.email ?? null,
            billingAddressSnapshot: customer.billingAddress ?? null,
            subtotal: calculated.subtotal,
            discountAmount: calculated.discountAmount,
            taxAmount: calculated.taxAmount,
            totalAmount: calculated.totalAmount,
            amountPaid: '0.00',
            notes: input.notes ?? null,
            createdBy: userId,
          })
          .returning();

        await tx.insert(invoiceItems).values(
          input.items.map((item, index) => {
            const lineTotals = calculated.lines[index]!;
            const variant = item.productVariantId
              ? variantMap.get(item.productVariantId)
              : undefined;
            return {
              companyId,
              invoiceId: created.id,
              salesOrderItemId: null,
              productVariantId: item.productVariantId ?? null,
              description: item.description,
              skuSnapshot: item.skuSnapshot ?? variant?.sku ?? null,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountAmount: lineTotals.discountAmount,
              taxAmount: lineTotals.taxAmount,
              totalAmount: lineTotals.totalAmount,
            };
          }),
        );

        await this.auditLogsService.record(tx, {
          companyId,
          userId,
          action: 'invoice.created',
          entityType: 'invoice',
          entityId: created.id,
          newValues: {
            invoiceNumber: created.invoiceNumber,
            customerId: created.customerId,
            status: created.status,
            totalAmount: created.totalAmount,
          },
          ipAddress: ipAddress ?? null,
        });

        return this.buildDetail(tx, companyId, created, null);
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'An invoice with this number already exists.');
      }
      throw error;
    }
  }

  async createFromSalesOrder(
    companyId: string,
    userId: string,
    input: CreateInvoiceFromSalesOrderInput,
    idempotencyKey?: string | null,
    ipAddress?: string | null,
  ): Promise<InvoiceDetail> {
    this.assertValidDateRange(input.issueDate, input.dueDate);

    try {
      return await this.databaseService.runInTenantTransaction(companyId, async (tx) => {
        const result = await this.idempotencyService.execute<InvoiceDetail>({
          tx,
          companyId,
          endpoint: 'POST /api/v1/finance/invoices/from-sales-order',
          idempotencyKey,
          requestPayload: {
            salesOrderId: input.salesOrderId,
            invoiceNumber: input.invoiceNumber ?? null,
            issueDate: input.issueDate,
            dueDate: input.dueDate,
            notes: input.notes ?? null,
            items: input.items ?? null,
          },
          statusCode: 201,
          execute: async () => {
            const [so] = await tx
              .select()
              .from(salesOrders)
              .where(
                and(
                  eq(salesOrders.companyId, companyId),
                  eq(salesOrders.id, input.salesOrderId),
                ),
              )
              .for('update');

            if (!so) {
              throw new AppError('RESOURCE_NOT_FOUND', 404, 'Sales order not found.');
            }

            if (!ELIGIBLE_SO_STATUS_SET.has(so.status)) {
              throw new AppError(
                'INVALID_STATUS_TRANSITION',
                409,
                `Sales order in status ${so.status} cannot be invoiced.`,
              );
            }

            const [customer] = await tx
              .select({
                id: customers.id,
                name: customers.name,
                email: customers.email,
                billingAddress: customers.billingAddress,
              })
              .from(customers)
              .where(
                and(
                  eq(customers.companyId, companyId),
                  eq(customers.id, so.customerId),
                ),
              )
              .limit(1);

            if (!customer) {
              throw new AppError('RESOURCE_NOT_FOUND', 404, 'Customer not found.');
            }

            const soItems = await tx
              .select()
              .from(salesOrderItems)
              .where(
                and(
                  eq(salesOrderItems.companyId, companyId),
                  eq(salesOrderItems.salesOrderId, so.id),
                ),
              )
              .orderBy(asc(salesOrderItems.createdAt), asc(salesOrderItems.id));

            const soItemById = new Map(soItems.map((item) => [item.id, item]));
            const allocatedMap = await this.loadAllocatedBySalesOrderItem(tx, companyId, so.id);

            const requestedLines = input.items
              ? input.items
              : soItems
                  .map((item) => {
                    const invoicedQty = allocatedMap.get(item.id)?.quantity ?? 0;
                    const remainingQty = item.quantity - invoicedQty;
                    return {
                      salesOrderItemId: item.id,
                      quantity: remainingQty,
                      discountAmount: undefined,
                      taxAmount: undefined,
                    };
                  })
                  .filter((line) => line.quantity > 0);

            if (requestedLines.length === 0) {
              throw new AppError(
                'CONFLICT',
                409,
                'All items on this sales order have already been invoiced.',
              );
            }

            const seenSoItems = new Set<string>();
            const preparedLines: {
              soItem: typeof salesOrderItems.$inferSelect;
              quantity: number;
              unitPrice: string;
              discountAmount: string;
              taxAmount: string;
            }[] = [];

            for (const req of requestedLines) {
              if (seenSoItems.has(req.salesOrderItemId)) {
                throw new AppError(
                  'VALIDATION_ERROR',
                  422,
                  'Duplicate sales order item in invoice payload.',
                );
              }
              seenSoItems.add(req.salesOrderItemId);

              const soItem = soItemById.get(req.salesOrderItemId);
              if (!soItem) {
                throw new AppError(
                  'RESOURCE_NOT_FOUND',
                  404,
                  'One or more sales order items were not found on this sales order.',
                );
              }

              const allocated = allocatedMap.get(soItem.id);
              const invoicedQty = allocated?.quantity ?? 0;
              const remainingQty = soItem.quantity - invoicedQty;

              if (req.quantity > remainingQty) {
                throw new AppError(
                  'CONFLICT',
                  409,
                  `Requested quantity (${req.quantity}) exceeds remaining invoiceable quantity (${remainingQty}) for ${soItem.skuSnapshot}.`,
                );
              }

              const isFinalChunk = req.quantity === remainingQty;
              const origDiscountMinor = parseMoneyToMinorUnits(soItem.discountAmount);
              const origTaxMinor = parseMoneyToMinorUnits(soItem.taxAmount);
              const allocatedDiscountMinor = allocated?.discountMinor ?? 0n;
              const allocatedTaxMinor = allocated?.taxMinor ?? 0n;
              const orderedQtyBig = BigInt(soItem.quantity);
              const requestedQtyBig = BigInt(req.quantity);

              const discountMinor =
                req.discountAmount !== undefined
                  ? parseMoneyToMinorUnits(req.discountAmount)
                  : isFinalChunk
                    ? origDiscountMinor > allocatedDiscountMinor
                      ? origDiscountMinor - allocatedDiscountMinor
                      : 0n
                    : (origDiscountMinor * requestedQtyBig) / orderedQtyBig;

              const taxMinor =
                req.taxAmount !== undefined
                  ? parseMoneyToMinorUnits(req.taxAmount)
                  : isFinalChunk
                    ? origTaxMinor > allocatedTaxMinor
                      ? origTaxMinor - allocatedTaxMinor
                      : 0n
                    : (origTaxMinor * requestedQtyBig) / orderedQtyBig;

              const lineGrossMinor = requestedQtyBig * parseMoneyToMinorUnits(soItem.unitPrice);
              if (discountMinor > lineGrossMinor) {
                throw new AppError(
                  'VALIDATION_ERROR',
                  422,
                  `Line discount amount cannot exceed line subtotal for ${soItem.skuSnapshot}.`,
                );
              }

              preparedLines.push({
                soItem,
                quantity: req.quantity,
                unitPrice: soItem.unitPrice,
                discountAmount: formatMinorUnitsToMoney(discountMinor),
                taxAmount: formatMinorUnitsToMoney(taxMinor),
              });
            }

            const calculated = this.computeTotalsOrThrow(
              preparedLines.map((line) => ({
                quantity: line.quantity,
                unitAmount: line.unitPrice,
                discountAmount: line.discountAmount,
                taxAmount: line.taxAmount,
              })),
            );

            const invoiceNumber =
              input.invoiceNumber?.trim() || generateInvoiceNumber(input.issueDate);

            const [created] = await tx
              .insert(invoices)
              .values({
                companyId,
                customerId: customer.id,
                salesOrderId: so.id,
                invoiceNumber,
                status: 'DRAFT',
                issueDate: input.issueDate,
                dueDate: input.dueDate,
                customerNameSnapshot: customer.name.slice(0, 160),
                customerEmailSnapshot: customer.email ?? null,
                billingAddressSnapshot: customer.billingAddress ?? null,
                subtotal: calculated.subtotal,
                discountAmount: calculated.discountAmount,
                taxAmount: calculated.taxAmount,
                totalAmount: calculated.totalAmount,
                amountPaid: '0.00',
                notes: input.notes ?? null,
                createdBy: userId,
              })
              .returning();

            await tx.insert(invoiceItems).values(
              preparedLines.map((line, index) => {
                const lineTotals = calculated.lines[index]!;
                return {
                  companyId,
                  invoiceId: created.id,
                  salesOrderItemId: line.soItem.id,
                  productVariantId: line.soItem.productVariantId,
                  description: line.soItem.productNameSnapshot.slice(0, 240),
                  skuSnapshot: line.soItem.skuSnapshot,
                  quantity: line.quantity,
                  unitPrice: line.unitPrice,
                  discountAmount: lineTotals.discountAmount,
                  taxAmount: lineTotals.taxAmount,
                  totalAmount: lineTotals.totalAmount,
                };
              }),
            );

            await this.auditLogsService.record(tx, {
              companyId,
              userId,
              action: 'invoice.created_from_sales_order',
              entityType: 'invoice',
              entityId: created.id,
              newValues: {
                invoiceNumber: created.invoiceNumber,
                salesOrderId: so.id,
                salesOrderNumber: so.orderNumber,
                status: created.status,
                totalAmount: created.totalAmount,
              },
              ipAddress: ipAddress ?? null,
            });

            return this.buildDetail(tx, companyId, created, so.orderNumber);
          },
        });

        return result.data;
      });
    } catch (error) {
      const pgErr = extractPgError(error);
      if (pgErr.code === '23505') {
        throw new AppError('CONFLICT', 409, 'An invoice with this number already exists.');
      }
      throw error;
    }
  }

  async update(
    companyId: string,
    userId: string,
    id: string,
    input: UpdateInvoiceInput,
    ipAddress?: string | null,
  ): Promise<InvoiceDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)))
        .for('update');

      if (!existing) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Invoice not found.');
      }

      if (existing.status !== 'DRAFT') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          'Only DRAFT invoices can be edited.',
        );
      }

      const nextIssueDate = input.issueDate ?? existing.issueDate;
      const nextDueDate = input.dueDate ?? existing.dueDate;
      this.assertValidDateRange(nextIssueDate, nextDueDate);

      if (existing.salesOrderId !== null) {
        if (input.items !== undefined) {
          throw new AppError(
            'CONFLICT',
            409,
            'Line items cannot be modified on a sales-order-linked draft invoice; void and recreate instead.',
          );
        }
        if (input.customerId !== undefined && input.customerId !== existing.customerId) {
          throw new AppError(
            'CONFLICT',
            409,
            'Customer cannot be changed on a sales-order-linked draft invoice.',
          );
        }
      }

      let customerPatch:
        | {
            customerId: string;
            customerNameSnapshot: string;
            customerEmailSnapshot: string | null;
            billingAddressSnapshot: string | null;
          }
        | undefined;

      if (input.customerId !== undefined && input.customerId !== existing.customerId) {
        const [customer] = await tx
          .select({
            id: customers.id,
            name: customers.name,
            email: customers.email,
            billingAddress: customers.billingAddress,
          })
          .from(customers)
          .where(
            and(
              eq(customers.companyId, companyId),
              eq(customers.id, input.customerId),
              eq(customers.status, 'ACTIVE'),
              isNull(customers.deletedAt),
            ),
          )
          .limit(1);

        if (!customer) {
          throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active customer not found.');
        }

        customerPatch = {
          customerId: customer.id,
          customerNameSnapshot: customer.name.slice(0, 160),
          customerEmailSnapshot: customer.email ?? null,
          billingAddressSnapshot: customer.billingAddress ?? null,
        };
      }

      let calculated: ReturnType<typeof calculateOrderHeaderTotals> | null = null;
      if (input.items !== undefined) {
        calculated = this.computeTotalsOrThrow(
          input.items.map((item) => ({
            quantity: item.quantity,
            unitAmount: item.unitPrice,
            discountAmount: item.discountAmount ?? '0.00',
            taxAmount: item.taxAmount ?? '0.00',
          })),
        );

        const variantMap = await this.loadActiveVariantsMap(tx, companyId, input.items);

        await tx
          .delete(invoiceItems)
          .where(
            and(
              eq(invoiceItems.companyId, companyId),
              eq(invoiceItems.invoiceId, id),
            ),
          );

        await tx.insert(invoiceItems).values(
          input.items.map((item, index) => {
            const lineTotals = calculated!.lines[index]!;
            const variant = item.productVariantId
              ? variantMap.get(item.productVariantId)
              : undefined;
            return {
              companyId,
              invoiceId: id,
              salesOrderItemId: null,
              productVariantId: item.productVariantId ?? null,
              description: item.description,
              skuSnapshot: item.skuSnapshot ?? variant?.sku ?? null,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountAmount: lineTotals.discountAmount,
              taxAmount: lineTotals.taxAmount,
              totalAmount: lineTotals.totalAmount,
            };
          }),
        );
      }

      const [updated] = await tx
        .update(invoices)
        .set({
          ...(customerPatch ?? {}),
          ...(input.issueDate !== undefined ? { issueDate: input.issueDate } : {}),
          ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(calculated
            ? {
                subtotal: calculated.subtotal,
                discountAmount: calculated.discountAmount,
                taxAmount: calculated.taxAmount,
                totalAmount: calculated.totalAmount,
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'invoice.updated',
        entityType: 'invoice',
        entityId: id,
        oldValues: {
          issueDate: existing.issueDate,
          dueDate: existing.dueDate,
          totalAmount: existing.totalAmount,
        },
        newValues: {
          issueDate: updated.issueDate,
          dueDate: updated.dueDate,
          totalAmount: updated.totalAmount,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, updated);
    });
  }

  async issue(
    companyId: string,
    userId: string,
    id: string,
    idempotencyKey?: string | null,
    ipAddress?: string | null,
  ): Promise<InvoiceDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const result = await this.idempotencyService.execute<InvoiceDetail>({
        tx,
        companyId,
        endpoint: 'POST /api/v1/finance/invoices/:id/issue',
        idempotencyKey,
        requestPayload: { id },
        statusCode: 200,
        execute: async () => {
          const [invoice] = await tx
            .select()
            .from(invoices)
            .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)))
            .for('update');

          if (!invoice) {
            throw new AppError('RESOURCE_NOT_FOUND', 404, 'Invoice not found.');
          }

          if (invoice.status !== 'DRAFT') {
            throw new AppError(
              'INVALID_STATUS_TRANSITION',
              409,
              `Cannot issue invoice in status ${invoice.status}.`,
            );
          }

          const [{ itemCount }] = await tx
            .select({ itemCount: sql<number>`count(*)::int` })
            .from(invoiceItems)
            .where(
              and(
                eq(invoiceItems.companyId, companyId),
                eq(invoiceItems.invoiceId, id),
              ),
            );

          if (itemCount < 1) {
            throw new AppError(
              'VALIDATION_ERROR',
              422,
              'Cannot issue an invoice without line items.',
            );
          }

          if (parseMoneyToMinorUnits(invoice.totalAmount) <= 0n) {
            throw new AppError(
              'VALIDATION_ERROR',
              422,
              'Cannot issue an invoice with a zero total amount.',
            );
          }

          const now = new Date();
          const [updated] = await tx
            .update(invoices)
            .set({
              status: 'ISSUED',
              issuedAt: now,
              updatedAt: now,
            })
            .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)))
            .returning();

          await this.auditLogsService.record(tx, {
            companyId,
            userId,
            action: 'invoice.issued',
            entityType: 'invoice',
            entityId: id,
            oldValues: { status: invoice.status },
            newValues: { status: updated.status, issuedAt: now.toISOString() },
            ipAddress: ipAddress ?? null,
          });

          return this.buildDetail(tx, companyId, updated);
        },
      });

      return result.data;
    });
  }

  async voidInvoice(
    companyId: string,
    userId: string,
    id: string,
    input: VoidInvoiceInput,
    ipAddress?: string | null,
  ): Promise<InvoiceDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)))
        .for('update');

      if (!invoice) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Invoice not found.');
      }

      if (invoice.status !== 'DRAFT' && invoice.status !== 'ISSUED') {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          `Cannot void invoice in status ${invoice.status}.`,
        );
      }

      const [activePayment] = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(
          and(
            eq(payments.companyId, companyId),
            eq(payments.invoiceId, id),
            eq(payments.status, 'ACTIVE'),
          ),
        )
        .limit(1);

      if (activePayment || parseMoneyToMinorUnits(invoice.amountPaid) > 0n) {
        throw new AppError(
          'INVALID_STATUS_TRANSITION',
          409,
          'Cannot void an invoice that has active payments. Void all active payments first.',
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(invoices)
        .set({
          status: 'VOID',
          voidedAt: now,
          voidReason: input.reason ?? null,
          updatedAt: now,
        })
        .where(and(eq(invoices.companyId, companyId), eq(invoices.id, id)))
        .returning();

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'invoice.voided',
        entityType: 'invoice',
        entityId: id,
        oldValues: { status: invoice.status },
        newValues: {
          status: updated.status,
          voidedAt: now.toISOString(),
          voidReason: updated.voidReason,
        },
        ipAddress: ipAddress ?? null,
      });

      return this.buildDetail(tx, companyId, updated);
    });
  }
}
