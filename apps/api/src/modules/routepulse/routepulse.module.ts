import { Module } from '@nestjs/common';
import { BusinessFlowModule } from '../businessflow/businessflow.module';
import { FilesModule } from '../files/files.module';
import { RoutePulseDashboardController } from './dashboard/routepulse-dashboard.controller';
import { RoutePulseDashboardService } from './dashboard/routepulse-dashboard.service';
import { DeliveriesModule } from './deliveries/deliveries.module';
import { FleetModule } from './fleet/fleet.module';
import { RoutesModule } from './routes/routes.module';

@Module({
  imports: [FleetModule, DeliveriesModule, RoutesModule, FilesModule, BusinessFlowModule],
  controllers: [RoutePulseDashboardController],
  providers: [RoutePulseDashboardService],
  exports: [FleetModule, DeliveriesModule, RoutesModule],
})
export class RoutePulseModule {}
