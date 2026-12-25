import {
  ArgumentsHost,
  INestApplication,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { configureAppSecurity } from '../../common/config/app-security';
import { isSwaggerEnabled, parseEnv } from '../../common/config/env.config';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { createTestApp } from '../helpers/create-test-app';

function buildBaseRawEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'development',
    PORT: '4000',
    APP_URL: 'http://localhost:3000',
    CORS_ORIGIN: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/businessflow_test',
    JWT_ACCESS_SECRET: 'test-jwt-access-secret-placeholder-123456',
    COOKIE_SECRET: 'test-cookie-secret-placeholder-1234567890',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    SMTP_FROM: 'noreply@example.test',
    JOBS_POLLING_ENABLED: 'false',
    ...overrides,
  };
}

describe('Environment guards & Swagger toggle (pure)', () => {
  it('rejects wildcard CORS_ORIGIN in production', () => {
    expect(() =>
      parseEnv(buildBaseRawEnv({ NODE_ENV: 'production', CORS_ORIGIN: '*' })),
    ).toThrow(/CORS_ORIGIN/);

    expect(() =>
      parseEnv(
        buildBaseRawEnv({
          NODE_ENV: 'production',
          CORS_ORIGIN: 'https://app.example.com, *',
        }),
      ),
    ).toThrow(/CORS_ORIGIN/);
  });

  it('accepts explicit CORS_ORIGIN values in production', () => {
    const env = parseEnv(
      buildBaseRawEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://app.example.com',
      }),
    );
    expect(env.NODE_ENV).toBe('production');
    expect(env.CORS_ORIGIN).toBe('https://app.example.com');
  });

  it('evaluates isSwaggerEnabled defaults and explicit overrides', () => {
    expect(isSwaggerEnabled(parseEnv(buildBaseRawEnv({ NODE_ENV: 'development' })))).toBe(true);
    expect(isSwaggerEnabled(parseEnv(buildBaseRawEnv({ NODE_ENV: 'test' })))).toBe(true);
    expect(isSwaggerEnabled(parseEnv(buildBaseRawEnv({ NODE_ENV: 'production' })))).toBe(false);
    expect(
      isSwaggerEnabled(
        parseEnv(buildBaseRawEnv({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' })),
      ),
    ).toBe(true);
    expect(
      isSwaggerEnabled(
        parseEnv(buildBaseRawEnv({ NODE_ENV: 'development', SWAGGER_ENABLED: 'false' })),
      ),
    ).toBe(false);
  });
});

describe('configureAppSecurity headers middleware (unit)', () => {
  it('disables x-powered-by and sets HSTS only in production', () => {
    const invokeMiddleware = (nodeEnv: 'development' | 'production') => {
      const disabled: string[] = [];
      const headers = new Map<string, string>();
      const middlewares: Array<(...args: unknown[]) => void> = [];
      const corsOptions: unknown[] = [];

      const mockApp = {
        getHttpAdapter: () => ({
          getInstance: () => ({
            disable: (setting: string) => disabled.push(setting),
          }),
        }),
        use: (fn: (...args: unknown[]) => void) => {
          middlewares.push(fn);
        },
        enableCors: (options: unknown) => {
          corsOptions.push(options);
        },
      } as unknown as INestApplication;

      const env = parseEnv(
        buildBaseRawEnv({
          NODE_ENV: nodeEnv,
          CORS_ORIGIN:
            nodeEnv === 'production'
              ? 'https://app.example.com'
              : 'http://localhost:3000, http://localhost:3100',
        }),
      );

      configureAppSecurity(mockApp, env);

      const headerMiddleware = middlewares[0];
      expect(headerMiddleware).toBeDefined();
      const next = vi.fn();
      headerMiddleware?.(
        {},
        {
          setHeader: (name: string, value: string) => {
            headers.set(name.toLowerCase(), value);
          },
        },
        next,
      );

      return { disabled, headers, corsOptions, next };
    };

    const dev = invokeMiddleware('development');
    expect(dev.disabled).toEqual(['x-powered-by']);
    expect(dev.next).toHaveBeenCalledTimes(1);
    expect(dev.headers.get('x-content-type-options')).toBe('nosniff');
    expect(dev.headers.get('x-frame-options')).toBe('DENY');
    expect(dev.headers.get('referrer-policy')).toBe('no-referrer');
    expect(dev.headers.get('cross-origin-resource-policy')).toBe('same-site');
    expect(dev.headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()');
    expect(dev.headers.has('strict-transport-security')).toBe(false);
    expect(dev.corsOptions).toEqual([
      {
        origin: ['http://localhost:3000', 'http://localhost:3100'],
        credentials: true,
      },
    ]);

    const prod = invokeMiddleware('production');
    expect(prod.headers.get('strict-transport-security')).toBe(
      'max-age=31536000; includeSubDomains',
    );
    expect(prod.corsOptions).toEqual([
      {
        origin: ['https://app.example.com'],
        credentials: true,
      },
    ]);
  });
});

describe('AllExceptionsFilter error redaction (unit)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createMockHost() {
    let statusCode: number | undefined;
    let payload: unknown;

    const response = {
      status: vi.fn((code: number) => {
        statusCode = code;
        return {
          json: vi.fn((body: unknown) => {
            payload = body;
          }),
        };
      }),
    };

    const host = {
      switchToHttp: () => ({
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    return {
      host,
      getStatusCode: () => statusCode,
      getPayload: () => payload,
    };
  }

  it('redacts unhandled errors including database URLs and stack traces', () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const filter = new AllExceptionsFilter();
    const { host, getStatusCode, getPayload } = createMockHost();

    filter.catch(new Error('postgres://secret:pw@host SQL syntax error'), host);

    expect(getStatusCode()).toBe(500);
    const body = getPayload();
    expect(body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected internal error occurred.',
        details: [],
      },
    });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('secret');
    expect(serialized).not.toContain('postgres://');
    expect(serialized).not.toContain('SQL syntax error');
    expect(serialized).not.toContain('stack');
  });

  it('redacts InternalServerErrorException details', () => {
    const filter = new AllExceptionsFilter();
    const { host, getStatusCode, getPayload } = createMockHost();

    filter.catch(new InternalServerErrorException('leaky internal detail'), host);

    expect(getStatusCode()).toBe(500);
    const body = getPayload();
    expect(body).toEqual({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected internal error occurred.',
        details: [],
      },
    });
    expect(JSON.stringify(body)).not.toContain('leaky internal detail');
  });
});

describe('API hardening headers & auth rate limiting (Supertest)', () => {
  let app: INestApplication | undefined;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns security headers and omits x-powered-by on GET /api/v1/health', async () => {
    const res = await request(app!.getHttpServer()).get('/api/v1/health').expect(200);

    expect(res.body).toEqual({
      success: true,
      data: {
        status: 'ok',
        database: 'connected',
      },
    });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-site');
    expect(res.headers['permissions-policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('throttles rapid POST /api/v1/auth/login attempts with HTTP 429 RATE_LIMITED', async () => {
    let lastStatus = 0;
    let lastBody: unknown;

    for (let i = 0; i < 13; i += 1) {
      const res = await request(app!.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'invalid', password: '' });
      lastStatus = res.status;
      lastBody = res.body;
    }

    expect(lastStatus).toBe(429);
    expect(lastBody).toMatchObject({
      success: false,
      error: {
        code: 'RATE_LIMITED',
      },
    });
  });
});
