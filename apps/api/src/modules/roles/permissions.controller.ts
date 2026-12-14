import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipTenant } from '../../common/decorators/skip-tenant.decorator';
import { RolesService } from './roles.service';

@ApiTags('Permissions')
@ApiBearerAuth()
@SkipTenant()
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @ApiOperation({ summary: 'List all available platform permissions' })
  async list() {
    return this.rolesService.listAllPermissions();
  }
}
