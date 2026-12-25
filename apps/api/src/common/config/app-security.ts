import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { AppEnv, parseCorsOrigins } from './env.config';

interface SecurityHeaderResponse {
  setHeader(name: string, value: string): void;
}

interface HttpAdapterInstanceLike {
  disable?: (setting: string) => void;
}

export function configureAppSecurity(app: INestApplication, env: AppEnv): void {
  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter.getInstance?.() as HttpAdapterInstanceLike | undefined;
  if (typeof instance?.disable === 'function') {
    instance.disable('x-powered-by');
  }

  app.use((_req: unknown, res: SecurityHeaderResponse, next: () => void): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(cookieParser(env.COOKIE_SECRET));
  app.enableCors({
    origin: parseCorsOrigins(env.CORS_ORIGIN),
    credentials: true,
  });
}
