import { Module } from '@nestjs/common';
import { CatalogModule } from './catalog/catalog.module';
import { BusinessFlowDashboardController } from './dashboard/businessflow-dashboard.controller';
import { BusinessFlowDashboardService } from './dashboard/businessflow-dashboard.service';
import { InventoryModule } from './inventory/inventory.module';
import { PurchaseOrdersModule } from './orders/purchase-orders.module';
import { SalesOrdersModule } from './orders/sales-orders.module';
import { PartnersModule } from './partners/partners.module';
import { ReturnsModule } from './returns/returns.module';

@Module({
  imports: [
    CatalogModule,
    InventoryModule,
    PartnersModule,
    PurchaseOrdersModule,
    SalesOrdersModule,
    ReturnsModule,
  ],
  controllers: [BusinessFlowDashboardController],
  providers: [BusinessFlowDashboardService],
  exports: [
    CatalogModule,
    InventoryModule,
    PartnersModule,
    PurchaseOrdersModule,
    SalesOrdersModule,
    ReturnsModule,
  ],
})
export class BusinessFlowModule {}
