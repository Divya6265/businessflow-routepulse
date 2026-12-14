import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { AppModule } from '../../app.module';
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
  app.use(cookieParser(env.COOKIE_SECRET));
  await app.init();

  return app;
}
