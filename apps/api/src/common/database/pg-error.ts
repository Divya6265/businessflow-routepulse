export interface PgErrorLike {
  code?: string;
  constraint?: string;
  message?: string;
}

/** Unwraps DrizzleQueryError.cause to inspect PostgreSQL SQLSTATE codes cleanly. */
export function extractPgError(error: unknown): PgErrorLike {
  if (typeof error !== 'object' || error === null) {
    return {};
  }
  const err = error as { cause?: unknown; code?: unknown; constraint?: unknown; message?: unknown };
  const cause = (typeof err.cause === 'object' && err.cause !== null ? err.cause : err) as Record<
    string,
    unknown
  >;
  return {
    code: typeof cause.code === 'string' ? cause.code : undefined,
    constraint: typeof cause.constraint === 'string' ? cause.constraint : undefined,
    message: typeof cause.message === 'string' ? cause.message : undefined,
  };
}
