import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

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
  if (normalized.startsWith('fe80:') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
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

export interface ValidatedExternalTarget {
  url: URL;
  pinnedAddress: string;
  family: 4 | 6;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<ValidatedExternalTarget> {
  const trimmed = rawUrl.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Please enter a valid web address (for example, https://example.com).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS websites can be scanned.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Addresses containing embedded credentials are not allowed.');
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

  const preferred = records.find((r) => r.family === 4) ?? records[0];
  const family: 4 | 6 = preferred.family === 6 ? 6 : 4;
  return {
    url: parsed,
    pinnedAddress: preferred.address,
    family,
  };
}

function extractNodeHeaders(rawHeaders: http.IncomingHttpHeaders): {
  responseHeaders: Record<string, string>;
  setCookies: string[];
  location?: string;
  contentType: string;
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

  const location = typeof rawHeaders.location === 'string' ? rawHeaders.location : undefined;
  const contentType = (typeof rawHeaders['content-type'] === 'string' ? rawHeaders['content-type'] : '').toLowerCase();
  return { responseHeaders, setCookies, location, contentType };
}

/**
 * Performs a single HTTP/HTTPS GET pinned to the already-validated IP address
 * so DNS rebinding (TOCTOU) cannot redirect the TCP connection to an internal host.
 */
function requestPinned(
  target: ValidatedExternalTarget,
  opts: {
    accept: string;
    maxBytes: number;
    timeoutMs: number;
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
    const path = `${target.url.pathname || '/'}${target.url.search || ''}`;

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
      callback: (err: NodeJS.ErrnoException | null, address: string | Array<{ address: string; family: number }>, family?: number) => void,
    ) => {
      const wantsAll =
        typeof options === 'object' &&
        options !== null &&
        (options as { all?: boolean }).all === true;
      if (wantsAll) {
        callback(null, [{ address: target.pinnedAddress, family: target.family }]);
      } else {
        callback(null, target.pinnedAddress, target.family);
      }
    };

    const req = transport.request(
      {
        protocol: target.url.protocol,
        hostname,
        port,
        path,
        method: 'GET',
        lookup: pinnedLookup as http.RequestOptions['lookup'],
        servername: isHttps && net.isIP(hostname) === 0 ? hostname : undefined,
        headers: {
          Host: target.url.host,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: opts.accept,
          'Accept-Language': 'en-US,en;q=0.9',
          'Accept-Encoding': 'identity',
          Connection: 'close',
        },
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

  for (let hop = 0; hop < 4; hop++) {
    let response: { statusCode: number; headers: http.IncomingHttpHeaders; body: Buffer };
    try {
      response = await requestPinned(currentTarget, { accept, maxBytes, timeoutMs });
    } catch (err) {
      if (err instanceof Error && err.message === 'TIMEOUT') {
        throw new Error('The target website took too long to respond. Try pasting its HTML or text instead.');
      }
      throw new Error('Could not reach the target website securely.');
    }

    const { responseHeaders, setCookies, location, contentType } = extractNodeHeaders(response.headers);

    if (response.statusCode >= 300 && response.statusCode < 400) {
      if (!location) {
        throw new Error('The site returned an incomplete redirect.');
      }
      const nextUrl = new URL(location, currentTarget.url.toString()).toString();
      currentTarget = await assertSafeExternalUrl(nextUrl);
      continue;
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw new Error(
        `The site responded with HTTP ${response.statusCode}. Try pasting the page HTML or uploading the file directly.`,
      );
    }

    if (
      contentType &&
      !allowedContentTypes.some((allowed) => contentType.includes(allowed))
    ) {
      throw new Error(
        opts.unexpectedTypeMessage
          ? opts.unexpectedTypeMessage(contentType)
          : `This link returned "${contentType}" instead of expected content.`,
      );
    }

    const text = new TextDecoder('utf-8', { fatal: false }).decode(response.body);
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
