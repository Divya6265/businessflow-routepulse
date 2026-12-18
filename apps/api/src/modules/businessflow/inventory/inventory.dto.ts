import { createZodDto } from 'nestjs-zod';
import {
  CreateInventoryTransferSchema,
  CreateStockAdjustmentSchema,
  InventoryQuerySchema,
  StockMovementQuerySchema,
  TransferQuerySchema,
} from '@workspace/shared';

export class InventoryQueryDto extends createZodDto(InventoryQuerySchema) {}
export class StockMovementQueryDto extends createZodDto(StockMovementQuerySchema) {}
export class CreateStockAdjustmentDto extends createZodDto(CreateStockAdjustmentSchema) {}
export class TransferQueryDto extends createZodDto(TransferQuerySchema) {}
export class CreateInventoryTransferDto extends createZodDto(CreateInventoryTransferSchema) {}
