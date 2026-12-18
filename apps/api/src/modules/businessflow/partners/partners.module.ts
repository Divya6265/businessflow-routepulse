import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';

@Module({
  controllers: [CustomersController, SuppliersController],
  providers: [CustomersService, SuppliersService],
  exports: [CustomersService, SuppliersService],
})
export class PartnersModule {}
