export interface ParsedNormalizedUrl {
  normalized: string;
  url: URL;
  explicitScheme: boolean;
}

const INVISIBLE_CHARS_RE = /[\u200B-\u200D\u2060\uFEFF\u00AD\u0000-\u001F\u007F]/g;

/**
 * Cleans user-entered URLs (wrapping quotes, smart punctuation, scheme typos,
 * trailing hostname dots, missing https://, invisible characters, and #fragments)
 * into a canonical HTTP(S) URL string.
 */
export function parseNormalizedUrl(
  raw: string,
  opts: {
    stripHash?: boolean;
    defaultProtocol?: 'https:' | 'http:';
    allowLocalhost?: boolean;
  } = {},
): ParsedNormalizedUrl | null {
  if (typeof raw !== 'string') return null;
  const stripHash = opts.stripHash ?? true;
  const defaultProtocol = opts.defaultProtocol ?? 'https:';
  const allowLocalhost = opts.allowLocalhost ?? true;

  let cleaned = raw.replace(INVISIBLE_CHARS_RE, '').trim();
  if (!cleaned) return null;

  // Iteratively strip wrapping quotes, angle brackets, parentheses, and trailing sentence punctuation
  for (let i = 0; i < 4; i++) {
    const next = cleaned
      .replace(/^[\s"'`“”‘’<(\[]+/, '')
      .replace(/[\s"'`“”‘’>)\],;]+$/, '');
    if (next === cleaned) break;
    cleaned = next;
  }
  if (!cleaned) return null;

  // Fix accidental whitespace immediately after scheme (e.g. "https:// example.com")
  cleaned = cleaned.replace(/^(https?):[\\/]+\s+/i, '$1://');

  // Fix backslash / single-slash scheme typos: "https:\\example.com", "http:/example.com"
  cleaned = cleaned.replace(/^(https?):\\+/i, '$1://');
  cleaned = cleaned.replace(/^(https?):\/([^/])/i, '$1://$2');

  // Collapse duplicated accidental schemes: "https://https://example.com"
  cleaned = cleaned.replace(/^https?:\/\/(https?:\/\/)/i, '$1');

  // Protocol-relative URLs: "//example.com/path" -> "https://example.com/path"
  if (cleaned.startsWith('//')) {
    cleaned = `${defaultProtocol}${cleaned}`;
  }

  // Lowercase valid HTTP(S) scheme
  cleaned = cleaned.replace(/^https:\/\//i, 'https://').replace(/^http:\/\//i, 'http://');

  // Reject explicit non-HTTP(S) schemes such as ftp:, mailto:, javascript:, file:, data:
  // without mistaking "host:8080" for a scheme.
  const explicitSchemeMatch = /^([a-z][a-z0-9+.-]*):(\/\/|[^0-9])/i.exec(cleaned);
  if (explicitSchemeMatch) {
    const scheme = explicitSchemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return null;
    }
  }

  const explicitScheme = /^https?:\/\//i.test(cleaned);
  const candidate = explicitScheme ? cleaned : `${defaultProtocol}//${cleaned}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  // Strip trailing dots on hostname (e.g. "example.com." -> "example.com")
  if (parsed.hostname.endsWith('.')) {
    const strippedHost = parsed.hostname.replace(/\.+$/, '');
    if (!strippedHost) return null;
    parsed.hostname = strippedHost;
  }

  const bareHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!bareHost || bareHost.startsWith('.') || bareHost.includes('..')) {
    return null;
  }

  // Validate hostname looks like a domain (has a dot), an IPv4/IPv6 literal, or localhost
  const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(bareHost);
  const isIpv6 = bareHost.includes(':');
  const isLocal = bareHost === 'localhost' || bareHost.endsWith('.localhost');
  if (!isIpv4 && !isIpv6 && !bareHost.includes('.')) {
    if (!allowLocalhost || !isLocal) {
      return null;
    }
  }

  if (stripHash) {
    parsed.hash = '';
  }

  // Ensure path + search never contain raw whitespace/control characters that trigger HTTP 400/505 upstream
  parsed.pathname = parsed.pathname.replace(/[\s\\<>"{}|^`]/g, (ch) => encodeURIComponent(ch));

  return {
    normalized: parsed.toString(),
    url: parsed,
    explicitScheme,
  };
}

export function normalizeUrlInput(
  raw: string,
  opts: {
    stripHash?: boolean;
    defaultProtocol?: 'https:' | 'http:';
    allowLocalhost?: boolean;
  } = {},
): string | null {
  return parseNormalizedUrl(raw, opts)?.normalized ?? null;
}

/**
 * Produces a stable URL key for comparing/grouping audit history & trends
 * across scheme/www/trailing-slash/hash differences.
 */
export function normalizeAuditHistoryKey(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const parsed = parseNormalizedUrl(rawUrl, { stripHash: true, allowLocalhost: true });
  if (!parsed) return null;
  const host = parsed.url.hostname.toLowerCase().replace(/^www\./, '');
  const port = parsed.url.port ? `:${parsed.url.port}` : '';
  const pathname = parsed.url.pathname.replace(/\/+$/, '') || '/';
  return `${parsed.url.protocol}//${host}${port}${pathname}${parsed.url.search}`;
}
