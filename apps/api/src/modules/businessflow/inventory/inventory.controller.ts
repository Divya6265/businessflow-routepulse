import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import {
  CreateInventoryTransferDto,
  CreateStockAdjustmentDto,
  InventoryQueryDto,
  StockMovementQueryDto,
  TransferQueryDto,
} from './inventory.dto';
import { InventoryService } from './inventory.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Inventory')
@ApiBearerAuth()
@Controller('businessflow/inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @RequirePermissions('inventory.stock.view')
  @ApiOperation({ summary: 'List stock balances for the active company' })
  async listBalances(@CurrentTenant() tenant: TenantContext, @Query() query: InventoryQueryDto) {
    return this.inventoryService.listBalances(tenant.companyId, query);
  }

  @Get('movements')
  @RequirePermissions('inventory.stock.view')
  @ApiOperation({ summary: 'List append-only stock movement ledger entries' })
  async listMovements(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: StockMovementQueryDto,
  ) {
    return this.inventoryService.listMovements(tenant.companyId, query);
  }

  @Post('adjustments')
  @RequirePermissions('inventory.stock.adjust')
  @ApiOperation({ summary: 'Record an auditable stock adjustment' })
  async adjustStock(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateStockAdjustmentDto,
    @Req() req: RequestWithIp,
  ) {
    return this.inventoryService.adjustStock(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get('transfers')
  @RequirePermissions('inventory.stock.view')
  @ApiOperation({ summary: 'List warehouse stock transfers' })
  async listTransfers(@CurrentTenant() tenant: TenantContext, @Query() query: TransferQueryDto) {
    return this.inventoryService.listTransfers(tenant.companyId, query);
  }

  @Post('transfers')
  @RequirePermissions('inventory.stock.transfer')
  @ApiOperation({ summary: 'Create an atomic inter-warehouse stock transfer' })
  async createTransfer(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateInventoryTransferDto,
    @Req() req: RequestWithIp,
  ) {
    return this.inventoryService.createTransfer(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get('transfers/:id')
  @RequirePermissions('inventory.stock.view')
  @ApiOperation({ summary: 'Get transfer details and items' })
  async getTransferById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.inventoryService.getTransferById(tenant.companyId, id);
  }

  @Get(':id')
  @RequirePermissions('inventory.stock.view')
  @ApiOperation({ summary: 'Get a single inventory balance record' })
  async getBalanceById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.inventoryService.getBalanceById(tenant.companyId, id);
  }
}
