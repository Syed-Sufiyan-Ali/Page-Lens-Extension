import type axe from 'axe-core';
import * as cheerio from 'cheerio';
import type { AxeViolation } from '../src/types/audit.ts';

/**
 * Normalizes axe-core tags into readable WCAG references (e.g. "wcag2aa", "wcag111").
 */
function extractWcagTags(tags: string[]): string[] {
  const wcag = tags.filter(
    (t) =>
      t.startsWith('wcag') ||
      t === 'best-practice' ||
      t === 'ACT',
  );
  return wcag.length > 0 ? wcag.slice(0, 6) : ['wcag-general'];
}

function buildFixSummary(violation: axe.Result): string {
  const firstNode = violation.nodes[0];
  if (firstNode?.failureSummary) {
    const cleaned = firstNode.failureSummary
      .replace(/^Fix (any|all) of the following:\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned) return cleaned.slice(0, 260);
  }
  return `${violation.help}. See ${violation.helpUrl}`;
}

/**
 * Pure-Cheerio structural WCAG 2.1 fallback used automatically when JSDOM/axe-core
 * cannot load in constrained serverless runtimes (e.g. Vercel Node cold starts).
 */
function runStructuralWcagFallback(html: string): AxeViolation[] {
  const $ = cheerio.load(html);
  const violations: AxeViolation[] = [];

  if (!$('html').attr('lang')?.trim()) {
    violations.push({
      id: 'html-has-lang',
      impact: 'serious',
      wcagTags: ['wcag2a', 'wcag311'],
      description: 'Ensures every HTML document has a lang attribute.',
      help: '<html> element must have a lang attribute',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/html-has-lang',
      selectors: ['html'],
      fix: 'Add a valid lang attribute to the <html> tag (e.g. <html lang="en">).',
    });
  }

  if (!$('head title').first().text().trim() && !$('title').first().text().trim()) {
    violations.push({
      id: 'document-title',
      impact: 'serious',
      wcagTags: ['wcag2a', 'wcag242'],
      description: 'Ensures each HTML document contains a non-empty <title> element.',
      help: 'Documents must have <title> element to aid in navigation',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/document-title',
      selectors: ['head'],
      fix: 'Add a concise, descriptive <title> inside <head>.',
    });
  }

  const missingAltSelectors: string[] = [];
  $('img').each((idx, el) => {
    if ($(el).attr('alt') === undefined && missingAltSelectors.length < 6) {
      const id = $(el).attr('id');
      const src = $(el).attr('src')?.slice(0, 40);
      missingAltSelectors.push(id ? `#${id}` : src ? `img[src^="${src}"]` : `img:nth-of-type(${idx + 1})`);
    }
  });
  if (missingAltSelectors.length > 0) {
    violations.push({
      id: 'image-alt',
      impact: 'critical',
      wcagTags: ['wcag2a', 'wcag111'],
      description: 'Ensures <img> elements have alternate text or a role of none/presentation.',
      help: 'Images must have alternate text',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
      selectors: missingAltSelectors,
      fix: 'Add descriptive alt="..." text to informative images, or alt="" for decorative images.',
    });
  }

  const unlabeledInputs: string[] = [];
  $('input, select, textarea').each((idx, el) => {
    const type = ($(el).attr('type') || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) return;
    const $el = $(el);
    const id = $el.attr('id');
    const hasAria = Boolean($el.attr('aria-label') || $el.attr('aria-labelledby') || $el.attr('title'));
    const hasWrap = $el.closest('label').length > 0;
    const hasFor = id ? $(`label[for="${id.replace(/"/g, '\\"')}"]`).length > 0 : false;
    if (!hasAria && !hasWrap && !hasFor && unlabeledInputs.length < 6) {
      unlabeledInputs.push(id ? `#${id}` : `${el.tagName}:nth-of-type(${idx + 1})`);
    }
  });
  if (unlabeledInputs.length > 0) {
    violations.push({
      id: 'label',
      impact: 'critical',
      wcagTags: ['wcag2a', 'wcag412'],
      description: 'Ensures every form element has a label.',
      help: 'Form elements must have labels',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/label',
      selectors: unlabeledInputs,
      fix: 'Associate a <label for="..."> element or aria-label with each input control.',
    });
  }

  const hasSvgLabel = ($el: cheerio.Cheerio<any>) => {
    const svgAria = ($el.find('svg[aria-label]').attr('aria-label') || '').trim();
    const svgTitle = ($el.find('svg title').first().text() || '').trim();
    return Boolean(svgAria || svgTitle);
  };

  const emptyLinks: string[] = [];
  $('a').each((idx, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = ($el.attr('aria-label') || $el.attr('aria-labelledby') || $el.attr('title') || '').trim();
    const imgAlt = ($el.find('img[alt]').attr('alt') || '').trim();
    if (!txt && !aria && !imgAlt && !hasSvgLabel($el) && emptyLinks.length < 6) {
      emptyLinks.push(`a:nth-of-type(${idx + 1})`);
    }
  });
  if (emptyLinks.length > 0) {
    violations.push({
      id: 'link-name',
      impact: 'serious',
      wcagTags: ['wcag2a', 'wcag244', 'wcag412'],
      description: 'Ensures links have discernible text.',
      help: 'Links must have discernible text',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/link-name',
      selectors: emptyLinks,
      fix: 'Provide descriptive link text or an aria-label attribute.',
    });
  }

  const emptyButtons: string[] = [];
  $('button').each((idx, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = ($el.attr('aria-label') || $el.attr('aria-labelledby') || $el.attr('title') || '').trim();
    const imgAlt = ($el.find('img[alt]').attr('alt') || '').trim();
    if (!txt && !aria && !imgAlt && !hasSvgLabel($el) && emptyButtons.length < 6) {
      emptyButtons.push(`button:nth-of-type(${idx + 1})`);
    }
  });
  if (emptyButtons.length > 0) {
    violations.push({
      id: 'button-name',
      impact: 'critical',
      wcagTags: ['wcag2a', 'wcag412'],
      description: 'Ensures buttons have discernible text.',
      help: 'Buttons must have discernible text',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/button-name',
      selectors: emptyButtons,
      fix: 'Add visible text or an aria-label to icon-only buttons.',
    });
  }

  if ($('h1').length === 0) {
    violations.push({
      id: 'page-has-heading-one',
      impact: 'moderate',
      wcagTags: ['best-practice'],
      description: 'Ensure that the page contains a level-one heading.',
      help: 'Page should contain a level-one heading',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/page-has-heading-one',
      selectors: ['body'],
      fix: 'Add a single primary <h1> heading summarizing the main page topic.',
    });
  }

  if ($('main, [role="main"]').length === 0) {
    violations.push({
      id: 'landmark-one-main',
      impact: 'moderate',
      wcagTags: ['best-practice'],
      description: 'Ensures the document has a main landmark.',
      help: 'Document should have one main landmark',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/landmark-one-main',
      selectors: ['body'],
      fix: 'Wrap primary page content inside a <main> element.',
    });
  }

  const viewportContent = ($('meta[name="viewport" i]').attr('content') || '').toLowerCase();
  if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/.test(viewportContent)) {
    violations.push({
      id: 'meta-viewport',
      impact: 'critical',
      wcagTags: ['wcag2aa', 'wcag144'],
      description: 'Ensures <meta name="viewport"> does not disable text scaling and zooming.',
      help: 'Zooming and scaling must not be disabled',
      helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/meta-viewport',
      selectors: ['meta[name="viewport"]'],
      fix: 'Remove user-scalable=no and maximum-scale=1 from the viewport meta tag.',
    });
  }

  return violations;
}

/**
 * Executes axe-core against an HTML document inside JSDOM using lazy dynamic imports
 * so serverless runtimes (like Vercel) never crash at cold start if JSDOM cannot load.
 * Falls back to structural Cheerio WCAG checks if JSDOM/axe-core is unavailable.
 */
export async function runAxeOnHtml(
  html: string,
  opts: { includeColorContrast?: boolean } = {},
): Promise<AxeViolation[]> {
  // Serverless environments like Vercel run constrained Node runtimes where JSDOM 31
  // pulls in heavy native/ESM-only subgraphs and slows cold starts. Use the fast Cheerio WCAG fallback.
  if (process.env.VERCEL === '1') {
    return runStructuralWcagFallback(html);
  }

  let dom: { window: Window & { close: () => void; document: Document } } | null = null;

  try {
    const jsdomPkg = 'jsdom';
    const axePkg = 'axe-core';
    const [jsdomMod, axeMod] = (await Promise.all([
      import(jsdomPkg),
      import(axePkg),
    ])) as [
      { JSDOM?: new (html: string, opts?: Record<string, unknown>) => unknown; VirtualConsole?: new () => unknown; default?: { JSDOM?: new (html: string, opts?: Record<string, unknown>) => unknown; VirtualConsole?: new () => unknown } },
      { default?: typeof axe; run?: typeof axe.run },
    ];
    const JSDOM = jsdomMod.JSDOM ?? jsdomMod.default?.JSDOM;
    const VirtualConsole = jsdomMod.VirtualConsole ?? jsdomMod.default?.VirtualConsole;
    const axeLib = (axeMod.default ?? axeMod) as typeof axe;

    if (!JSDOM || typeof axeLib?.run !== 'function') {
      throw new Error('JSDOM or axe-core export unavailable in this runtime.');
    }

    const virtualConsole = VirtualConsole ? new VirtualConsole() : undefined;
    dom = new JSDOM(html, {
      pretendToBeVisual: true,
      runScripts: 'outside-only',
      ...(virtualConsole ? { virtualConsole } : {}),
    }) as unknown as { window: Window & { close: () => void; document: Document } };

    const config: axe.RunOptions = {
      resultTypes: ['violations'],
      rules: {
        // JSDOM does not compute real CSS paint contrast accurately; only enable when explicitly requested.
        'color-contrast': { enabled: Boolean(opts.includeColorContrast) },
      },
    };

    const context = dom.window.document.documentElement;
    const results = await axeLib.run(context as unknown as axe.ElementContext, config);

    return (results.violations || []).map((v): AxeViolation => {
      const selectors: string[] = [];
      for (const node of v.nodes.slice(0, 6)) {
        const target = Array.isArray(node.target)
          ? node.target.map((t) => String(t)).join(' ')
          : '';
        if (target) selectors.push(target.slice(0, 140));
      }

      return {
        id: v.id,
        impact: v.impact || 'moderate',
        wcagTags: extractWcagTags(v.tags || []),
        description: v.description,
        help: v.help,
        helpUrl: v.helpUrl,
        selectors,
        fix: buildFixSummary(v),
      };
    });
  } catch (err) {
    console.warn(
      '[axe-core] Falling back to structural Cheerio WCAG audit:',
      err instanceof Error ? err.message : String(err),
    );
    return runStructuralWcagFallback(html);
  } finally {
    try {
      dom?.window.close();
    } catch {
      // ignore close errors
    }
  }
}

/**
 * Merges extension-captured rendered contrast/DOM axe violations with server-side axe violations
 * without duplicating rule IDs.
 */
export function mergeAxeViolations(
  serverViolations: AxeViolation[],
  clientViolations?: AxeViolation[],
): AxeViolation[] {
  const merged = new Map<string, AxeViolation>();
  for (const v of serverViolations) {
    merged.set(v.id, v);
  }
  for (const v of clientViolations ?? []) {
    if (!merged.has(v.id)) {
      merged.set(v.id, v);
    } else {
      const existing = merged.get(v.id)!;
      const combinedSelectors = Array.from(
        new Set([...existing.selectors, ...v.selectors]),
      ).slice(0, 6);
      merged.set(v.id, { ...existing, selectors: combinedSelectors });
    }
  }
  return Array.from(merged.values());
}
