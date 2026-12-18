import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { WarehousesController } from './warehouses.controller';
import { WarehousesService } from './warehouses.service';

@Module({
  controllers: [WarehousesController, InventoryController],
  providers: [WarehousesService, InventoryService],
  exports: [WarehousesService, InventoryService],
})
export class InventoryModule {}
