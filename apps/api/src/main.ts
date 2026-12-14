import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module';
import { getEnv } from './common/config/env.config';

export async function bootstrap(): Promise<void> {
  const env = getEnv();
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api/v1');
  app.use(cookieParser(env.COOKIE_SECRET));
  app.enableCors({
    origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
    credentials: true,
  });

  const swaggerConfig = new DocumentBuilder()
    .setTitle('BusinessFlow + RoutePulse API')
    .setDescription('Multi-tenant BusinessFlow and RoutePulse modular monolith REST API')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  const rawDocument = SwaggerModule.createDocument(app, swaggerConfig);
  const openApiDocument = cleanupOpenApiDoc(rawDocument);
  SwaggerModule.setup('api/docs', app, openApiDocument);

  await app.listen(env.PORT);
}

if (require.main === module) {
  void bootstrap();
}
