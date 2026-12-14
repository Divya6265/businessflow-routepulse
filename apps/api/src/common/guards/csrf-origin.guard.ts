import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { getEnv } from '../config/env.config';
import { AppError } from '../filters/all-exceptions.filter';

interface RequestWithOrigin {
  headers?: Record<string, string | string[] | undefined>;
}

function normalizeOrigin(raw: string): string | null {
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

@Injectable()
export class CsrfOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithOrigin>();
    const originHeader = request.headers?.origin;
    const refererHeader = request.headers?.referer;

    const rawOrigin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
    const rawReferer = Array.isArray(refererHeader) ? refererHeader[0] : refererHeader;

    if (!rawOrigin && !rawReferer) {
      return true;
    }

    const env = getEnv();
    const allowedOrigins = new Set<string>();
    for (const item of env.CORS_ORIGIN.split(',')) {
      const normalized = normalizeOrigin(item.trim());
      if (normalized) {
        allowedOrigins.add(normalized);
      }
    }
    const appOrigin = normalizeOrigin(env.APP_URL);
    if (appOrigin) {
      allowedOrigins.add(appOrigin);
    }

    const candidateOrigin = rawOrigin
      ? normalizeOrigin(rawOrigin)
      : rawReferer
        ? normalizeOrigin(rawReferer)
        : null;

    if (!candidateOrigin || !allowedOrigins.has(candidateOrigin)) {
      throw new AppError('TENANT_ACCESS_DENIED', 403, 'Request origin is not allowed.');
    }

    return true;
  }
}
