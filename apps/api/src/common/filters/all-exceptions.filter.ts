import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { ZodValidationException } from 'nestjs-zod';
import type { ApiErrorResponse, ErrorCode, ErrorDetail } from '@workspace/shared';

interface HttpResponseLike {
  status(code: number): { json(body: unknown): void };
}

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly statusCode: number,
    message: string,
    public readonly details: ErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

interface ZodLikeIssue {
  path?: Array<string | number | symbol>;
  message?: string;
  code?: string;
}

interface ZodLikeError {
  issues?: ZodLikeIssue[];
}

function mapHttpStatusToErrorCode(status: number): ErrorCode {
  switch (status) {
    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHENTICATED';
    case HttpStatus.FORBIDDEN:
      return 'PERMISSION_DENIED';
    case HttpStatus.NOT_FOUND:
      return 'RESOURCE_NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    case HttpStatus.UNPROCESSABLE_ENTITY:
    case HttpStatus.BAD_REQUEST:
      return 'VALIDATION_ERROR';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'RATE_LIMITED';
    default:
      return 'INTERNAL_ERROR';
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<HttpResponseLike>();

    if (exception instanceof AppError) {
      const body: ApiErrorResponse = {
        success: false,
        error: {
          code: exception.code,
          message: exception.message,
          details: exception.details,
        },
      };
      response.status(exception.statusCode).json(body);
      return;
    }

    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError() as ZodLikeError | undefined;
      const details: ErrorDetail[] = (zodError?.issues ?? []).map((issue) => ({
        field: issue.path?.map((segment) => String(segment)).join('.') || undefined,
        message: issue.message ?? 'Invalid value',
        code: issue.code,
      }));
      const body: ApiErrorResponse = {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'The supplied information is invalid.',
          details,
        },
      };
      response.status(HttpStatus.UNPROCESSABLE_ENTITY).json(body);
      return;
    }

    if (exception instanceof ThrottlerException) {
      const body: ApiErrorResponse = {
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please try again later.',
          details: [],
        },
      };
      response.status(HttpStatus.TOO_MANY_REQUESTS).json(body);
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const rawResponse = exception.getResponse();
      const message =
        typeof rawResponse === 'string'
          ? rawResponse
          : typeof rawResponse === 'object' &&
              rawResponse !== null &&
              'message' in rawResponse &&
              typeof (rawResponse as { message: unknown }).message === 'string'
            ? (rawResponse as { message: string }).message
            : exception.message;

      const body: ApiErrorResponse = {
        success: false,
        error: {
          code: mapHttpStatusToErrorCode(status),
          message: status >= 500 ? 'An unexpected internal error occurred.' : message,
          details: [],
        },
      };
      response.status(status).json(body);
      return;
    }

    this.logger.error(
      'Unhandled exception',
      exception instanceof Error ? exception.stack : String(exception),
    );

    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected internal error occurred.',
        details: [],
      },
    };
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }
}
