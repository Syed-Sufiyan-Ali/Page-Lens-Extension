/**
 * Scrubs sensitive credentials, tokens, cookies, and PII before text is
 * persisted to storage or transmitted to external AI / search providers.
 */

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  // Authorization headers & bearer tokens
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]'],
  [/\bBasic\s+[A-Za-z0-9+/=]{12,}/gi, 'Basic [REDACTED]'],
  // Common provider API keys
  [/\bAIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]'],
  [/\bsk-(?:proj-|live-|test-)?[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]'],
  [/\bsb_secret_[0-9A-Za-z\-_]{16,}/g, '[REDACTED_SECRET_KEY]'],
  [/\bsb_publishable_[0-9A-Za-z\-_]{16,}/g, '[REDACTED_KEY]'],
  [/\bgh[pousr]_[0-9A-Za-z]{20,}/g, '[REDACTED_TOKEN]'],
  [/\btvly-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]'],
  [/\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}/g, '[REDACTED_JWT]'],
  // Key-value query or body secrets
  [
    /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|client[_-]?secret|service[_-]?role|password|passwd|secret|set-cookie|cookie)\s*[:=]\s*["']?)([^"'\s&;,<>]{6,})/gi,
    '$1[REDACTED]',
  ],
  // URL userinfo credentials: https://user:pass@host
  [/\b(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1[REDACTED]:[REDACTED]@'],
];

const PII_PATTERNS: Array<[RegExp, string]> = [
  // Email addresses
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]'],
  // US SSN-like patterns
  [/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_SSN]'],
  // Credit-card-like sequences (13-19 digits, optionally spaced/hyphenated)
  [/\b(?:\d[ -]*?){13,19}\b/g, (match: string) => {
    const digits = match.replace(/\D/g, '');
    return digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)
      ? '[REDACTED_CARD]'
      : match;
  }] as unknown as [RegExp, string],
];

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (Number.isNaN(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum > 0 && sum % 10 === 0;
}

export function redactSecretsOnly(input: string): string {
  if (!input) return '';
  let output = input;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}

export function redactSensitiveText(input: string): string {
  if (!input) return '';
  let output = redactSecretsOnly(input);
  for (const [pattern, replacement] of PII_PATTERNS) {
    if (pattern.source.includes('\\d[ -]*?')) {
      output = output.replace(pattern, (match) => {
        const digits = match.replace(/\D/g, '');
        return digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)
          ? '[REDACTED_CARD]'
          : match;
      });
    } else {
      output = output.replace(pattern, replacement);
    }
  }
  return output;
}

/**
 * Strips raw form field values (especially password/hidden/token inputs) and
 * scrubs secrets/PII from HTML before storage or external model processing.
 */
export function redactSensitiveHtml(html: string): string {
  if (!html) return '';
  let output = html;

  // Strip values inside password, hidden, email, or token-named <input> elements
  output = output.replace(
    /<input\b([^>]*\b(?:type=["']?(?:password|hidden|email)["']?|name=["']?[^"']*(?:pass|token|secret|key|csrf|auth|card|ssn|cvv)[^"']*["']?)[^>]*?)\bvalue=["'][^"']*["']/gi,
    '<input$1value="[REDACTED]"'
  );

  // Redact <meta> tags carrying CSRF/auth tokens
  output = output.replace(
    /<meta\b([^>]*\bname=["']?[^"']*(?:csrf|token|secret|api[-_]?key)[^"']*["']?[^>]*?)\bcontent=["'][^"']*["']/gi,
    '<meta$1content="[REDACTED]"'
  );

  // Scrub inline secret patterns & credentials
  output = redactSecretsOnly(output);
  return output;
}

/**
 * Strips query strings containing sensitive params when storing URLs.
 */
export function redactUrlSecrets(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = '';
      parsed.password = '';
    }
    const sensitiveParams = [
      'token',
      'access_token',
      'refresh_token',
      'id_token',
      'api_key',
      'apikey',
      'key',
      'secret',
      'password',
      'passwd',
      'auth',
      'signature',
      'sig',
      'session',
      'sessionid',
      'code',
    ];
    for (const param of sensitiveParams) {
      if (parsed.searchParams.has(param)) {
        parsed.searchParams.set(param, '[REDACTED]');
      }
    }
    return parsed.toString();
  } catch {
    return redactSecretsOnly(rawUrl);
  }
}

/**
 * Deeply redacts string fields in a JSON-serializable object before persistence.
 */
export function redactObjectStrings<T>(value: T, depth = 0): T {
  if (depth > 8 || value == null) return value;
  if (typeof value === 'string') return redactSensitiveText(value) as unknown as T;
  if (Array.isArray(value)) {
    return value.map((item) => redactObjectStrings(item, depth + 1)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/^(?:password|secret|token|authorization|cookie|set-cookie|apikey|api_key|service_role)$/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObjectStrings(v, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}
