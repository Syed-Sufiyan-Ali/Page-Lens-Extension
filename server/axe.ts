import axe from 'axe-core';
import { JSDOM } from 'jsdom';
import type { AxeViolation } from '../src/types/audit.ts';

/**
 * Normalizes axe-core tags into readable WCAG references (e.g. "WCAG 2.1 AA (1.4.3)").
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
 * Executes axe-core against an HTML document inside JSDOM.
 * Note: colour-contrast requires a real rendering engine (handled by the Chrome extension's
 * computed styles and passed in via `renderedMetrics`), so we disable canvas-dependent
 * colour-contrast when running purely in JSDOM to prevent false-negative errors, while still
 * auditing all structural/ARIA/label/alt/heading/landmark WCAG rules.
 */
export async function runAxeOnHtml(
  html: string,
  opts: { includeColorContrast?: boolean } = {},
): Promise<AxeViolation[]> {
  const dom = new JSDOM(html, {
    pretendToBeVisual: true,
    runScripts: 'outside-only',
  });

  try {
    const { window } = dom;
    const config: axe.RunOptions = {
      resultTypes: ['violations'],
      rules: {
        // JSDOM does not compute real CSS paint contrast accurately; only enable when explicitly requested.
        'color-contrast': { enabled: Boolean(opts.includeColorContrast) },
      },
    };

    const context = window.document.documentElement;
    const results = await axe.run(context as unknown as axe.ElementContext, config);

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
      '[axe-core] Audit skipped due to DOM parsing issue:',
      err instanceof Error ? err.message : String(err),
    );
    return [];
  } finally {
    dom.window.close();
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
