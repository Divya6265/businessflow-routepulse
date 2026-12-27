import { Module } from '@nestjs/common';
import { FinanceDashboardController } from './dashboard/finance-dashboard.controller';
import { FinanceDashboardService } from './dashboard/finance-dashboard.service';
import { ExpensesModule } from './expenses/expenses.module';
import { InvoicesModule } from './invoices/invoices.module';
import { PaymentsModule } from './payments/payments.module';

@Module({
  imports: [InvoicesModule, PaymentsModule, ExpensesModule],
  controllers: [FinanceDashboardController],
  providers: [FinanceDashboardService],
  exports: [InvoicesModule, PaymentsModule, ExpensesModule],
})
export class FinanceModule {}
