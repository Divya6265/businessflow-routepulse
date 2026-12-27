import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../../common/idempotency/idempotency.module';
import { AuditLogsModule } from '../../audit-logs/audit-logs.module';
import { BusinessFlowModule } from '../../businessflow/businessflow.module';
import {
  InvoiceableSalesOrdersController,
  InvoicesController,
} from './invoices.controller';
import { InvoicesService } from './invoices.service';

@Module({
  imports: [IdempotencyModule, AuditLogsModule, BusinessFlowModule],
  controllers: [InvoicesController, InvoiceableSalesOrdersController],
  providers: [InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
