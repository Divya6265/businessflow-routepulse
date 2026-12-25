import { Injectable } from '@nestjs/common';
import {
  type BusinessFlowDashboardQuery,
  type BusinessFlowDashboardSummary,
  type PurchaseOrderStatusCounts,
  PurchaseOrderStatusSchema,
  type SalesOrderStatusCounts,
  SalesOrderStatusSchema,
  StockMovementTypeSchema,
} from '@workspace/shared';
import { and, asc, desc, eq, isNull, notInArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import {
  customers,
  inventory,
  products,
  productVariants,
  purchaseOrders,
  salesOrders,
  stockMovements,
  warehouses,
} from '../../../infrastructure/database/schema';

@Injectable()
export class BusinessFlowDashboardService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getSummary(
    companyId: string,
    query: BusinessFlowDashboardQuery,
  ): Promise<BusinessFlowDashboardSummary> {
    const { lowStockThreshold, recentLimit } = query;

    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      // Execute all queries sequentially on the single transaction client (node-postgres).
      const [productCounts] = await tx
        .select({
          totalProducts: sql<number>`COUNT(*)::int`,
          activeProducts: sql<number>`COUNT(*) FILTER (WHERE ${products.status} = 'ACTIVE')::int`,
        })
        .from(products)
        .where(and(eq(products.companyId, companyId), isNull(products.deletedAt)));

      const [warehouseCounts] = await tx
        .select({
          totalWarehouses: sql<number>`COUNT(*)::int`,
          activeWarehouses: sql<number>`COUNT(*) FILTER (WHERE ${warehouses.status} = 'ACTIVE')::int`,
        })
        .from(warehouses)
        .where(eq(warehouses.companyId, companyId));

      const [inventoryTotals] = await tx
        .select({
          totalOnHandUnits: sql<number>`COALESCE(SUM(${inventory.quantityOnHand}), 0)::int`,
          totalReservedUnits: sql<number>`COALESCE(SUM(${inventory.quantityReserved}), 0)::int`,
          inventoryValue: sql<string>`COALESCE(SUM(${inventory.quantityOnHand} * ${productVariants.costPrice}), 0)::numeric(18,2)::text`,
        })
        .from(inventory)
        .innerJoin(
          productVariants,
          and(
            eq(productVariants.companyId, inventory.companyId),
            eq(productVariants.id, inventory.productVariantId),
          ),
        )
        .innerJoin(
          products,
          and(
            eq(products.companyId, productVariants.companyId),
            eq(products.id, productVariants.productId),
          ),
        )
        .innerJoin(
          warehouses,
          and(
            eq(warehouses.companyId, inventory.companyId),
            eq(warehouses.id, inventory.warehouseId),
          ),
        )
        .where(
          and(
            eq(inventory.companyId, companyId),
            isNull(productVariants.deletedAt),
            isNull(products.deletedAt),
          ),
        );

      const availableExpr = sql<number>`(${inventory.quantityOnHand} - ${inventory.quantityReserved})::int`;
      const lowStockCondition = and(
        eq(inventory.companyId, companyId),
        eq(products.productType, 'STOCKED'),
        eq(products.status, 'ACTIVE'),
        eq(productVariants.status, 'ACTIVE'),
        eq(warehouses.status, 'ACTIVE'),
        isNull(products.deletedAt),
        isNull(productVariants.deletedAt),
        sql`(${inventory.quantityOnHand} - ${inventory.quantityReserved}) <= ${lowStockThreshold}`,
      );

      const [lowStockCountRow] = await tx
        .select({
          count: sql<number>`COUNT(*)::int`,
        })
        .from(inventory)
        .innerJoin(
          productVariants,
          and(
            eq(productVariants.companyId, inventory.companyId),
            eq(productVariants.id, inventory.productVariantId),
          ),
        )
        .innerJoin(
          products,
          and(
            eq(products.companyId, productVariants.companyId),
            eq(products.id, productVariants.productId),
          ),
        )
        .innerJoin(
          warehouses,
          and(
            eq(warehouses.companyId, inventory.companyId),
            eq(warehouses.id, inventory.warehouseId),
          ),
        )
        .where(lowStockCondition);

      const lowStockRows = await tx
        .select({
          inventoryId: inventory.id,
          warehouseId: warehouses.id,
          warehouseName: warehouses.name,
          warehouseCode: warehouses.code,
          productId: products.id,
          productName: products.name,
          productVariantId: productVariants.id,
          variantName: productVariants.name,
          sku: productVariants.sku,
          quantityOnHand: inventory.quantityOnHand,
          quantityReserved: inventory.quantityReserved,
          quantityAvailable: availableExpr,
        })
        .from(inventory)
        .innerJoin(
          productVariants,
          and(
            eq(productVariants.companyId, inventory.companyId),
            eq(productVariants.id, inventory.productVariantId),
          ),
        )
        .innerJoin(
          products,
          and(
            eq(products.companyId, productVariants.companyId),
            eq(products.id, productVariants.productId),
          ),
        )
        .innerJoin(
          warehouses,
          and(
            eq(warehouses.companyId, inventory.companyId),
            eq(warehouses.id, inventory.warehouseId),
          ),
        )
        .where(lowStockCondition)
        .orderBy(asc(sql`(${inventory.quantityOnHand} - ${inventory.quantityReserved})`), asc(productVariants.sku))
        .limit(recentLimit);

      const salesStatusRows = await tx
        .select({
          status: salesOrders.status,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(salesOrders)
        .where(eq(salesOrders.companyId, companyId))
        .groupBy(salesOrders.status);

      const salesByStatus: SalesOrderStatusCounts = {
        DRAFT: 0,
        CONFIRMED: 0,
        PROCESSING: 0,
        PARTIALLY_DELIVERED: 0,
        DELIVERED: 0,
        CANCELLED: 0,
      };
      for (const row of salesStatusRows) {
        const parsedStatus = SalesOrderStatusSchema.safeParse(row.status);
        if (parsedStatus.success) {
          salesByStatus[parsedStatus.data] = Number(row.count);
        }
      }

      const [confirmedSalesRow] = await tx
        .select({
          totalValue: sql<string>`COALESCE(SUM(${salesOrders.totalAmount}), 0)::numeric(18,2)::text`,
        })
        .from(salesOrders)
        .where(
          and(
            eq(salesOrders.companyId, companyId),
            notInArray(salesOrders.status, ['DRAFT', 'CANCELLED']),
          ),
        );

      const purchaseStatusRows = await tx
        .select({
          status: purchaseOrders.status,
          count: sql<number>`COUNT(*)::int`,
        })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.companyId, companyId))
        .groupBy(purchaseOrders.status);

      const purchasesByStatus: PurchaseOrderStatusCounts = {
        DRAFT: 0,
        CONFIRMED: 0,
        PARTIALLY_RECEIVED: 0,
        RECEIVED: 0,
        CANCELLED: 0,
      };
      for (const row of purchaseStatusRows) {
        const parsedStatus = PurchaseOrderStatusSchema.safeParse(row.status);
        if (parsedStatus.success) {
          purchasesByStatus[parsedStatus.data] = Number(row.count);
        }
      }

      const draftPurchasesCount = purchasesByStatus.DRAFT;
      const pendingPurchasesCount =
        purchasesByStatus.CONFIRMED + purchasesByStatus.PARTIALLY_RECEIVED;

      const recentSalesRows = await tx
        .select({
          id: salesOrders.id,
          orderNumber: salesOrders.orderNumber,
          orderDate: salesOrders.orderDate,
          status: salesOrders.status,
          totalAmount: sql<string>`${salesOrders.totalAmount}::numeric(18,2)::text`,
          customerId: customers.id,
          customerName: customers.name,
          createdAt: salesOrders.createdAt,
        })
        .from(salesOrders)
        .innerJoin(
          customers,
          and(
            eq(customers.companyId, salesOrders.companyId),
            eq(customers.id, salesOrders.customerId),
          ),
        )
        .where(and(eq(salesOrders.companyId, companyId), eq(customers.companyId, companyId)))
        .orderBy(desc(salesOrders.createdAt), desc(salesOrders.id))
        .limit(recentLimit);

      const recentMovementRows = await tx
        .select({
          id: stockMovements.id,
          movementType: stockMovements.movementType,
          quantity: stockMovements.quantity,
          warehouseName: warehouses.name,
          sku: productVariants.sku,
          productName: products.name,
          referenceType: stockMovements.referenceType,
          createdAt: stockMovements.createdAt,
        })
        .from(stockMovements)
        .innerJoin(
          warehouses,
          and(
            eq(warehouses.companyId, stockMovements.companyId),
            eq(warehouses.id, stockMovements.warehouseId),
          ),
        )
        .innerJoin(
          productVariants,
          and(
            eq(productVariants.companyId, stockMovements.companyId),
            eq(productVariants.id, stockMovements.productVariantId),
          ),
        )
        .innerJoin(
          products,
          and(
            eq(products.companyId, productVariants.companyId),
            eq(products.id, productVariants.productId),
          ),
        )
        .where(eq(stockMovements.companyId, companyId))
        .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
        .limit(recentLimit);

      return {
        totalProducts: Number(productCounts?.totalProducts ?? 0),
        activeProducts: Number(productCounts?.activeProducts ?? 0),
        totalWarehouses: Number(warehouseCounts?.totalWarehouses ?? 0),
        activeWarehouses: Number(warehouseCounts?.activeWarehouses ?? 0),
        totalOnHandUnits: Number(inventoryTotals?.totalOnHandUnits ?? 0),
        totalReservedUnits: Number(inventoryTotals?.totalReservedUnits ?? 0),
        inventoryValue: inventoryTotals?.inventoryValue ?? '0.00',
        lowStockThreshold,
        lowStockCount: Number(lowStockCountRow?.count ?? 0),
        lowStockItems: lowStockRows.map((row) => ({
          inventoryId: row.inventoryId,
          warehouseId: row.warehouseId,
          warehouseName: row.warehouseName,
          warehouseCode: row.warehouseCode,
          productId: row.productId,
          productName: row.productName,
          productVariantId: row.productVariantId,
          variantName: row.variantName,
          sku: row.sku,
          quantityOnHand: Number(row.quantityOnHand),
          quantityReserved: Number(row.quantityReserved),
          quantityAvailable: Number(row.quantityAvailable),
        })),
        salesByStatus,
        confirmedSalesValue: confirmedSalesRow?.totalValue ?? '0.00',
        pendingPurchasesCount,
        draftPurchasesCount,
        purchasesByStatus,
        recentSalesOrders: recentSalesRows.map((row) => ({
          id: row.id,
          orderNumber: row.orderNumber,
          orderDate: row.orderDate,
          status: SalesOrderStatusSchema.parse(row.status),
          totalAmount: row.totalAmount,
          customerId: row.customerId,
          customerName: row.customerName,
          createdAt: row.createdAt.toISOString(),
        })),
        recentMovements: recentMovementRows.map((row) => ({
          id: row.id,
          movementType: StockMovementTypeSchema.parse(row.movementType),
          quantity: Number(row.quantity),
          warehouseName: row.warehouseName,
          sku: row.sku,
          productName: row.productName,
          referenceType: row.referenceType,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    });
  }
}
