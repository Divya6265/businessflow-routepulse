import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { Public } from '../../common/decorators/public.decorator';
import { DatabaseService } from '../../infrastructure/database/database.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Check API and PostgreSQL database connectivity' })
  async check(): Promise<{ status: 'ok'; database: 'connected' }> {
    await this.databaseService.runSystemTransaction((tx) => tx.execute(sql`SELECT 1`));
    return {
      status: 'ok',
      database: 'connected',
    };
  }
}
