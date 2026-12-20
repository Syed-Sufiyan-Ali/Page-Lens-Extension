import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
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
  if (normalized.startsWith('fe80:')) return true; // link-local
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
  if (normalized.startsWith('ff')) return true; // multicast
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice('::ffff:'.length);
    if (net.isIPv4(v4)) return isPrivateIpv4(v4);
  }
  return false;
}

export function isBlockedIp(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return true;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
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
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new Error('Local or private network addresses cannot be scanned from the server.');
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error('Private or reserved IP addresses cannot be scanned.');
    }
    return parsed;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve domain "${hostname}". Check the URL or try pasting the page HTML.`);
  }

  if (!records.length) {
    throw new Error(`No network records found for "${hostname}".`);
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error('This domain resolves to a private network address and cannot be scanned.');
    }
  }

  return parsed;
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

function extractHeadersSnapshot(headers: Headers): {
  responseHeaders: Record<string, string>;
  setCookies: string[];
} {
  const responseHeaders: Record<string, string> = {};
  headers.forEach((value, key) => {
    const lk = key.toLowerCase();
    // Skip echoing raw Set-Cookie values into general headers map; inspect flags separately
    if (lk === 'set-cookie') return;
    responseHeaders[lk] = value.slice(0, 1000);
  });

  const maybeGetSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  let setCookies: string[] = [];
  if (typeof maybeGetSetCookie === 'function') {
    try {
      setCookies = maybeGetSetCookie.call(headers).slice(0, 20);
    } catch {
      setCookies = [];
    }
  } else {
    const combined = headers.get('set-cookie');
    if (combined) setCookies = [combined];
  }
  return { responseHeaders, setCookies };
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
  const start = Date.now();
  let currentUrl = (await assertSafeExternalUrl(rawUrl)).toString();

  for (let hop = 0; hop < 4; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: opts.accept ?? 'application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error('The site returned an incomplete redirect.');
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = (await assertSafeExternalUrl(nextUrl)).toString();
        continue;
      }

      if (!response.ok) {
        throw new Error(
          `The site responded with HTTP ${response.status}. Try pasting the page HTML or uploading the file directly.`,
        );
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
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

      const { responseHeaders, setCookies } = extractHeadersSnapshot(response.headers);
      const reader = response.body?.getReader();
      if (!reader) {
        const text = await response.text();
        return {
          text: text.slice(0, maxBytes),
          finalUrl: currentUrl,
          statusCode: response.status,
          fetchTimeMs: Date.now() - start,
          responseHeaders,
          setCookies,
        };
      }

      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          chunks.push(value);
          if (received >= maxBytes) {
            await reader.cancel();
            break;
          }
        }
      }

      const merged = new Uint8Array(Math.min(received, maxBytes));
      let offset = 0;
      for (const chunk of chunks) {
        const remaining = merged.length - offset;
        if (remaining <= 0) break;
        const slice = chunk.subarray(0, remaining);
        merged.set(slice, offset);
        offset += slice.byteLength;
      }

      const text = new TextDecoder('utf-8', { fatal: false }).decode(merged);
      return {
        text,
        finalUrl: currentUrl,
        statusCode: response.status,
        fetchTimeMs: Date.now() - start,
        responseHeaders,
        setCookies,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('The target website took too long to respond. Try pasting its HTML or text instead.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while trying to reach that URL.');
}
