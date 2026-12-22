export interface MinimalResponse {
  setHeader(name: string, value: string | number | readonly string[]): void;
  removeHeader?(name: string): void;
}

export interface SecurityHeaderOptions {
  /**
   * True for JSON/API endpoints. Adds strict CSP (`default-src 'none'; frame-ancestors 'none'`)
   * so API payloads cannot execute scripts or be framed.
   * Keep false on HTML responses so embedded preview frames continue to work.
   */
  isApi?: boolean;
  /** True when served over HTTPS (or behind an HTTPS proxy). */
  isHttps?: boolean;
  /** Cache-Control header value for API responses (defaults to no-store). */
  cacheControl?: string;
}

export function isHttpsRequest(req: {
  headers?: Record<string, string | string[] | undefined>;
  socket?: object;
}): boolean {
  if (req.socket && 'encrypted' in req.socket && (req.socket as { encrypted?: boolean }).encrypted) {
    return true;
  }
  const proto = req.headers?.['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function applySecurityHeaders(
  res: MinimalResponse,
  options: SecurityHeaderOptions = {}
): void {
  const { isApi = false, isHttps = false, cacheControl } = options;

  res.removeHeader?.('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
  );
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  if (isHttps) {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains'
    );
  }

  if (isApi) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', cacheControl ?? 'no-store');
    res.setHeader('Pragma', 'no-cache');
  }
}

export function getAllowedCorsOrigins(): Set<string> {
  const set = new Set<string>();
  const envRaw = [
    process.env.EXTENSION_ALLOWED_ORIGINS,
    process.env.PAGELENS_ALLOWED_ORIGINS,
    process.env.APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
  ]
    .filter(Boolean)
    .join(',');

  for (const raw of envRaw.split(',')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      set.add(parsed.origin);
    } catch {
      if (trimmed.startsWith('chrome-extension://') && /^[a-z]{32}$/.test(trimmed.slice('chrome-extension://'.length).replace(/\/$/, ''))) {
        set.add(trimmed.replace(/\/$/, ''));
      }
    }
  }
  return set;
}

export function applyCorsHeaders(
  req: { headers?: Record<string, string | string[] | undefined> },
  res: MinimalResponse,
  options: { allowMethods?: string; allowCredentials?: boolean } = {}
): void {
  const originHeader = req.headers?.origin;
  const origin = typeof originHeader === 'string' ? originHeader.trim() : '';
  const allowMethods = options.allowMethods ?? 'GET, POST, DELETE, OPTIONS';

  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', allowMethods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (!origin) return;

  const allowedOrigins = getAllowedCorsOrigins();
  if (allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (options.allowCredentials) {
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    return;
  }

  // Allow installed Chrome Extension popups/side panels (without cookies/credentials)
  // so Chrome Web Store builds connect seamlessly even if the extension ID is not pinned in env.
  if (/^chrome-extension:\/\/[a-z]{32}$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    return;
  }

  // Only allow localhost origins during local development.
  if (process.env.NODE_ENV !== 'production') {
    try {
      const parsed = new URL(origin);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        res.setHeader('Access-Control-Allow-Origin', parsed.origin);
      }
    } catch {
      // ignore malformed origin
    }
  }
}
