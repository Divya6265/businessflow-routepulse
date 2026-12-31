import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

let envLoaded = false;

export function loadWorkspaceEnv(): void {
  if (envLoaded) {
    return;
  }
  for (const candidate of [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
  ]) {
    if (existsSync(candidate) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(candidate);
      break;
    }
  }
  envLoaded = true;
}

export function parseCorsOrigins(corsOrigin: string): string[] {
  return corsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    APP_URL: z.string().url(),
    API_URL: z.string().url().optional(),
    CORS_ORIGIN: z.string().min(1),
    SWAGGER_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
    DATABASE_URL: z.string().min(1),
    JWT_ACCESS_SECRET: z.string().min(32),
    COOKIE_SECRET: z.string().min(32),
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535),
    SMTP_FROM: z.string().min(1),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    JOBS_POLLING_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v !== 'false'),
    S3_ENDPOINT: z.string().url().default('http://localhost:9000'),
    S3_BUCKET: z.string().min(1).default('businessflow-dev'),
    S3_ACCESS_KEY: z.string().min(1).default('minioadmin'),
    S3_SECRET_KEY: z.string().min(1).default('minioadmin'),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_FORCE_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v !== 'false'),
    RAZORPAY_KEY_ID: z.string().min(1).optional(),
    RAZORPAY_KEY_SECRET: z.string().min(1).optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().min(1).optional(),
    RAZORPAY_CURRENCY: z.string().length(3).default('INR'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      const origins = parseCorsOrigins(env.CORS_ORIGIN);
      if (origins.includes('*')) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: 'Wildcard "*" is not allowed when NODE_ENV=production with credentials enabled',
        });
      }
    }
  });

export type AppEnv = z.infer<typeof EnvSchema>;

export function isSwaggerEnabled(env: AppEnv): boolean {
  return env.SWAGGER_ENABLED ?? env.NODE_ENV !== 'production';
}

export function parseEnv(raw: NodeJS.ProcessEnv): AppEnv {
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}

let cachedEnv: AppEnv | null = null;

export function getEnv(forceReload = false): AppEnv {
  loadWorkspaceEnv();
  if (!cachedEnv || forceReload) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}
