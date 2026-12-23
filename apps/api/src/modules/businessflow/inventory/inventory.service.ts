import { Injectable } from '@nestjs/common';
import type {
  CreateInventoryTransferInput,
  CreateStockAdjustmentInput,
  InventoryBalanceSummary,
  InventoryQuery,
  InventoryTransferDetail,
  InventoryTransferSummary,
  PaginationMeta,
  StockMovementQuery,
  StockMovementSummary,
  StockMovementType,
  TransferQuery,
  TransferStatus,
} from '@workspace/shared';
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { AppError } from '../../../common/filters/all-exceptions.filter';
import { DatabaseService, type DrizzleTx } from '../../../infrastructure/database/database.service';
import {
  inventory,
  inventoryTransferItems,
  inventoryTransfers,
  products,
  productVariants,
  stockMovements,
  warehouses,
} from '../../../infrastructure/database/schema';
import { AuditLogsService } from '../../audit-logs/audit-logs.service';

export interface InventoryKey {
  warehouseId: string;
  productVariantId: string;
}

export interface StockLineDelta {
  productVariantId: string;
  quantity: number;
}

export interface InventoryTxStockOperation {
  companyId: string;
  userId: string;
  warehouseId: string;
  items: readonly StockLineDelta[];
  referenceType: string;
  referenceId: string;
  notes?: string | null;
}

/** Deduplicates and sorts (warehouseId, productVariantId) pairs in deterministic ASCII order to prevent deadlocks. */
export function sortInventoryKeys(keys: readonly InventoryKey[]): InventoryKey[] {
  const seen = new Map<string, InventoryKey>();
  for (const key of keys) {
    seen.set(`${key.warehouseId}:${key.productVariantId}`, key);
  }
  return Array.from(seen.values()).sort((a, b) => {
    if (a.warehouseId !== b.warehouseId) {
      return a.warehouseId < b.warehouseId ? -1 : 1;
    }
    if (a.productVariantId !== b.productVariantId) {
      return a.productVariantId < b.productVariantId ? -1 : 1;
    }
    return 0;
  });
}

function consolidateItems(items: readonly StockLineDelta[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const item of items) {
    totals.set(item.productVariantId, (totals.get(item.productVariantId) ?? 0) + item.quantity);
  }
  return totals;
}

function makeKey(warehouseId: string, productVariantId: string): string {
  return `${warehouseId}:${productVariantId}`;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async lockSortedInventoryRows(
    tx: DrizzleTx,
    companyId: string,
    keys: readonly InventoryKey[],
    seedMissing = false,
  ): Promise<Map<string, typeof inventory.$inferSelect>> {
    const sorted = sortInventoryKeys(keys);
    if (sorted.length === 0) {
      return new Map();
    }

    if (seedMissing) {
      for (const key of sorted) {
        await tx
          .insert(inventory)
          .values({
            companyId,
            warehouseId: key.warehouseId,
            productVariantId: key.productVariantId,
            quantityOnHand: 0,
            quantityReserved: 0,
          })
          .onConflictDoNothing({
            target: [inventory.companyId, inventory.warehouseId, inventory.productVariantId],
          });
      }
    }

    const rowMap = new Map<string, typeof inventory.$inferSelect>();
    for (const key of sorted) {
      const [locked] = await tx
        .select()
        .from(inventory)
        .where(
          and(
            eq(inventory.companyId, companyId),
            eq(inventory.warehouseId, key.warehouseId),
            eq(inventory.productVariantId, key.productVariantId),
          ),
        )
        .for('update');

      if (locked) {
        rowMap.set(makeKey(key.warehouseId, key.productVariantId), locked);
      }
    }

    return rowMap;
  }

  async receiveStockInTx(tx: DrizzleTx, params: InventoryTxStockOperation): Promise<void> {
    const totals = consolidateItems(params.items);
    const keys = Array.from(totals.keys()).map((productVariantId) => ({
      warehouseId: params.warehouseId,
      productVariantId,
    }));

    const lockedRows = await this.lockSortedInventoryRows(tx, params.companyId, keys, true);
    const now = new Date();

    for (const key of sortInventoryKeys(keys)) {
      const qty = totals.get(key.productVariantId) ?? 0;
      if (qty <= 0) {
        continue;
      }
      const current = lockedRows.get(makeKey(key.warehouseId, key.productVariantId));
      if (!current) {
        throw new AppError('INTERNAL_ERROR', 500, 'Failed to lock inventory balance row.');
      }

      await tx
        .update(inventory)
        .set({
          quantityOnHand: current.quantityOnHand + qty,
          updatedAt: now,
        })
        .where(eq(inventory.id, current.id));

      await tx.insert(stockMovements).values({
        companyId: params.companyId,
        warehouseId: key.warehouseId,
        productVariantId: key.productVariantId,
        movementType: 'PURCHASE_RECEIPT',
        quantity: qty,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes ?? null,
        createdBy: params.userId,
      });
    }
  }

  async reserveStockInTx(tx: DrizzleTx, params: InventoryTxStockOperation): Promise<void> {
    const totals = consolidateItems(params.items);
    const keys = Array.from(totals.keys()).map((productVariantId) => ({
      warehouseId: params.warehouseId,
      productVariantId,
    }));

    const lockedRows = await this.lockSortedInventoryRows(tx, params.companyId, keys, false);
    const now = new Date();

    for (const key of sortInventoryKeys(keys)) {
      const qty = totals.get(key.productVariantId) ?? 0;
      if (qty <= 0) {
        continue;
      }
      const current = lockedRows.get(makeKey(key.warehouseId, key.productVariantId));
      const available = current ? current.quantityOnHand - current.quantityReserved : 0;

      if (!current || available < qty) {
        throw new AppError(
          'INSUFFICIENT_STOCK',
          409,
          `Insufficient available stock for variant ${key.productVariantId} (available: ${available}, requested: ${qty}).`,
        );
      }

      await tx
        .update(inventory)
        .set({
          quantityReserved: current.quantityReserved + qty,
          updatedAt: now,
        })
        .where(eq(inventory.id, current.id));

      await tx.insert(stockMovements).values({
        companyId: params.companyId,
        warehouseId: key.warehouseId,
        productVariantId: key.productVariantId,
        movementType: 'RESERVATION',
        quantity: qty,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes ?? null,
        createdBy: params.userId,
      });
    }
  }

  async releaseReservedStockInTx(tx: DrizzleTx, params: InventoryTxStockOperation): Promise<void> {
    const totals = consolidateItems(params.items);
    const keys = Array.from(totals.keys()).map((productVariantId) => ({
      warehouseId: params.warehouseId,
      productVariantId,
    }));

    const lockedRows = await this.lockSortedInventoryRows(tx, params.companyId, keys, false);
    const now = new Date();

    for (const key of sortInventoryKeys(keys)) {
      const qty = totals.get(key.productVariantId) ?? 0;
      if (qty <= 0) {
        continue;
      }
      const current = lockedRows.get(makeKey(key.warehouseId, key.productVariantId));
      if (!current || current.quantityReserved < qty) {
        throw new AppError(
          'INSUFFICIENT_STOCK',
          409,
          `Cannot release ${qty} reserved units for variant ${key.productVariantId} (reserved: ${current?.quantityReserved ?? 0}).`,
        );
      }

      await tx
        .update(inventory)
        .set({
          quantityReserved: current.quantityReserved - qty,
          updatedAt: now,
        })
        .where(eq(inventory.id, current.id));

      await tx.insert(stockMovements).values({
        companyId: params.companyId,
        warehouseId: key.warehouseId,
        productVariantId: key.productVariantId,
        movementType: 'RELEASE',
        quantity: -qty,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes ?? null,
        createdBy: params.userId,
      });
    }
  }

  async deductReservedStockInTx(tx: DrizzleTx, params: InventoryTxStockOperation): Promise<void> {
    const totals = consolidateItems(params.items);
    const keys = Array.from(totals.keys()).map((productVariantId) => ({
      warehouseId: params.warehouseId,
      productVariantId,
    }));

    const lockedRows = await this.lockSortedInventoryRows(tx, params.companyId, keys, false);
    const now = new Date();

    for (const key of sortInventoryKeys(keys)) {
      const qty = totals.get(key.productVariantId) ?? 0;
      if (qty <= 0) {
        continue;
      }
      const current = lockedRows.get(makeKey(key.warehouseId, key.productVariantId));
      if (!current || current.quantityReserved < qty || current.quantityOnHand < qty) {
        throw new AppError(
          'INSUFFICIENT_STOCK',
          409,
          `Cannot deduct ${qty} reserved units for variant ${key.productVariantId} (on hand: ${current?.quantityOnHand ?? 0}, reserved: ${current?.quantityReserved ?? 0}).`,
        );
      }

      await tx
        .update(inventory)
        .set({
          quantityOnHand: current.quantityOnHand - qty,
          quantityReserved: current.quantityReserved - qty,
          updatedAt: now,
        })
        .where(and(eq(inventory.companyId, params.companyId), eq(inventory.id, current.id)));

      await tx.insert(stockMovements).values({
        companyId: params.companyId,
        warehouseId: key.warehouseId,
        productVariantId: key.productVariantId,
        movementType: 'SALE',
        quantity: -qty,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes ?? null,
        createdBy: params.userId,
      });
    }
  }

  async returnStockInTx(tx: DrizzleTx, params: InventoryTxStockOperation): Promise<void> {
    const totals = consolidateItems(params.items);
    const keys = Array.from(totals.keys()).map((productVariantId) => ({
      warehouseId: params.warehouseId,
      productVariantId,
    }));

    const lockedRows = await this.lockSortedInventoryRows(tx, params.companyId, keys, true);
    const now = new Date();

    for (const key of sortInventoryKeys(keys)) {
      const qty = totals.get(key.productVariantId) ?? 0;
      if (qty <= 0) {
        continue;
      }
      const current = lockedRows.get(makeKey(key.warehouseId, key.productVariantId));
      if (!current) {
        throw new AppError('INTERNAL_ERROR', 500, 'Failed to lock inventory balance row.');
      }

      await tx
        .update(inventory)
        .set({
          quantityOnHand: current.quantityOnHand + qty,
          updatedAt: now,
        })
        .where(and(eq(inventory.companyId, params.companyId), eq(inventory.id, current.id)));

      await tx.insert(stockMovements).values({
        companyId: params.companyId,
        warehouseId: key.warehouseId,
        productVariantId: key.productVariantId,
        movementType: 'SALE_RETURN',
        quantity: qty,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        notes: params.notes ?? null,
        createdBy: params.userId,
      });
    }
  }

  async listBalances(
    companyId: string,
    query: InventoryQuery,
  ): Promise<{ data: InventoryBalanceSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(inventory.companyId, companyId)];

      if (query.warehouseId) {
        conditions.push(eq(inventory.warehouseId, query.warehouseId));
      }
      if (query.productVariantId) {
        conditions.push(eq(inventory.productVariantId, query.productVariantId));
      }
      if (query.lowStock) {
        conditions.push(
          sql`(${inventory.quantityOnHand} - ${inventory.quantityReserved}) <= ${query.lowStockThreshold}`,
        );
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(products.name, pattern),
            ilike(productVariants.name, pattern),
            ilike(productVariants.sku, pattern),
            ilike(warehouses.name, pattern),
            ilike(warehouses.code, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(inventory)
        .innerJoin(warehouses, eq(inventory.warehouseId, warehouses.id))
        .innerJoin(productVariants, eq(inventory.productVariantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(whereClause);

      const sortExpr =
        query.sortBy === 'quantity_on_hand'
          ? query.order === 'asc'
            ? asc(inventory.quantityOnHand)
            : desc(inventory.quantityOnHand)
          : query.sortBy === 'quantity_available'
            ? query.order === 'asc'
              ? asc(sql`${inventory.quantityOnHand} - ${inventory.quantityReserved}`)
              : desc(sql`${inventory.quantityOnHand} - ${inventory.quantityReserved}`)
            : query.order === 'asc'
              ? asc(inventory.updatedAt)
              : desc(inventory.updatedAt);

      const rows = await tx
        .select({
          id: inventory.id,
          companyId: inventory.companyId,
          warehouseId: inventory.warehouseId,
          warehouseName: warehouses.name,
          warehouseCode: warehouses.code,
          productId: products.id,
          productName: products.name,
          productVariantId: productVariants.id,
          variantName: productVariants.name,
          sku: productVariants.sku,
          quantityOnHand: inventory.quantityOnHand,
          quantityReserved: inventory.quantityReserved,
          createdAt: inventory.createdAt,
          updatedAt: inventory.updatedAt,
        })
        .from(inventory)
        .innerJoin(warehouses, eq(inventory.warehouseId, warehouses.id))
        .innerJoin(productVariants, eq(inventory.productVariantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(whereClause)
        .orderBy(sortExpr, asc(inventory.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map((row) => ({
          ...row,
          quantityAvailable: row.quantityOnHand - row.quantityReserved,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        })),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getBalanceById(companyId: string, id: string): Promise<InventoryBalanceSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select({
          id: inventory.id,
          companyId: inventory.companyId,
          warehouseId: inventory.warehouseId,
          warehouseName: warehouses.name,
          warehouseCode: warehouses.code,
          productId: products.id,
          productName: products.name,
          productVariantId: productVariants.id,
          variantName: productVariants.name,
          sku: productVariants.sku,
          quantityOnHand: inventory.quantityOnHand,
          quantityReserved: inventory.quantityReserved,
          createdAt: inventory.createdAt,
          updatedAt: inventory.updatedAt,
        })
        .from(inventory)
        .innerJoin(warehouses, eq(inventory.warehouseId, warehouses.id))
        .innerJoin(productVariants, eq(inventory.productVariantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(and(eq(inventory.companyId, companyId), eq(inventory.id, id)))
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Inventory record not found.');
      }

      return {
        ...row,
        quantityAvailable: row.quantityOnHand - row.quantityReserved,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  async listMovements(
    companyId: string,
    query: StockMovementQuery,
  ): Promise<{ data: StockMovementSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(stockMovements.companyId, companyId)];

      if (query.warehouseId) {
        conditions.push(eq(stockMovements.warehouseId, query.warehouseId));
      }
      if (query.productVariantId) {
        conditions.push(eq(stockMovements.productVariantId, query.productVariantId));
      }
      if (query.movementType) {
        conditions.push(eq(stockMovements.movementType, query.movementType));
      }
      if (query.from) {
        conditions.push(gte(stockMovements.createdAt, new Date(query.from)));
      }
      if (query.to) {
        conditions.push(lte(stockMovements.createdAt, new Date(query.to)));
      }
      if (query.search) {
        const pattern = `%${query.search}%`;
        conditions.push(
          or(
            ilike(products.name, pattern),
            ilike(productVariants.sku, pattern),
            ilike(stockMovements.notes, pattern),
          )!,
        );
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(stockMovements)
        .innerJoin(warehouses, eq(stockMovements.warehouseId, warehouses.id))
        .innerJoin(productVariants, eq(stockMovements.productVariantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(whereClause);

      const rows = await tx
        .select({
          id: stockMovements.id,
          companyId: stockMovements.companyId,
          warehouseId: stockMovements.warehouseId,
          warehouseName: warehouses.name,
          productVariantId: stockMovements.productVariantId,
          productName: products.name,
          variantName: productVariants.name,
          sku: productVariants.sku,
          movementType: stockMovements.movementType,
          quantity: stockMovements.quantity,
          referenceType: stockMovements.referenceType,
          referenceId: stockMovements.referenceId,
          notes: stockMovements.notes,
          createdBy: stockMovements.createdBy,
          createdAt: stockMovements.createdAt,
        })
        .from(stockMovements)
        .innerJoin(warehouses, eq(stockMovements.warehouseId, warehouses.id))
        .innerJoin(productVariants, eq(stockMovements.productVariantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(whereClause)
        .orderBy(query.order === 'asc' ? asc(stockMovements.createdAt) : desc(stockMovements.createdAt))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      return {
        data: rows.map((row) => ({
          ...row,
          movementType: row.movementType as StockMovementType,
          createdAt: row.createdAt.toISOString(),
        })),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async adjustStock(
    companyId: string,
    userId: string,
    input: CreateStockAdjustmentInput,
    ipAddress?: string | null,
  ): Promise<InventoryBalanceSummary> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [wh] = await tx
        .select()
        .from(warehouses)
        .where(
          and(
            eq(warehouses.companyId, companyId),
            eq(warehouses.id, input.warehouseId),
            eq(warehouses.status, 'ACTIVE'),
          ),
        )
        .limit(1);

      if (!wh) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active warehouse not found.');
      }

      const [variant] = await tx
        .select({
          id: productVariants.id,
          name: productVariants.name,
          sku: productVariants.sku,
          productId: products.id,
          productName: products.name,
        })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(
          and(
            eq(productVariants.companyId, companyId),
            eq(productVariants.id, input.productVariantId),
            eq(productVariants.status, 'ACTIVE'),
            isNull(productVariants.deletedAt),
            isNull(products.deletedAt),
          ),
        )
        .limit(1);

      if (!variant) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Active product variant not found.');
      }

      const keys = [{ warehouseId: input.warehouseId, productVariantId: input.productVariantId }];
      const lockedMap = await this.lockSortedInventoryRows(
        tx,
        companyId,
        keys,
        input.quantityChange > 0,
      );
      const current = lockedMap.get(makeKey(input.warehouseId, input.productVariantId));
      const currentOnHand = current?.quantityOnHand ?? 0;
      const currentReserved = current?.quantityReserved ?? 0;
      const nextOnHand = currentOnHand + input.quantityChange;

      if (!current || nextOnHand < currentReserved || nextOnHand < 0) {
        throw new AppError(
          'INSUFFICIENT_STOCK',
          409,
          `Adjustment would make available stock negative (on hand: ${currentOnHand}, reserved: ${currentReserved}, change: ${input.quantityChange}).`,
        );
      }

      const [updated] = await tx
        .update(inventory)
        .set({
          quantityOnHand: nextOnHand,
          updatedAt: new Date(),
        })
        .where(eq(inventory.id, current.id))
        .returning();

      const combinedNotes = input.notes ? `${input.reason} — ${input.notes}` : input.reason;

      await tx.insert(stockMovements).values({
        companyId,
        warehouseId: input.warehouseId,
        productVariantId: input.productVariantId,
        movementType: 'ADJUSTMENT',
        quantity: input.quantityChange,
        referenceType: 'ADJUSTMENT',
        referenceId: updated.id,
        notes: combinedNotes,
        createdBy: userId,
      });

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'inventory.adjusted',
        entityType: 'inventory',
        entityId: updated.id,
        oldValues: { quantityOnHand: currentOnHand, quantityReserved: currentReserved },
        newValues: {
          quantityOnHand: updated.quantityOnHand,
          quantityReserved: updated.quantityReserved,
          quantityChange: input.quantityChange,
          reason: input.reason,
        },
        ipAddress: ipAddress ?? null,
      });

      return {
        id: updated.id,
        companyId: updated.companyId,
        warehouseId: wh.id,
        warehouseName: wh.name,
        warehouseCode: wh.code,
        productId: variant.productId,
        productName: variant.productName,
        productVariantId: variant.id,
        variantName: variant.name,
        sku: variant.sku,
        quantityOnHand: updated.quantityOnHand,
        quantityReserved: updated.quantityReserved,
        quantityAvailable: updated.quantityOnHand - updated.quantityReserved,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      };
    });
  }

  async createTransfer(
    companyId: string,
    userId: string,
    input: CreateInventoryTransferInput,
    ipAddress?: string | null,
  ): Promise<InventoryTransferDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const whRows = await tx
        .select()
        .from(warehouses)
        .where(
          and(
            eq(warehouses.companyId, companyId),
            eq(warehouses.status, 'ACTIVE'),
            inArray(warehouses.id, [input.sourceWarehouseId, input.destinationWarehouseId]),
          ),
        );

      const sourceWh = whRows.find((w) => w.id === input.sourceWarehouseId);
      const destWh = whRows.find((w) => w.id === input.destinationWarehouseId);
      if (!sourceWh || !destWh) {
        throw new AppError(
          'RESOURCE_NOT_FOUND',
          404,
          'Active source and destination warehouses are required.',
        );
      }

      const variantIds = input.items.map((item) => item.productVariantId);
      const variantRows = await tx
        .select({
          id: productVariants.id,
          name: productVariants.name,
          sku: productVariants.sku,
          productName: products.name,
        })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(
          and(
            eq(productVariants.companyId, companyId),
            inArray(productVariants.id, variantIds),
            eq(productVariants.status, 'ACTIVE'),
            isNull(productVariants.deletedAt),
            isNull(products.deletedAt),
          ),
        );

      if (variantRows.length !== variantIds.length) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'One or more product variants not found.');
      }
      const variantMap = new Map(variantRows.map((v) => [v.id, v]));

      // Seed missing destination rows in deterministic order, then lock ALL source+dest pairs in one sorted pass
      const destKeys = input.items.map((item) => ({
        warehouseId: destWh.id,
        productVariantId: item.productVariantId,
      }));
      const sourceKeys = input.items.map((item) => ({
        warehouseId: sourceWh.id,
        productVariantId: item.productVariantId,
      }));

      for (const key of sortInventoryKeys(destKeys)) {
        await tx
          .insert(inventory)
          .values({
            companyId,
            warehouseId: key.warehouseId,
            productVariantId: key.productVariantId,
            quantityOnHand: 0,
            quantityReserved: 0,
          })
          .onConflictDoNothing({
            target: [inventory.companyId, inventory.warehouseId, inventory.productVariantId],
          });
      }

      const lockedMap = await this.lockSortedInventoryRows(
        tx,
        companyId,
        [...sourceKeys, ...destKeys],
        false,
      );

      for (const item of input.items) {
        const srcRow = lockedMap.get(makeKey(sourceWh.id, item.productVariantId));
        const available = srcRow ? srcRow.quantityOnHand - srcRow.quantityReserved : 0;
        if (!srcRow || available < item.quantity) {
          const variant = variantMap.get(item.productVariantId);
          throw new AppError(
            'INSUFFICIENT_STOCK',
            409,
            `Insufficient stock for SKU ${variant?.sku ?? item.productVariantId} in ${sourceWh.name} (available: ${available}, requested: ${item.quantity}).`,
          );
        }
      }

      const [transfer] = await tx
        .insert(inventoryTransfers)
        .values({
          companyId,
          sourceWarehouseId: sourceWh.id,
          destinationWarehouseId: destWh.id,
          status: 'COMPLETED',
          notes: input.notes ?? null,
          createdBy: userId,
        })
        .returning();

      const now = new Date();
      const insertedItems: InventoryTransferDetail['items'] = [];
      let totalQuantity = 0;

      for (const item of input.items) {
        const srcRow = lockedMap.get(makeKey(sourceWh.id, item.productVariantId))!;
        const dstRow = lockedMap.get(makeKey(destWh.id, item.productVariantId))!;
        const variant = variantMap.get(item.productVariantId)!;

        await tx
          .update(inventory)
          .set({ quantityOnHand: srcRow.quantityOnHand - item.quantity, updatedAt: now })
          .where(eq(inventory.id, srcRow.id));

        await tx
          .update(inventory)
          .set({ quantityOnHand: dstRow.quantityOnHand + item.quantity, updatedAt: now })
          .where(eq(inventory.id, dstRow.id));

        const [transferItem] = await tx
          .insert(inventoryTransferItems)
          .values({
            companyId,
            transferId: transfer.id,
            productVariantId: item.productVariantId,
            quantity: item.quantity,
          })
          .returning();

        await tx.insert(stockMovements).values([
          {
            companyId,
            warehouseId: sourceWh.id,
            productVariantId: item.productVariantId,
            movementType: 'TRANSFER_OUT',
            quantity: -item.quantity,
            referenceType: 'INVENTORY_TRANSFER',
            referenceId: transfer.id,
            notes: input.notes ?? `Transfer to ${destWh.name}`,
            createdBy: userId,
          },
          {
            companyId,
            warehouseId: destWh.id,
            productVariantId: item.productVariantId,
            movementType: 'TRANSFER_IN',
            quantity: item.quantity,
            referenceType: 'INVENTORY_TRANSFER',
            referenceId: transfer.id,
            notes: input.notes ?? `Transfer from ${sourceWh.name}`,
            createdBy: userId,
          },
        ]);

        totalQuantity += item.quantity;
        insertedItems.push({
          id: transferItem.id,
          productVariantId: item.productVariantId,
          productName: variant.productName,
          variantName: variant.name,
          sku: variant.sku,
          quantity: item.quantity,
        });
      }

      await this.auditLogsService.record(tx, {
        companyId,
        userId,
        action: 'inventory.transferred',
        entityType: 'inventory_transfer',
        entityId: transfer.id,
        newValues: {
          sourceWarehouseId: sourceWh.id,
          destinationWarehouseId: destWh.id,
          itemCount: insertedItems.length,
          totalQuantity,
        },
        ipAddress: ipAddress ?? null,
      });

      return {
        id: transfer.id,
        companyId: transfer.companyId,
        sourceWarehouseId: sourceWh.id,
        sourceWarehouseName: sourceWh.name,
        destinationWarehouseId: destWh.id,
        destinationWarehouseName: destWh.name,
        status: transfer.status as TransferStatus,
        notes: transfer.notes ?? null,
        createdBy: transfer.createdBy ?? null,
        itemCount: insertedItems.length,
        totalQuantity,
        items: insertedItems,
        createdAt: transfer.createdAt.toISOString(),
        updatedAt: transfer.updatedAt.toISOString(),
      };
    });
  }

  async listTransfers(
    companyId: string,
    query: TransferQuery,
  ): Promise<{ data: InventoryTransferSummary[]; meta: PaginationMeta }> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const conditions = [eq(inventoryTransfers.companyId, companyId)];

      if (query.warehouseId) {
        conditions.push(
          or(
            eq(inventoryTransfers.sourceWarehouseId, query.warehouseId),
            eq(inventoryTransfers.destinationWarehouseId, query.warehouseId),
          )!,
        );
      }
      if (query.status) {
        conditions.push(eq(inventoryTransfers.status, query.status));
      }

      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(inventoryTransfers)
        .where(whereClause);

      const rows = await tx
        .select()
        .from(inventoryTransfers)
        .where(whereClause)
        .orderBy(
          query.order === 'asc'
            ? asc(inventoryTransfers.createdAt)
            : desc(inventoryTransfers.createdAt),
        )
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);

      if (rows.length === 0) {
        return {
          data: [],
          meta: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
          },
        };
      }

      const whIds = Array.from(
        new Set(rows.flatMap((r) => [r.sourceWarehouseId, r.destinationWarehouseId])),
      );
      const whRows = await tx
        .select({ id: warehouses.id, name: warehouses.name })
        .from(warehouses)
        .where(and(eq(warehouses.companyId, companyId), inArray(warehouses.id, whIds)));
      const whNameById = new Map(whRows.map((w) => [w.id, w.name]));

      const transferIds = rows.map((r) => r.id);
      const itemRows = await tx
        .select({
          transferId: inventoryTransferItems.transferId,
          quantity: inventoryTransferItems.quantity,
        })
        .from(inventoryTransferItems)
        .where(
          and(
            eq(inventoryTransferItems.companyId, companyId),
            inArray(inventoryTransferItems.transferId, transferIds),
          ),
        );

      const stats = new Map<string, { itemCount: number; totalQuantity: number }>();
      for (const item of itemRows) {
        const current = stats.get(item.transferId) ?? { itemCount: 0, totalQuantity: 0 };
        stats.set(item.transferId, {
          itemCount: current.itemCount + 1,
          totalQuantity: current.totalQuantity + item.quantity,
        });
      }

      return {
        data: rows.map((row) => {
          const st = stats.get(row.id) ?? { itemCount: 0, totalQuantity: 0 };
          return {
            id: row.id,
            companyId: row.companyId,
            sourceWarehouseId: row.sourceWarehouseId,
            sourceWarehouseName: whNameById.get(row.sourceWarehouseId) ?? 'Unknown',
            destinationWarehouseId: row.destinationWarehouseId,
            destinationWarehouseName: whNameById.get(row.destinationWarehouseId) ?? 'Unknown',
            status: row.status as TransferStatus,
            notes: row.notes ?? null,
            createdBy: row.createdBy ?? null,
            itemCount: st.itemCount,
            totalQuantity: st.totalQuantity,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          };
        }),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        },
      };
    });
  }

  async getTransferById(companyId: string, id: string): Promise<InventoryTransferDetail> {
    return this.databaseService.runInTenantTransaction(companyId, async (tx) => {
      const [row] = await tx
        .select()
        .from(inventoryTransfers)
        .where(and(eq(inventoryTransfers.companyId, companyId), eq(inventoryTransfers.id, id)))
        .limit(1);

      if (!row) {
        throw new AppError('RESOURCE_NOT_FOUND', 404, 'Inventory transfer not found.');
      }

      const whRows = await tx
        .select({ id: warehouses.id, name: warehouses.name })
        .from(warehouses)
        .where(
          and(
            eq(warehouses.companyId, companyId),
            inArray(warehouses.id, [row.sourceWarehouseId, row.destinationWarehouseId]),
          ),
        );
      const whNameById = new Map(whRows.map((w) => [w.id, w.name]));

      const itemRows = await tx
        .select({
          id: inventoryTransferItems.id,
          productVariantId: inventoryTransferItems.productVariantId,
          productName: products.name,
          variantName: productVariants.name,
          sku: productVariants.sku,
          quantity: inventoryTransferItems.quantity,
        })
        .from(inventoryTransferItems)
        .innerJoin(productVariants, eq(inventoryTransferItems.productVariantId, productVariants.id))
        .innerJoin(products, eq(productVariants.productId, products.id))
        .where(
          and(
            eq(inventoryTransferItems.companyId, companyId),
            eq(inventoryTransferItems.transferId, row.id),
          ),
        );

      const totalQuantity = itemRows.reduce((sum, item) => sum + item.quantity, 0);

      return {
        id: row.id,
        companyId: row.companyId,
        sourceWarehouseId: row.sourceWarehouseId,
        sourceWarehouseName: whNameById.get(row.sourceWarehouseId) ?? 'Unknown',
        destinationWarehouseId: row.destinationWarehouseId,
        destinationWarehouseName: whNameById.get(row.destinationWarehouseId) ?? 'Unknown',
        status: row.status as TransferStatus,
        notes: row.notes ?? null,
        createdBy: row.createdBy ?? null,
        itemCount: itemRows.length,
        totalQuantity,
        items: itemRows,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }
}
