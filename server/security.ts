import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { parseNormalizedUrl } from '../src/lib/urlUtils.ts';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true; // link-local fe80::/10
  }
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
  if (normalized.startsWith('ff')) return true; // multicast
  if (normalized.startsWith('::ffff:')) {
    const tail = normalized.slice('::ffff:'.length);
    if (net.isIPv4(tail)) return isPrivateIpv4(tail);
    // Handle hex-encoded IPv4-mapped IPv6 such as ::ffff:7f00:1
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (hexMatch) {
      const high = parseInt(hexMatch[1], 16);
      const low = parseInt(hexMatch[2], 16);
      const dotted = `${(high >> 8) & 255}.${high & 255}.${(low >> 8) & 255}.${low & 255}`;
      return isPrivateIpv4(dotted);
    }
  }
  return false;
}

export function isBlockedIp(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return true;
}

export interface ValidatedExternalAddress {
  address: string;
  family: 4 | 6;
}

export interface ValidatedExternalTarget {
  url: URL;
  pinnedAddress: string;
  family: 4 | 6;
  addresses: ValidatedExternalAddress[];
  explicitScheme: boolean;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<ValidatedExternalTarget> {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    throw new Error('Please enter a valid web address (for example, https://example.com).');
  }

  // Provide clear scheme message before general normalization rejects non-HTTP(S) schemes
  const schemeMatch = /^([a-z][a-z0-9+.-]*):(\/\/|[^0-9])/i.exec(
    trimmed.replace(/^[\s"'`“”‘’<(\[]+/, ''),
  );
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      throw new Error('Only HTTP and HTTPS websites can be scanned.');
    }
  }

  const parsedResult = parseNormalizedUrl(trimmed, {
    stripHash: true,
    allowLocalhost: true,
  });
  if (!parsedResult) {
    throw new Error('Please enter a valid web address (for example, https://example.com).');
  }

  const { url: parsed, explicitScheme } = parsedResult;

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS websites can be scanned.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Addresses containing embedded credentials are not allowed.');
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      throw new Error('The URL contains an invalid port number.');
    }
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.arpa')
  ) {
    throw new Error('Local or private network addresses cannot be scanned from the server.');
  }

  const ipFamily = net.isIP(hostname);
  if (ipFamily === 4 || ipFamily === 6) {
    if (isBlockedIp(hostname)) {
      throw new Error('Private or reserved IP addresses cannot be scanned.');
    }
    return {
      url: parsed,
      pinnedAddress: hostname,
      family: ipFamily,
      addresses: [{ address: hostname, family: ipFamily }],
      explicitScheme,
    };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve domain "${hostname}". Check the URL or try pasting the page HTML.`);
  }

  if (!records.length) {
    throw new Error(`No network records found for "${hostname}".`);
  }

  // Reject if ANY DNS record points to a private/reserved IP (blocks dual-record rebinding tricks)
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error('This domain resolves to a private network address and cannot be scanned.');
    }
  }

  const seen = new Set<string>();
  const normalizedRecords: ValidatedExternalAddress[] = [];
  for (const record of records) {
    const fam: 4 | 6 = record.family === 6 ? 6 : 4;
    if (!seen.has(record.address)) {
      seen.add(record.address);
      normalizedRecords.push({ address: record.address, family: fam });
    }
  }
  // Prefer IPv4 first so containers without outbound IPv6 routing don't fail unnecessarily
  normalizedRecords.sort((a, b) => a.family - b.family);

  const preferred = normalizedRecords[0];
  return {
    url: parsed,
    pinnedAddress: preferred.address,
    family: preferred.family,
    addresses: normalizedRecords,
    explicitScheme,
  };
}

function extractNodeHeaders(rawHeaders: http.IncomingHttpHeaders): {
  responseHeaders: Record<string, string>;
  setCookies: string[];
  location?: string;
  contentType: string;
  contentEncoding: string;
} {
  const responseHeaders: Record<string, string> = {};
  let setCookies: string[] = [];

  for (const [key, value] of Object.entries(rawHeaders)) {
    const lk = key.toLowerCase();
    if (lk === 'set-cookie') {
      if (Array.isArray(value)) {
        setCookies = value.slice(0, 20);
      } else if (typeof value === 'string') {
        setCookies = [value];
      }
      continue;
    }
    if (typeof value === 'string') {
      responseHeaders[lk] = value.slice(0, 1000);
    } else if (Array.isArray(value)) {
      responseHeaders[lk] = value.join(', ').slice(0, 1000);
    }
  }

  const rawLocation = (rawHeaders as Record<string, string | string[] | undefined>)['location'];
  const location =
    typeof rawLocation === 'string'
      ? rawLocation.trim()
      : Array.isArray(rawLocation) && typeof rawLocation[0] === 'string'
        ? rawLocation[0].trim()
        : undefined;
  const contentType = (typeof rawHeaders['content-type'] === 'string' ? rawHeaders['content-type'] : '').toLowerCase();
  const contentEncoding = (
    typeof rawHeaders['content-encoding'] === 'string' ? rawHeaders['content-encoding'] : ''
  ).toLowerCase();
  return { responseHeaders, setCookies, location, contentType, contentEncoding };
}

function sanitizeRequestPath(url: URL): string {
  const raw = `${url.pathname || '/'}${url.search || ''}`;
  // Remove CR/LF/null/control chars and raw spaces so strict origins never reject with 400 or 505
  const cleaned = raw.replace(/[\r\n\0-\x1F\x7F]+/g, '').replace(/ /g, '%20');
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function decodeResponseBody(body: Buffer, contentEncoding: string, contentType: string, maxBytes: number): string {
  const maxOutputLength = Math.max(maxBytes * 4, 8_000_000);
  let decodedBuffer: Buffer = body;

  const encodings = contentEncoding
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e && e !== 'identity');

  if (encodings.length > 0) {
    // Apply reverse order of encodings applied by origin
    for (const enc of [...encodings].reverse()) {
      try {
        if (enc === 'gzip' || enc === 'x-gzip') {
          decodedBuffer = zlib.gunzipSync(decodedBuffer, { maxOutputLength });
        } else if (enc === 'br') {
          decodedBuffer = zlib.brotliDecompressSync(decodedBuffer, { maxOutputLength });
        } else if (enc === 'deflate') {
          try {
            decodedBuffer = zlib.inflateSync(decodedBuffer, { maxOutputLength });
          } catch {
            decodedBuffer = zlib.inflateRawSync(decodedBuffer, { maxOutputLength });
          }
        }
      } catch {
        // If server sent an inaccurate Content-Encoding header on plain text, keep best-effort buffer
        break;
      }
    }
  } else if (decodedBuffer.length >= 2 && decodedBuffer[0] === 0x1f && decodedBuffer[1] === 0x8b) {
    // Sniff gzip magic bytes when intermediary stripped Content-Encoding
    try {
      decodedBuffer = zlib.gunzipSync(decodedBuffer, { maxOutputLength });
    } catch {
      // Leave raw buffer if not valid gzip
    }
  }

  const charsetMatch = /charset\s*=\s*["']?([a-zA-Z0-9._-]+)["']?/i.exec(contentType);
  const charset = charsetMatch?.[1]?.toLowerCase() || 'utf-8';
  try {
    return new TextDecoder(charset, { fatal: false }).decode(decodedBuffer);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(decodedBuffer);
  }
}

/**
 * Performs a single HTTP/HTTPS GET pinned to one already-validated IP address
 * so DNS rebinding (TOCTOU) cannot redirect the TCP connection to an internal host.
 */
function requestSinglePinnedAddress(
  target: ValidatedExternalTarget,
  addressRecord: ValidatedExternalAddress,
  opts: {
    accept: string;
    maxBytes: number;
    timeoutMs: number;
    cookieHeader?: string;
    minimalHeaders?: boolean;
  },
): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}> {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === 'https:';
    const transport = isHttps ? https : http;
    const hostname = target.url.hostname.replace(/^\[|\]$/g, '');
    const port = target.url.port ? Number(target.url.port) : isHttps ? 443 : 80;
    const path = sanitizeRequestPath(target.url);

    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const pinnedLookup = (
      _host: string,
      options: unknown,
      callback: (
        err: NodeJS.ErrnoException | null,
        address: string | Array<{ address: string; family: number }>,
        family?: number,
      ) => void,
    ) => {
      const wantsAll =
        typeof options === 'object' &&
        options !== null &&
        (options as { all?: boolean }).all === true;
      if (wantsAll) {
        callback(null, [{ address: addressRecord.address, family: addressRecord.family }]);
      } else {
        callback(null, addressRecord.address, addressRecord.family);
      }
    };

    const headers: Record<string, string> = opts.minimalHeaders
      ? {
          Host: target.url.host,
          'User-Agent': 'Mozilla/5.0 (compatible; PageLensBot/2.2; +https://pagelens.app)',
          Accept: opts.accept,
          'Accept-Encoding': 'gzip, deflate, br',
          Connection: 'close',
        }
      : {
          Host: target.url.host,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: opts.accept,
          'Accept-Language': 'en-US,en;q=0.9',
          'Accept-Encoding': 'gzip, deflate, br',
          'Cache-Control': 'no-cache',
          'Upgrade-Insecure-Requests': '1',
          Connection: 'close',
        };

    if (opts.cookieHeader) {
      headers.Cookie = opts.cookieHeader;
    }

    const req = transport.request(
      {
        protocol: target.url.protocol,
        hostname,
        port,
        path,
        method: 'GET',
        lookup: pinnedLookup as http.RequestOptions['lookup'],
        servername: isHttps && net.isIP(hostname) === 0 ? hostname : undefined,
        headers,
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;
        if (statusCode >= 300 && statusCode < 400) {
          res.resume();
          done(() => resolve({ statusCode, headers: res.headers, body: Buffer.alloc(0) }));
          return;
        }

        const chunks: Buffer[] = [];
        let received = 0;

        res.on('data', (chunk: Buffer) => {
          if (received >= opts.maxBytes) {
            res.destroy();
            return;
          }
          const remaining = opts.maxBytes - received;
          const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
          chunks.push(slice);
          received += slice.length;
          if (received >= opts.maxBytes) {
            res.destroy();
            done(() =>
              resolve({
                statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks),
              }),
            );
          }
        });

        res.on('end', () => {
          done(() =>
            resolve({
              statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
        });

        res.on('close', () => {
          done(() =>
            resolve({
              statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
        });

        res.on('error', (err) => {
          done(() => reject(err));
        });
      },
    );

    const timer = setTimeout(() => {
      req.destroy(new Error('TIMEOUT'));
    }, opts.timeoutMs);

    req.on('error', (err) => {
      done(() => reject(err));
    });

    req.end();
  });
}

function isRetryableNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.message === 'TIMEOUT') return true;
  const code = (err as NodeJS.ErrnoException).code;
  return (
    code === 'ECONNREFUSED' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'EAI_AGAIN'
  );
}

async function requestPinned(
  target: ValidatedExternalTarget,
  opts: {
    accept: string;
    maxBytes: number;
    timeoutMs: number;
    cookieHeader?: string;
  },
): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}> {
  const candidates = target.addresses.slice(0, 3);
  let lastError: unknown;

  for (let i = 0; i < candidates.length; i++) {
    const addr = candidates[i];
    try {
      const res = await requestSinglePinnedAddress(target, addr, opts);
      // If origin/WAF rejected full Chrome headers with 400/403/505, retry once with minimal standard headers
      if ((res.statusCode === 400 || res.statusCode === 403 || res.statusCode === 505) && i === 0) {
        try {
          const fallbackRes = await requestSinglePinnedAddress(target, addr, {
            ...opts,
            minimalHeaders: true,
          });
          if (fallbackRes.statusCode >= 200 && fallbackRes.statusCode < 400) {
            return fallbackRes;
          }
          return res.statusCode === 403 ? fallbackRes : res;
        } catch {
          return res;
        }
      }
      return res;
    } catch (err) {
      lastError = err;
      if (!isRetryableNetworkError(err) || i === candidates.length - 1) {
        throw err;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Could not reach the target website.');
}

function mergeRedirectCookies(
  jar: Map<string, string>,
  setCookies: string[],
): void {
  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const val = firstPart.slice(eqIdx + 1).trim();
    if (name) {
      jar.set(name, val);
    }
  }
}

function formatCookieHeader(jar: Map<string, string>): string | undefined {
  if (jar.size === 0) return undefined;
  return Array.from(jar.entries())
    .slice(0, 12)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export function buildHttpErrorMessage(
  statusCode: number,
  responseHeaders: Record<string, string> = {},
  bodyPreview = '',
): string {
  if (statusCode === 400) {
    return 'The target site returned HTTP 400 (Bad Request). Check that the URL path and query are valid, or paste the page HTML directly.';
  }
  if (statusCode === 401 || statusCode === 403) {
    return `The site blocked automated access (HTTP ${statusCode}). Paste the page HTML instead to inspect it immediately.`;
  }
  if (statusCode === 404 || statusCode === 410) {
    const vercelErr = responseHeaders['x-vercel-error'] || '';
    if (
      vercelErr.toUpperCase() === 'DEPLOYMENT_NOT_FOUND' ||
      /DEPLOYMENT_NOT_FOUND|deployment could not be found/i.test(bodyPreview)
    ) {
      return `The target URL returned Vercel HTTP ${statusCode} (DEPLOYMENT_NOT_FOUND) — this Vercel deployment is inactive or does not exist. Check the live domain or paste the page HTML directly.`;
    }
    return `The requested page was not found on the site (HTTP ${statusCode}). Check the URL path or scan the site homepage.`;
  }
  if (statusCode === 429) {
    return 'The target website is rate-limiting requests (HTTP 429). Wait a moment or paste the page HTML directly.';
  }
  if (statusCode === 505) {
    return 'The target server returned HTTP 505 (HTTP Version Not Supported). Try pasting the page HTML instead.';
  }
  if (statusCode >= 500) {
    return `The target website returned a server error (HTTP ${statusCode}). Try again shortly or paste the page HTML directly.`;
  }
  return `The site responded with HTTP ${statusCode}. Try pasting the page HTML or uploading the file directly.`;
}

export async function safeFetchHtml(
  rawUrl: string,
  maxBytes = 2_000_000,
  timeoutMs = 12_000,
): Promise<{
  html: string;
  finalUrl: string;
  statusCode: number;
  fetchTimeMs: number;
  responseHeaders: Record<string, string>;
  setCookies: string[];
}> {
  const result = await safeFetchText(rawUrl, {
    maxBytes,
    timeoutMs,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    allowedContentTypes: ['text/html', 'application/xhtml', 'text/plain'],
    unexpectedTypeMessage: (ct) => `This link returned "${ct}" instead of a web page.`,
  });
  return {
    html: result.text,
    finalUrl: result.finalUrl,
    statusCode: result.statusCode,
    fetchTimeMs: result.fetchTimeMs,
    responseHeaders: result.responseHeaders,
    setCookies: result.setCookies,
  };
}

export async function safeFetchText(
  rawUrl: string,
  opts: {
    maxBytes?: number;
    timeoutMs?: number;
    accept?: string;
    allowedContentTypes?: string[];
    unexpectedTypeMessage?: (contentType: string) => string;
  } = {},
): Promise<{
  text: string;
  finalUrl: string;
  statusCode: number;
  fetchTimeMs: number;
  responseHeaders: Record<string, string>;
  setCookies: string[];
}> {
  const maxBytes = opts.maxBytes ?? 2_000_000;
  const timeoutMs = opts.timeoutMs ?? 12_000;
  const allowedContentTypes = opts.allowedContentTypes ?? [
    'application/xml',
    'text/xml',
    'text/plain',
    'application/rss+xml',
    'application/atom+xml',
    'application/octet-stream',
  ];
  const accept = opts.accept ?? 'application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8';
  const start = Date.now();
  let currentTarget = await assertSafeExternalUrl(rawUrl);
  const explicitScheme = currentTarget.explicitScheme;
  let triedHttpFallback = false;
  const cookieJar = new Map<string, string>();
  let cookieHost = currentTarget.url.hostname.toLowerCase();

  for (let hop = 0; hop < 6; hop++) {
    let response: { statusCode: number; headers: http.IncomingHttpHeaders; body: Buffer };
    try {
      const cookieHeader =
        currentTarget.url.hostname.toLowerCase() === cookieHost
          ? formatCookieHeader(cookieJar)
          : undefined;
      response = await requestPinned(currentTarget, {
        accept,
        maxBytes,
        timeoutMs,
        cookieHeader,
      });
    } catch (err) {
      // If user omitted scheme (e.g. "example.com") and HTTPS TLS/port 443 failed, retry http:// once
      if (!explicitScheme && !triedHttpFallback && currentTarget.url.protocol === 'https:') {
        triedHttpFallback = true;
        const httpUrl = new URL(currentTarget.url.toString());
        httpUrl.protocol = 'http:';
        currentTarget = await assertSafeExternalUrl(httpUrl.toString());
        cookieJar.clear();
        cookieHost = currentTarget.url.hostname.toLowerCase();
        continue;
      }
      if (err instanceof Error && err.message === 'TIMEOUT') {
        throw new Error('The target website took too long to respond. Try pasting its HTML or text instead.');
      }
      throw new Error('Could not reach the target website securely.');
    }

    const { responseHeaders, setCookies, location, contentType, contentEncoding } = extractNodeHeaders(
      response.headers,
    );

    if (response.statusCode >= 300 && response.statusCode < 400) {
      if (!location) {
        throw new Error(`The site returned an incomplete redirect (HTTP ${response.statusCode}).`);
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentTarget.url.toString()).toString();
      } catch {
        throw new Error('The site returned an invalid redirect destination.');
      }
      const nextTarget = await assertSafeExternalUrl(nextUrl);
      const nextHost = nextTarget.url.hostname.toLowerCase();
      if (nextHost === currentTarget.url.hostname.toLowerCase()) {
        mergeRedirectCookies(cookieJar, setCookies);
        cookieHost = nextHost;
      } else {
        cookieJar.clear();
        cookieHost = nextHost;
      }
      currentTarget = nextTarget;
      continue;
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      const errorPreview = response.body.length
        ? decodeResponseBody(response.body.subarray(0, 2048), contentEncoding, contentType, 2048)
        : '';
      throw new Error(buildHttpErrorMessage(response.statusCode, responseHeaders, errorPreview));
    }

    if (contentType && !allowedContentTypes.some((allowed) => contentType.includes(allowed))) {
      throw new Error(
        opts.unexpectedTypeMessage
          ? opts.unexpectedTypeMessage(contentType)
          : `This link returned "${contentType}" instead of expected content.`,
      );
    }

    const text = decodeResponseBody(response.body, contentEncoding, contentType, maxBytes);
    return {
      text,
      finalUrl: currentTarget.url.toString(),
      statusCode: response.statusCode,
      fetchTimeMs: Date.now() - start,
      responseHeaders,
      setCookies,
    };
  }

  throw new Error('Too many redirects while trying to reach that URL.');
}
