import { Module } from '@nestjs/common';
import { DriversController } from './drivers.controller';
import { DriversService } from './drivers.service';
import { VehiclesController } from './vehicles.controller';
import { VehiclesService } from './vehicles.service';

@Module({
  controllers: [DriversController, VehiclesController],
  providers: [DriversService, VehiclesService],
  exports: [DriversService, VehiclesService],
})
export class FleetModule {}
