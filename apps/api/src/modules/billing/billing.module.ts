import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { RazorpayService } from './razorpay.service';

@Module({
  imports: [AuditLogsModule],
  controllers: [BillingController],
  providers: [BillingService, RazorpayService],
  exports: [BillingService, RazorpayService],
})
export class BillingModule {}
