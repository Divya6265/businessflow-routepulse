import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { configureAppSecurity } from '../../common/config/app-security';
import { getEnv } from '../../common/config/env.config';
import { getTestRuntimeUrl } from './test-db';

export async function createTestApp(): Promise<INestApplication> {
  process.env.DATABASE_URL = getTestRuntimeUrl();
  process.env.JOBS_POLLING_ENABLED = 'false';
  const env = getEnv(true);

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  configureAppSecurity(app, env);
  await app.init();

  return app;
}
