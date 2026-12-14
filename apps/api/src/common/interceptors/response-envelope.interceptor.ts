import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import type { PaginationMeta } from '@workspace/shared';

export interface PaginatedPayload<T> {
  data: T[];
  meta: PaginationMeta;
}

function isPaginatedPayload(value: unknown): value is PaginatedPayload<unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    Array.isArray(candidate.data) &&
    typeof candidate.meta === 'object' &&
    candidate.meta !== null &&
    'total' in candidate.meta &&
    'page' in candidate.meta
  );
}

function isAlreadyEnveloped(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate.success === 'boolean' && ('data' in candidate || 'error' in candidate);
}

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((value) => {
        if (value === undefined) {
          return value;
        }
        if (isAlreadyEnveloped(value)) {
          return value;
        }
        if (isPaginatedPayload(value)) {
          return {
            success: true,
            data: value.data,
            meta: value.meta,
          };
        }
        return {
          success: true,
          data: value,
        };
      }),
    );
  }
}
