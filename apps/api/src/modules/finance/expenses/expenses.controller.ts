import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import {
  AttachExpenseReceiptDto,
  CreateExpenseCategoryDto,
  CreateExpenseDto,
  ExpenseCategoryQueryDto,
  ExpenseQueryDto,
  PresignExpenseReceiptDto,
  UpdateExpenseCategoryDto,
  UpdateExpenseDto,
  VoidExpenseDto,
} from './expenses.dto';
import { ExpensesService } from './expenses.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('Finance — Expenses')
@ApiBearerAuth()
@Controller('finance')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get('expense-categories')
  @RequirePermissions('finance.expense.view')
  @ApiOperation({ summary: 'List expense categories for the active company' })
  async listCategories(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ExpenseCategoryQueryDto,
  ) {
    return this.expensesService.listCategories(tenant.companyId, query);
  }

  @Post('expense-categories')
  @RequirePermissions('finance.category.manage')
  @ApiOperation({ summary: 'Create an expense category' })
  async createCategory(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateExpenseCategoryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.expensesService.createCategory(
      tenant.companyId,
      tenant.userId,
      body,
      getIp(req),
    );
  }

  @Patch('expense-categories/:id')
  @RequirePermissions('finance.category.manage')
  @ApiOperation({ summary: 'Update an expense category' })
  async updateCategory(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateExpenseCategoryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.expensesService.updateCategory(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      getIp(req),
    );
  }

  @Delete('expense-categories/:id')
  @RequirePermissions('finance.category.manage')
  @ApiOperation({ summary: 'Soft-delete an expense category preserving historical expenses' })
  async deleteCategory(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.expensesService.deleteCategory(
      tenant.companyId,
      tenant.userId,
      id,
      getIp(req),
    );
  }

  @Get('expenses')
  @RequirePermissions('finance.expense.view')
  @ApiOperation({ summary: 'List expenses for the active company' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: ExpenseQueryDto) {
    return this.expensesService.list(tenant.companyId, query);
  }

  @Post('expenses')
  @RequirePermissions('finance.expense.create')
  @ApiOperation({ summary: 'Create a draft expense' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateExpenseDto,
    @Req() req: RequestWithIp,
  ) {
    return this.expensesService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get('expenses/:id')
  @RequirePermissions('finance.expense.view')
  @ApiOperation({ summary: 'Get expense details and receipt metadata' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.expensesService.getById(tenant.companyId, id);
  }

  @Patch('expenses/:id')
  @RequirePermissions('finance.expense.update')
  @ApiOperation({ summary: 'Update a draft expense' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateExpenseDto,
    @Req() req: RequestWithIp,
  ) {
    return this.expensesService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post('expenses/:id/record')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('finance.expense.record')
  @ApiOperation({ summary: 'Record a draft expense so it counts toward P&L totals' })
  async record(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.expensesService.record(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Post('expenses/:id/void')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('finance.expense.void')
  @ApiOperation({ summary: 'Void a draft or recorded expense' })
  async voidExpense(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: VoidExpenseDto,
    @Req() req: RequestWithIp,
  ) {
    return this.expensesService.voidExpense(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Post('expenses/:id/receipt/presign')
  @RequirePermissions('finance.expense.update')
  @ApiOperation({ summary: 'Generate a tenant-scoped presigned upload URL for an expense receipt' })
  async presignReceipt(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: PresignExpenseReceiptDto,
  ) {
    return this.expensesService.presignReceipt(tenant.companyId, tenant.userId, id, body);
  }

  @Post('expenses/:id/receipt')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('finance.expense.update')
  @ApiOperation({ summary: 'Attach an uploaded receipt file to an expense' })
  async attachReceipt(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: AttachExpenseReceiptDto,
    @Req() req: RequestWithIp,
  ) {
    return this.expensesService.attachReceipt(
      tenant.companyId,
      tenant.userId,
      id,
      body,
      getIp(req),
    );
  }
}
