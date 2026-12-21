import { redactSecretsOnly } from './redact.ts';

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

export function badRequest(
  message: string,
  code = 'INVALID_INPUT',
  details?: Record<string, unknown>,
): AppHttpError {
  return new AppHttpError(400, message, code, details);
}

export function unauthorized(
  message = 'Authentication required. Please sign in to continue.',
  code = 'UNAUTHORIZED',
): AppHttpError {
  return new AppHttpError(401, message, code);
}

export function forbidden(
  message = 'You do not have permission to perform this action.',
  code = 'FORBIDDEN',
): AppHttpError {
  return new AppHttpError(403, message, code);
}

export function notFound(
  message = 'The requested resource was not found.',
  code = 'NOT_FOUND',
): AppHttpError {
  return new AppHttpError(404, message, code);
}

export function conflict(
  message: string,
  code = 'CONFLICT',
): AppHttpError {
  return new AppHttpError(409, message, code);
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

/**
 * Scrubs secret tokens, API keys, and file-system stack frames before any
 * message leaves the server.
 */
export function scrubSensitiveErrorText(input: string): string {
  if (!input) return 'Unexpected server error.';
  let cleaned = redactSecretsOnly(input);
  // Strip local/server filesystem paths and stack trace lines
  cleaned = cleaned.replace(/\s+at\s+[^\n]+/g, '');
  cleaned = cleaned.replace(/(?:\/[a-zA-Z0-9._-]+){2,}\.(?:ts|js|mjs|cjs|tsx|jsx)(?::\d+){0,2}/g, '[internal]');
  cleaned = cleaned.replace(/\r?\n/g, ' ').trim();
  return cleaned.slice(0, 320) || 'Unexpected server error.';
}

export function toHttpErrorResponse(err: unknown): {
  statusCode: number;
  body: Record<string, unknown>;
} {
  if (err instanceof AppHttpError) {
    return {
      statusCode: err.statusCode,
      body: {
        error: scrubSensitiveErrorText(err.message),
        code: err.code,
        ...(err.details ?? {}),
      },
    };
  }

  if (err && typeof err === 'object') {
    const bodyErr = err as { statusCode?: unknown; status?: unknown; type?: unknown };
    const status =
      typeof bodyErr.statusCode === 'number'
        ? bodyErr.statusCode
        : typeof bodyErr.status === 'number'
          ? bodyErr.status
          : undefined;
    if (bodyErr.type === 'entity.parse.failed' || (err instanceof SyntaxError && status === 400)) {
      return {
        statusCode: 400,
        body: {
          error: 'Invalid JSON request body. Check the payload syntax and try again.',
          code: 'INVALID_JSON',
        },
      };
    }
    if (bodyErr.type === 'entity.too.large' || status === 413) {
      return {
        statusCode: 413,
        body: {
          error: 'Request payload is too large. Reduce the pasted HTML size or scan a URL instead.',
          code: 'PAYLOAD_TOO_LARGE',
        },
      };
    }
  }

  // Never expose raw internal stack traces, provider keys, or low-level DB errors
  const raw = err instanceof Error ? err.message : '';
  if (raw) {
    console.error('[api] Unhandled server error:', scrubSensitiveErrorText(raw));
  }

  return {
    statusCode: 500,
    body: {
      error: 'An unexpected server error occurred. Please try again shortly.',
      code: 'INTERNAL_ERROR',
    },
  };
}
