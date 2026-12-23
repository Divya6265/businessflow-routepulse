import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../../common/idempotency/idempotency.module';
import { InventoryModule } from '../inventory/inventory.module';
import { SalesFulfillmentService } from './sales-fulfillment.service';
import { SalesOrdersController } from './sales-orders.controller';
import { SalesOrdersService } from './sales-orders.service';

@Module({
  imports: [InventoryModule, IdempotencyModule],
  controllers: [SalesOrdersController],
  providers: [SalesOrdersService, SalesFulfillmentService],
  exports: [SalesOrdersService, SalesFulfillmentService],
})
export class SalesOrdersModule {}
