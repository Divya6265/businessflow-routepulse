import { Module } from '@nestjs/common';
import { BusinessFlowModule } from '../businessflow/businessflow.module';
import { FilesModule } from '../files/files.module';
import { DeliveriesModule } from './deliveries/deliveries.module';
import { FleetModule } from './fleet/fleet.module';

@Module({
  imports: [FleetModule, DeliveriesModule, FilesModule, BusinessFlowModule],
  exports: [FleetModule, DeliveriesModule],
})
export class RoutePulseModule {}
