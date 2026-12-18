import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentTenant,
  type TenantContext,
} from '../../../common/decorators/current-tenant.decorator';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { ParseUuidPipe } from '../../../common/pipes/parse-uuid.pipe';
import { CategoryQueryDto, CreateCategoryDto, UpdateCategoryDto } from './categories.dto';
import { CategoriesService } from './categories.service';

interface RequestWithIp {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
}

function getIp(req: RequestWithIp): string | null {
  const forwarded = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return raw?.split(',')[0]?.trim() || req.ip || null;
}

@ApiTags('BusinessFlow — Categories')
@ApiBearerAuth()
@Controller('businessflow/categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  @RequirePermissions('products.category.view')
  @ApiOperation({ summary: 'List product categories' })
  async list(@CurrentTenant() tenant: TenantContext, @Query() query: CategoryQueryDto) {
    return this.categoriesService.list(tenant.companyId, query);
  }

  @Post()
  @RequirePermissions('products.category.create')
  @ApiOperation({ summary: 'Create a product category' })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Body() body: CreateCategoryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.categoriesService.create(tenant.companyId, tenant.userId, body, getIp(req));
  }

  @Get(':id')
  @RequirePermissions('products.category.view')
  @ApiOperation({ summary: 'Get category details' })
  async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
  ) {
    return this.categoriesService.getById(tenant.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('products.category.update')
  @ApiOperation({ summary: 'Update a category' })
  async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Body() body: UpdateCategoryDto,
    @Req() req: RequestWithIp,
  ) {
    return this.categoriesService.update(tenant.companyId, tenant.userId, id, body, getIp(req));
  }

  @Delete(':id')
  @RequirePermissions('products.category.delete')
  @ApiOperation({ summary: 'Delete an unreferenced category' })
  async delete(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUuidPipe) id: string,
    @Req() req: RequestWithIp,
  ) {
    return this.categoriesService.delete(tenant.companyId, tenant.userId, id, getIp(req));
  }
}
