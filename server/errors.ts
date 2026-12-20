export class AppHttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    message: string,
    code = 'APP_ERROR',
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppHttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message: string, code = 'INVALID_INPUT'): AppHttpError {
  return new AppHttpError(400, message, code);
}

export function unprocessableEntity(
  message: string,
  code = 'UNSCORABLE_PAGE',
  details?: Record<string, unknown>,
): AppHttpError {
  return new AppHttpError(422, message, code, details);
}

export function tooManyRequests(
  message: string,
  retryAfterSeconds?: number,
): AppHttpError {
  return new AppHttpError(429, message, 'RATE_LIMITED', {
    retryAfterSeconds,
  });
}

export function badGateway(message: string, code = 'UPSTREAM_FAILURE'): AppHttpError {
  return new AppHttpError(502, message, code);
}

export function toHttpErrorResponse(err: unknown): {
  statusCode: number;
  body: Record<string, unknown>;
} {
  if (err instanceof AppHttpError) {
    return {
      statusCode: err.statusCode,
      body: {
        error: err.message,
        code: err.code,
        ...(err.details ?? {}),
      },
    };
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  return {
    statusCode: 500,
    body: {
      error: message,
      code: 'INTERNAL_ERROR',
    },
  };
}
