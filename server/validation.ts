import net from 'node:net';
import { z } from 'zod';
import { normalizeUrlInput } from '../src/lib/urlUtils.ts';
import { badRequest } from './errors.ts';
import { isBlockedIp } from './security.ts';

const safeString = (max: number) => z.string().trim().max(max);

const optionalHttpUrl = z.preprocess(
  (val) => {
    if (typeof val !== 'string') return val;
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: true }) ?? trimmed;
  },
  z
    .string()
    .trim()
    .max(2048)
    .refine(
      (val) => Boolean(normalizeUrlInput(val, { stripHash: true, allowLocalhost: true })),
      { message: 'Must be a valid http or https URL (for example, https://example.com).' },
    )
    .optional(),
);

export const gradeRequestSchema = z
  .object({
    mode: z.enum(['url', 'html', 'copy']).default('url'),
    url: optionalHttpUrl,
    html: z.string().max(2_500_000).optional(),
    text: z.string().max(200_000).optional(),
    title: safeString(300).optional(),
    source: z.enum(['web', 'extension', 'batch']).optional(),
    renderedMetrics: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.mode === 'url' && !data.url) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['url'],
        message: 'Enter a website URL to scan.',
      });
    }
    if (data.mode === 'html' && (!data.html || data.html.trim().length < 25)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['html'],
        message: 'Paste at least a small HTML page snippet to grade.',
      });
    }
    if (data.mode === 'copy' && (!data.text || data.text.trim().length < 40)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['text'],
        message: 'Paste at least 40 characters of page copy to evaluate.',
      });
    }
  });

export const renderRequestSchema = z
  .object({
    url: z.preprocess(
      (val) => {
        if (typeof val !== 'string') return val;
        const trimmed = val.trim();
        if (!trimmed) return '';
        return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false }) ?? trimmed;
      },
      z
        .string()
        .trim()
        .min(3, 'Enter a website URL to render.')
        .max(2048)
        .refine(
          (val) => {
            const norm = normalizeUrlInput(val, { stripHash: true, allowLocalhost: false });
            if (!norm) return false;
            try {
              const bareHost = new URL(norm).hostname.replace(/^\[|\]$/g, '').toLowerCase();
              if (bareHost === 'localhost' || bareHost.endsWith('.localhost')) return false;
              if (net.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return false;
              return true;
            } catch {
              return false;
            }
          },
          { message: 'Must be a valid public http or https URL.' },
        ),
    ),
    permissionGranted: z.literal(true, {
      error: 'Explicit user permission is required before running browser rendering.',
    }),
  })
  .strict();

export const screenshotRequestSchema = z
  .object({
    url: z.preprocess(
      (val) => {
        if (typeof val !== 'string') return val;
        const trimmed = val.trim();
        if (!trimmed) return '';
        return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false }) ?? trimmed;
      },
      z
        .string()
        .trim()
        .min(3, 'Enter a website or public profile URL to capture.')
        .max(2048)
        .refine(
          (val) => {
            const norm = normalizeUrlInput(val, { stripHash: true, allowLocalhost: false });
            if (!norm) return false;
            try {
              const bareHost = new URL(norm).hostname.replace(/^\[|\]$/g, '').toLowerCase();
              if (bareHost === 'localhost' || bareHost.endsWith('.localhost')) return false;
              if (net.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return false;
              return true;
            } catch {
              return false;
            }
          },
          { message: 'Must be a valid public http or https URL.' },
        ),
    ),
    permissionGranted: z.literal(true, {
      error: 'Confirm that this page is public and you have permission to capture screenshots.',
    }),
    viewports: z
      .array(z.enum(['desktop', 'mobile', 'fullpage']))
      .min(1, 'Select at least one screenshot viewport.')
      .max(3)
      .default(['desktop', 'mobile']),
    format: z.enum(['png', 'jpeg']).default('jpeg'),
    includeGeminiSummary: z.boolean().optional().default(false),
  })
  .strict();

export const plagiarismRequestSchema = z
  .object({
    text: z.string().trim().min(40, 'Paste at least 40 characters of text to analyze.').max(120_000),
    sourceLabel: safeString(200).optional(),
    sourceUrl: optionalHttpUrl,
    source: z.enum(['web', 'extension', 'batch']).optional(),
  })
  .strict();

export const sitemapRequestSchema = z
  .object({
    url: optionalHttpUrl,
    xml: z.string().max(2_500_000).optional(),
    source: safeString(140).optional(),
    maxUrls: z.number().int().min(1).max(200).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasXml = typeof data.xml === 'string' && data.xml.trim().length > 0;
    const hasUrl = typeof data.url === 'string' && data.url.trim().length > 0;
    if (!hasXml && !hasUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['url'],
        message: 'Enter a sitemap URL or upload a sitemap.xml file.',
      });
    }
  });

export const competitorsRequestSchema = z
  .object({
    url: z.preprocess(
      (val) => {
        if (typeof val !== 'string') return val;
        const trimmed = val.trim();
        if (!trimmed) return '';
        return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false }) ?? trimmed;
      },
      z
        .string()
        .trim()
        .min(3, 'Enter a website URL to find competitors.')
        .max(2048)
        .refine(
          (val) => {
            const norm = normalizeUrlInput(val, { stripHash: true, allowLocalhost: false });
            if (!norm) return false;
            try {
              const bareHost = new URL(norm).hostname.replace(/^\[|\]$/g, '').toLowerCase();
              if (bareHost === 'localhost' || bareHost.endsWith('.localhost')) return false;
              if (net.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return false;
              return true;
            } catch {
              return false;
            }
          },
          { message: 'Must be a valid public http or https URL.' },
        ),
    ),
    title: safeString(300).optional(),
    description: safeString(600).optional(),
    nicheHint: safeString(200).optional(),
  })
  .strict();

export const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  type: z.enum(['all', 'full', 'originality']).default('all'),
  url: optionalHttpUrl,
});

export const trendsQuerySchema = z.object({
  url: z.preprocess(
    (val) => {
      if (typeof val !== 'string') return val;
      const trimmed = val.trim();
      if (!trimmed) return '';
      return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: true }) ?? trimmed;
    },
    z
      .string()
      .trim()
      .min(3, 'Query parameter "url" is required.')
      .max(2048)
      .refine(
        (val) => Boolean(normalizeUrlInput(val, { stripHash: true, allowLocalhost: true })),
        { message: 'Query parameter "url" must be a valid http or https URL.' },
      ),
  ),
  scoringVersion: safeString(40).optional(),
});

export const authSetupSchema = z
  .object({
    orgId: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-z0-9][a-z0-9_-]*$/i, 'Organization ID may only contain letters, numbers, hyphens, and underscores.')
      .default('default'),
    email: z.string().trim().email('Please enter a valid work email address.').max(254),
    password: z
      .string()
      .min(12, 'Use a strong password of at least 12 characters.')
      .max(128),
  })
  .strict();

export const authLoginSchema = z
  .object({
    email: z.string().trim().email('Please enter a valid email address.').max(254),
    password: z.string().min(1, 'Password is required.').max(128),
  })
  .strict();

export const authRegisterSchema = z
  .object({
    email: z.string().trim().email('Please enter a valid email address.').max(254),
    password: z
      .string()
      .min(12, 'Password must be at least 12 characters.')
      .max(128),
    role: z.enum(['member', 'admin']).default('member'),
  })
  .strict();

export const retentionRequestSchema = z
  .object({
    retentionDays: z.number().int().min(1).max(3650).optional(),
  })
  .strict();

export const auditLogQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.slice(0, 6).map((issue) => ({
      path: issue.path.join('.') || 'body',
      message: issue.message,
    }));
    const first = fields[0];
    throw badRequest(
      first ? `Invalid input (${first.path}): ${first.message}` : 'Invalid request payload.',
      'VALIDATION_ERROR',
      { fields },
    );
  }
  return result.data;
}
