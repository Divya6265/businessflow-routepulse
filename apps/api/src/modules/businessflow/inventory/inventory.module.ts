import { Module } from '@nestjs/common';
import { BillingModule } from '../../billing/billing.module';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { WarehousesController } from './warehouses.controller';
import { WarehousesService } from './warehouses.service';

@Module({
  imports: [BillingModule],
  controllers: [WarehousesController, InventoryController],
  providers: [WarehousesService, InventoryService],
  exports: [WarehousesService, InventoryService],
})
export class InventoryModule {}
