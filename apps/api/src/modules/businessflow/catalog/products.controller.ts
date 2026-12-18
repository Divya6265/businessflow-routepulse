import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import {
  CreateProductDto,
  CreateVariantDto,
  DeleteVariantDto,
  ProductQueryDto,
  SetDefaultVariantDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './products.dto';
import { ProductsService } from './products.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Products')
@ApiBearerAuth()
@Controller('businessflow/products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @RequirePermissions('products.product.view')
  @ApiOperation({ summary: 'List products with batched variants' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: ProductQueryDto) {
    return this.productsService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('products.product.create')
  @ApiOperation({ summary: 'Create a simple or multi-variant product atomically' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateProductDto,
    @Req() req: RequestWithIp,
  ) {
    return this.productsService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('products.product.view')
  @ApiOperation({ summary: 'Get product details with variants' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.productsService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('products.product.update')
  @ApiOperation({ summary: 'Update a product (syncs internal default variant for simple products)' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateProductDto,
    @Req() req: RequestWithIp,
  ) {
    return this.productsService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id')
  @RequirePermissions('products.product.delete')
  @ApiOperation({ summary: 'Soft-delete a product and its variants' })
  async delete(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.productsService.delete(tenant.companyId, tenant.userId, id, getIp(req));
  }

  @Get(':id/variants')
  @RequirePermissions('products.product.view')
  @ApiOperation({ summary: 'List non-deleted variants for a product' })
  async listVariants(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) productId: string,
  ) {
    return this.productsService.listVariants(tenant.companyId, productId);
  }

  @Post(':id/variants')
  @RequirePermissions('products.product.update')
  @ApiOperation({ summary: 'Add a variant to a multi-variant product' })
  async createVariant(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) productId: string,
    @Body() body: CreateVariantDto,
    @Req() req: RequestWithIp,
  ) {
    return this.productsService.createVariant(
      tenant.companyId,
      tenant.userId,
      productId,
      body,
      getIp(req),
    );
  }

  @Patch(':id/default-variant')
  @RequirePermissions('products.product.update')
  @ApiOperation({ summary: 'Atomically switch the active default variant' })
  async setDefaultVariant(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) productId: string,
    @Body() body: SetDefaultVariantDto,
    @Req() req: RequestWithIp,
  ) {
    return this.productsService.setDefaultVariant(
      tenant.companyId,
      tenant.userId,
      productId,
      body.variantId,
      getIp(req),
    );
  }

  @Patch(':id/variants/:variantId')
  @RequirePermissions('products.product.update')
  @ApiOperation({ summary: 'Update a variant (requires replacement if deactivating default)' })
  async updateVariant(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) productId: string,
    @Param('variantId', ParseUuidPipe) variantId: string,
    @Body() body: UpdateVariantDto,
    @Req() req: RequestWithIp,
  ) {
    return this.productsService.updateVariant(
      tenant.companyId,
      tenant.userId,
      productId,
      variantId,
      body,
      getIp(req),
    );
  }

  @Delete(':id/variants/:variantId')
  @RequirePermissions('products.product.update')
  @ApiOperation({ summary: 'Soft-delete a variant (requires replacement if deleting default)' })
  async deleteVariant(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) productId: string,
    @Param('variantId', ParseUuidPipe) variantId: string,
    @Body() body: DeleteVariantDto,
    @Req() req: RequestWithIp,
  ) {
    return this.productsService.deleteVariant(
      tenant.companyId,
      tenant.userId,
      productId,
      variantId,
      body ?? {},
      getIp(req),
    );
  }
}
