import { Module } from '@nestjs/common';
import { BillingModule } from '../../billing/billing.module';
import { DriversController } from './drivers.controller';
import { DriversService } from './drivers.service';
import { VehiclesController } from './vehicles.controller';
import { VehiclesService } from './vehicles.service';

@Module({
  imports: [BillingModule],
  controllers: [DriversController, VehiclesController],
  providers: [DriversService, VehiclesService],
  exports: [DriversService, VehiclesService],
})
export class FleetModule {}
