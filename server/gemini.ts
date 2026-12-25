import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import type {
  AuditRecord,
  AxeViolation,
  CommentarySource,
  ExtractedPageMetrics,
  FindingStatus,
  InputMode,
  OriginalityReport,
  OriginalityVerdict,
  PageSpeedMetrics,
  PillarId,
  PillarResult,
  RenderedStyleMetrics,
  SentenceAnalysis,
  SpanFlag,
  WebPassageMatch,
} from '../src/types/audit.ts';
import { SCORING_VERSION } from '../src/types/audit.ts';
import { analyzeTextSignals } from './analyzer.ts';
import { badGateway, scrubSensitiveErrorText } from './errors.ts';
import {
  ORIGINALITY_DISCLAIMER,
  WRITING_STYLE_NOTE,
  verifySentencesAgainstSource,
} from './originality.ts';
import { redactSensitiveHtml, redactSensitiveText } from './redact.ts';
import {
  computeAllDeterministicScores,
  computeDeterministicOriginalityScore,
} from './scoring.ts';
import { TAP_TARGET_APPROXIMATION_NOTE, TAP_TARGET_MIN_CSS_PX } from './tapTargets.ts';

let cachedClient: GoogleGenAI | null = null;
const DETERMINISTIC_SEED = 42;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw badGateway(
      'GEMINI_API_KEY is not configured. Check your Settings > Secrets panel and try again.',
      'GEMINI_MISSING_KEY',
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

function parseJsonSafely<T>(raw: string): T {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(unfenced.slice(start, end + 1)) as T;
    }
    throw badGateway('The AI commentary response was not valid JSON.', 'GEMINI_INVALID_JSON');
  }
}

async function createJsonInteraction<T>(opts: {
  systemInstruction: string;
  input: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
  timeoutMs?: number;
}): Promise<T> {
  const ai = getGeminiClient();
  let lastError: unknown;
  const startedAt = Date.now();
  const defaultTimeout = process.env.VERCEL === '1' ? 10_000 : 12_000;
  const timeoutMs = Math.max(4_000, Math.min(18_000, opts.timeoutMs ?? defaultTimeout));

  for (let attempt = 0; attempt < 2; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const interactionPromise = ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: opts.systemInstruction,
        input: opts.input,
        store: false,
        generation_config: {
          seed: DETERMINISTIC_SEED,
          thinking_level: opts.thinkingLevel ?? 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: opts.schema,
        },
      });

      const attemptBudget =
        attempt === 0 ? timeoutMs : Math.max(3_500, timeoutMs - (Date.now() - startedAt));
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('GEMINI_TIMEOUT')), attemptBudget);
      });

      const interaction = await Promise.race([interactionPromise, timeoutPromise]);
      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw badGateway('The AI commentary service returned an empty response.', 'GEMINI_EMPTY');
      }
      return parseJsonSafely<T>(raw);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('ECONNRESET') ||
        msg.includes('fetch failed');
      const elapsed = Date.now() - startedAt;
      if (attempt === 0 && isTransient && elapsed < Math.floor(timeoutMs * 0.45)) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      throw formatGeminiError(err);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  throw formatGeminiError(lastError);
}

function formatGeminiError(err: unknown): Error {
  if (err instanceof Error && err.name === 'AppHttpError') {
    return err;
  }
  const raw = err instanceof Error ? err.message : 'Unexpected upstream AI error.';
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return badGateway(
      'The Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
      'GEMINI_AUTH_ERROR',
    );
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return badGateway(
      'Rate limit reached on the upstream AI commentary service. Wait a moment and try again.',
      'GEMINI_RATE_LIMITED',
    );
  }
  if (raw === 'GEMINI_TIMEOUT') {
    return badGateway('Upstream AI commentary request timed out.', 'GEMINI_TIMEOUT');
  }
  return badGateway(
    `Upstream AI commentary service failed: ${scrubSensitiveErrorText(raw)}`,
    'GEMINI_FAILURE',
  );
}

function extractFallbackSentences(
  sourceText: string,
  clicheHits: string[],
  maxCount = 6,
  preferredSentences?: string[],
): RawAuditResponse['originality']['sentences'] {
  const cleaned = sourceText.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 18) {
    return [];
  }

  const fromStats = (preferredSentences && preferredSentences.length > 0
    ? preferredSentences
    : analyzeTextSignals(cleaned).sentences
  )
    .map((s) => s.trim())
    .filter((s) => s.length >= 18);

  const rawSamples: string[] = [];
  for (const s of fromStats) {
    if (s.length <= 240) {
      rawSamples.push(s);
    } else {
      const words = s.split(/\s+/).filter(Boolean).slice(0, 24).join(' ');
      if (words.length >= 18) rawSamples.push(words);
    }
    if (rawSamples.length >= maxCount) break;
  }

  // Fallback for sites whose visible DOM uses headlines/links without terminal periods (e.g., portals, UI cards)
  if (rawSamples.length === 0) {
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length >= 4) {
      const chunkSize = Math.min(14, Math.max(6, Math.ceil(words.length / Math.min(maxCount, 4))));
      for (let i = 0; i < words.length && rawSamples.length < maxCount; i += chunkSize) {
        const chunk = words.slice(i, i + chunkSize).join(' ');
        if (chunk.length >= 18) {
          rawSamples.push(chunk);
        }
      }
    } else if (cleaned.length >= 18) {
      rawSamples.push(cleaned.slice(0, 200));
    }
  }

  return rawSamples.slice(0, maxCount).map((sentence) => {
    const lower = sentence.toLowerCase();
    const matchedCliche = clicheHits.find((c) => lower.includes(c));
    const words = sentence.split(/\s+/).filter(Boolean).length;
    const isShortUi = !matchedCliche && words <= 6;
    return {
      text: sentence,
      flag: matchedCliche ? 'ai-pattern' : isShortUi ? 'generic' : 'original',
      certainty: matchedCliche ? 'medium' : 'low',
      reason: matchedCliche
        ? `Contains stock phrase "${matchedCliche}".`
        : isShortUi
          ? 'Short headline or navigation excerpt sampled verbatim from page copy.'
          : 'Sentence rhythm and phrasing sampled verbatim from page copy.',
      rewrite: matchedCliche
        ? 'Replace stock phrasing with specific, concrete product or domain details.'
        : 'Keep concrete domain details clear and specific to the subject.',
    };
  });
}

export function buildWritingStyleSignals(params: {
  wordCount: number;
  burstinessRatio: number;
  lexicalDiversity: number;
  clicheHits: string[];
  repeatedPhrases: string[];
  webMatches: WebPassageMatch[];
  searchProvider?: 'google-cse' | 'brave' | 'tavily' | 'serper' | 'none';
}): Array<{ label: string; value: string; interpretation: string }> {
  const {
    wordCount,
    burstinessRatio,
    lexicalDiversity,
    clicheHits,
    repeatedPhrases,
    webMatches,
    searchProvider = 'none',
  } = params;
  const maxWebSimilarityPct = webMatches.reduce((max, m) => Math.max(max, m.similarityPct), 0);
  const shortNote = wordCount < 30;

  return [
    {
      label: 'Sentence variety',
      value: shortNote ? 'Insufficient text' : `${burstinessRatio}/100`,
      interpretation: shortNote
        ? `Only ${wordCount} words provided; at least 30 words are needed for cadence measurement.`
        : burstinessRatio >= 55
          ? 'Varied sentence lengths and cadence across passages.'
          : 'More uniform sentence lengths across passages.',
    },
    {
      label: 'Vocabulary variety',
      value: shortNote ? 'Insufficient text' : `${lexicalDiversity}% (MATTR-100)`,
      interpretation: shortNote
        ? 'Vocabulary diversity requires at least 30 words to sample.'
        : lexicalDiversity >= 58
          ? 'Healthy vocabulary variety across 100-word sliding windows.'
          : 'Higher word repetition across sliding windows.',
    },
    {
      label: 'Stock phrases',
      value: `${clicheHits.length}`,
      interpretation:
        clicheHits.length === 0
          ? 'No overused stock phrases matched.'
          : `Matched stock phrasing: ${clicheHits.slice(0, 3).join(', ')}.`,
    },
    {
      label: 'Repeated phrases',
      value: `${repeatedPhrases.length}`,
      interpretation:
        repeatedPhrases.length === 0
          ? 'No recurring 3-word phrases detected.'
          : `Repeated 3-grams: ${repeatedPhrases.slice(0, 3).join(', ')}.`,
    },
    {
      label: 'Web overlap',
      value:
        searchProvider === 'none'
          ? webMatches.length
            ? `${maxWebSimilarityPct}% max`
            : 'Unchecked'
          : webMatches.length
            ? `${maxWebSimilarityPct}% max`
            : '0 matches',
      interpretation:
        searchProvider === 'none' && webMatches.length === 0
          ? 'Configure SEARCH_API_KEY to enable live web overlap checks.'
          : webMatches.length
            ? `${webMatches.length} external page(s) shared overlapping wording.`
            : 'No high-overlap external web pages found for sampled passages.',
    },
  ];
}

function buildDeterministicFallbackAuditCommentary(
  scoreBundle: ReturnType<typeof computeAllDeterministicScores>,
  metrics: ExtractedPageMetrics,
): RawAuditResponse {
  const pillarIds: PillarId[] = [
    'uiux',
    'practicality',
    'aesthetics',
    'performance',
    'accessibility',
  ];
  const pillars = {} as RawAuditResponse['pillars'];
  const quickWins: string[] = [];

  for (const id of pillarIds) {
    const det = scoreBundle.pillars[id];
    const applicableCount = det.checks.filter((c) => c.status !== 'not-applicable').length;
    const findings = det.checks.slice(0, 5).map((c) => {
      const fix =
        c.status === 'not-applicable'
          ? 'No action needed — no matching elements on this page.'
          : c.status === 'pass'
            ? 'Keep this check in place as the page evolves.'
            : `Improve ${c.label.toLowerCase()} based on the measured evidence.`;
      if ((c.status === 'warn' || c.status === 'fail') && quickWins.length < 5) {
        quickWins.push(`${det.shortName}: ${c.label} (${c.evidence})`);
      }
      return {
        title: c.label,
        status: c.status,
        detail: c.evidence,
        fix,
      };
    });
    pillars[id] = {
      summary:
        det.score === null
          ? `${det.name} is marked N/A because no checks in this pillar applied to this page.`
          : `${det.name} scored ${det.score}/100 (${det.grade}) based on ${applicableCount} applicable rubric check(s).`,
      findings,
    };
  }

  if (quickWins.length === 0) {
    quickWins.push('All applicable deterministic checks passed — maintain performance budgets over time.');
  }

  const fallbackSentences = extractFallbackSentences(
    metrics.extractedText,
    metrics.clicheHits,
    6,
  );

  return {
    verdictTitle:
      scoreBundle.overallScore === null
        ? 'No applicable rubric checks could be scored'
        : scoreBundle.overallScore >= 85
          ? 'Strong technical baseline across core checks'
          : scoreBundle.overallScore >= 65
            ? 'Solid foundation with targeted fixes available'
            : 'High-impact technical & UX fixes recommended',
    executiveSummary:
      scoreBundle.overallScore === null
        ? `All core rubric checks were marked Not Applicable (N/A) for this page (${metrics.wordCount} words, ${metrics.domNodes} DOM nodes).`
        : `Overall deterministic score is ${scoreBundle.overallScore}/100 (${scoreBundle.overallGrade}) across ${metrics.wordCount} words and ${metrics.domNodes} DOM nodes.`,
    quickWins,
    pillars,
    originality: {
      summary:
        scoreBundle.originalityScore === null
          ? `Too little visible text (${metrics.wordCount} words; minimum 30 words needed) to compute writing style signals.`
          : 'Writing style signals computed deterministically from sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap.',
      sentences: fallbackSentences,
    },
  };
}

function buildDeterministicFallbackPlagiarismCommentary(params: {
  originalityScore: number | null;
  verdict: OriginalityVerdict;
  sourceText?: string;
  stats: {
    wordCount: number;
    avgSentenceLength: number;
    burstinessRatio: number;
    lexicalDiversity: number;
    clicheHits: string[];
    repeatedPhrases: string[];
    sentences: string[];
  };
  webMatches: WebPassageMatch[];
  searchProvider?: 'google-cse' | 'brave' | 'tavily' | 'serper' | 'none';
}): RawPlagiarismResponse {
  const { originalityScore, verdict, stats, webMatches, sourceText, searchProvider } = params;
  const sentences = extractFallbackSentences(
    sourceText || stats.sentences.join(' '),
    stats.clicheHits,
    6,
    stats.sentences,
  );

  return {
    summary:
      originalityScore === null
        ? `Text has ${stats.wordCount} words (minimum 30 required for a writing style score). ${WRITING_STYLE_NOTE}`
        : `Writing style signals scored ${originalityScore}/100 (${verdict}) across ${stats.wordCount} words. ${WRITING_STYLE_NOTE}`,
    signals: buildWritingStyleSignals({
      wordCount: stats.wordCount,
      burstinessRatio: stats.burstinessRatio,
      lexicalDiversity: stats.lexicalDiversity,
      clicheHits: stats.clicheHits,
      repeatedPhrases: stats.repeatedPhrases,
      webMatches,
      searchProvider,
    }),
    sentences,
  };
}

type QualitativeCertainty = 'low' | 'medium' | 'high';

function certaintyToDeterministicConfidence(value: unknown): number {
  if (value === 'high') return 85;
  if (value === 'low') return 35;
  return 65;
}

function verdictFromOriginalityScore(
  score: number | null,
  clicheCount: number,
): OriginalityVerdict {
  if (score === null) return 'Insufficient Text';
  if (clicheCount >= 4 && score < 65) return 'Formulaic or Overlapping Style';
  if (score >= 82) return 'Distinctive & Low Overlap';
  if (score >= 66) return 'Varied Writing Style';
  if (score >= 46) return 'Mixed Style Signals';
  return 'Formulaic or Overlapping Style';
}

// Gemini does NOT output any numeric pillar or originality scores.
// All scores are computed deterministically in server/scoring.ts.
const PILLAR_FINDING_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    status: { type: 'string', enum: ['pass', 'warn', 'fail'] },
    detail: { type: 'string' },
    fix: { type: 'string' },
  },
  required: ['title', 'status', 'detail', 'fix'],
};

const PILLAR_COMMENTARY_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: PILLAR_FINDING_SCHEMA,
    },
  },
  required: ['summary', 'findings'],
};

export const WEBSITE_AUDIT_SCHEMA = {
  type: 'object',
  properties: {
    verdictTitle: { type: 'string' },
    executiveSummary: { type: 'string' },
    quickWins: { type: 'array', items: { type: 'string' } },
    pillars: {
      type: 'object',
      properties: {
        uiux: PILLAR_COMMENTARY_SCHEMA,
        practicality: PILLAR_COMMENTARY_SCHEMA,
        aesthetics: PILLAR_COMMENTARY_SCHEMA,
        performance: PILLAR_COMMENTARY_SCHEMA,
        accessibility: PILLAR_COMMENTARY_SCHEMA,
      },
      required: ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'],
    },
    originality: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        sentences: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              flag: {
                type: 'string',
                enum: ['original', 'generic', 'ai-pattern', 'boilerplate'],
              },
              certainty: {
                type: 'string',
                enum: ['low', 'medium', 'high'],
              },
              reason: { type: 'string' },
              rewrite: { type: 'string' },
            },
            required: ['text', 'flag', 'certainty', 'reason', 'rewrite'],
          },
        },
      },
      required: ['summary', 'sentences'],
    },
  },
  required: ['verdictTitle', 'executiveSummary', 'quickWins', 'pillars', 'originality'],
};

export const PLAGIARISM_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    signals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' },
          interpretation: { type: 'string' },
        },
        required: ['label', 'value', 'interpretation'],
      },
    },
    sentences: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          flag: {
            type: 'string',
            enum: ['original', 'generic', 'ai-pattern', 'boilerplate'],
          },
          certainty: {
            type: 'string',
            enum: ['low', 'medium', 'high'],
          },
          reason: { type: 'string' },
          rewrite: { type: 'string' },
        },
        required: ['text', 'flag', 'certainty', 'reason', 'rewrite'],
      },
    },
  },
  required: ['summary', 'signals', 'sentences'],
};

interface RawAuditResponse {
  verdictTitle: string;
  executiveSummary: string;
  quickWins: string[];
  pillars: Record<
    PillarId,
    {
      summary: string;
      findings: Array<{
        title: string;
        status: FindingStatus;
        detail: string;
        fix: string;
      }>;
    }
  >;
  originality: {
    summary: string;
    sentences: Array<{
      text: string;
      flag: SpanFlag;
      certainty: QualitativeCertainty;
      reason: string;
      rewrite: string;
    }>;
  };
}

interface RawPlagiarismResponse {
  summary: string;
  signals: Array<{
    label: string;
    value: string;
    interpretation: string;
  }>;
  sentences: Array<{
    text: string;
    flag: SpanFlag;
    certainty: QualitativeCertainty;
    reason: string;
    rewrite: string;
  }>;
}

function buildPillarMetricsMap(
  metrics: ExtractedPageMetrics,
  pageSpeed?: PageSpeedMetrics,
  axeViolations?: AxeViolation[],
  rendered?: RenderedStyleMetrics,
): Record<PillarId, Array<{ label: string; value: string; hint?: string }>> {
  const kb = (metrics.htmlBytes / 1024).toFixed(1);
  const mobilePsi = pageSpeed?.mobile;
  const desktopPsi = pageSpeed?.desktop;

  return {
    uiux: [
      { label: 'Headings', value: `${metrics.headingCount} total`, hint: `${metrics.h1Count} H1` },
      { label: 'Controls', value: `${metrics.buttonCount} btn / ${metrics.linkCount} links` },
      {
        label: `Tap Targets (≥${rendered?.tapTargetThresholdPx ?? TAP_TARGET_MIN_CSS_PX}px approx.)`,
        value: rendered
          ? rendered.totalTapTargets === 0
            ? 'N/A'
            : `${rendered.totalTapTargets - rendered.smallTapTargets}/${rendered.totalTapTargets} OK`
          : metrics.hasViewport
            ? 'Viewport OK'
            : 'No viewport',
      },
      { label: 'Copy Density', value: `${metrics.wordCount} words` },
    ],
    practicality: [
      { label: 'Meta Summary', value: metrics.metaDescription ? 'Present' : 'Missing' },
      { label: 'Form Inputs', value: `${metrics.formInputs} fields` },
      { label: 'Canonical URL', value: metrics.hasCanonical ? 'Set' : 'Not set' },
      { label: 'Social Preview', value: metrics.hasOpenGraph ? 'Configured' : 'Missing' },
    ],
    aesthetics: rendered
      ? [
          { label: 'Font Families', value: `${rendered.fontFamilies.length}`, hint: rendered.fontFamilies.slice(0, 2).join(', ') },
          { label: 'Palette Colors', value: `${rendered.paletteHexCount}` },
          {
            label: '4px Grid Ratio',
            value:
              typeof rendered.spacingOnGridRatio === 'number'
                ? `${Math.round(rendered.spacingOnGridRatio * 100)}%`
                : 'N/A',
          },
          { label: 'Low Contrast', value: `${rendered.lowContrastNodes} nodes` },
        ]
      : [
          { label: 'Heading Skips', value: `${metrics.headingSkips}` },
          { label: 'DOM Depth', value: `${metrics.maxDomDepth} levels` },
          { label: 'Images', value: `${metrics.imageCount} tags` },
          { label: 'Stylesheets', value: `${metrics.stylesheetCount} ext / ${metrics.inlineStyleBlocks} inline` },
        ],
    performance: mobilePsi
      ? [
          { label: 'Lighthouse Mobile', value: `${mobilePsi.performanceScore}/100` },
          { label: 'Mobile LCP', value: `${(mobilePsi.lcpMs / 1000).toFixed(2)}s` },
          { label: 'Mobile CLS', value: mobilePsi.cls.toFixed(3) },
          {
            label: desktopPsi ? 'Desktop Score' : mobilePsi.metricType,
            value: desktopPsi ? `${desktopPsi.performanceScore}/100` : `${mobilePsi.inpOrTbtMs}ms`,
          },
        ]
      : [
          { label: 'HTML Size (est.)', value: `${kb} KB` },
          { label: 'DOM Nodes', value: `${metrics.domNodes}` },
          { label: 'Scripts', value: `${metrics.externalScripts} ext / ${metrics.scriptCount} total` },
          {
            label: 'Lazy Images',
            value:
              metrics.imageCount > 0 ? `${metrics.imagesLazyLoaded}/${metrics.imageCount}` : 'N/A',
          },
        ],
    accessibility: [
      { label: 'HTML Lang', value: metrics.lang || 'Missing' },
      {
        label: 'axe Violations',
        value: Array.isArray(axeViolations) ? `${axeViolations.length}` : 'Pending',
      },
      {
        label: 'Missing Alt',
        value:
          metrics.imageCount > 0 ? `${metrics.imagesMissingAlt}/${metrics.imageCount}` : '0',
      },
      {
        label: 'Unlabeled Inputs',
        value: metrics.formInputs > 0 ? `${metrics.inputsMissingLabel}` : '0',
      },
    ],
  };
}

export async function runWebsiteAuditWithGemini(params: {
  inputMode: InputMode;
  targetUrl?: string;
  title?: string;
  metrics: ExtractedPageMetrics;
  htmlSnippet: string;
  pageSpeed?: PageSpeedMetrics;
  axeViolations?: AxeViolation[];
  renderedMetrics?: RenderedStyleMetrics;
  webMatches?: WebPassageMatch[];
  searchProvider?: 'google-cse' | 'brave' | 'tavily' | 'serper' | 'none';
  source?: 'web' | 'extension' | 'batch';
  geminiTimeoutMs?: number;
}): Promise<AuditRecord> {
  const {
    inputMode,
    targetUrl,
    metrics,
    htmlSnippet,
    pageSpeed,
    axeViolations,
    renderedMetrics,
    webMatches = [],
    searchProvider = 'none',
    source = 'web',
    geminiTimeoutMs,
  } = params;

  const maxWebSimilarityPct = webMatches.reduce(
    (max, match) => Math.max(max, match.similarityPct),
    0,
  );

  // Compute every score deterministically in code BEFORE invoking Gemini.
  const scoreBundle = computeAllDeterministicScores({
    metrics,
    pageSpeed,
    axeViolations,
    renderedMetrics,
    maxWebSimilarityPct,
  });

  const systemInstruction = `You are PageLens, a candid senior product designer, web performance engineer, accessibility auditor, and editorial writing-style reviewer.
IMPORTANT: All numeric scores have already been computed deterministically by code. Do NOT invent or output numeric scores. Keep commentary crisp and concise.
Your role is strictly to write:
1. A crisp verdictTitle and 1-2 sentence executiveSummary grounded in the supplied measured data.
2. 3-5 actionable quickWins strings.
3. For each pillar (uiux, practicality, aesthetics, performance, accessibility): a 1-sentence summary and 2-3 findings (status: pass/warn/fail) citing ONLY real facts provided below. If a pillar is marked N/A, briefly note that its checks were not applicable.
4. For writing style signals (originality): a concise summary describing sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap. Never claim who or what wrote the text. Include 3-5 representative sentences copied VERBATIM from VISIBLE TEXT EXCERPT. Never paraphrase or invent sentences — any quote not found verbatim in the source text will be automatically dropped.`;

  const axeSummary = axeViolations?.length
    ? axeViolations
        .slice(0, 6)
        .map(
          (v) =>
            `- [${v.impact}] ${v.id} (${v.wcagTags.join(', ')}): ${v.help} | selector: ${v.selectors[0] || 'n/a'}`,
        )
        .join('\n')
    : 'none detected';

  const psiSummary =
    pageSpeed?.source === 'pagespeed'
      ? `Source: Google PageSpeed Insights\nMobile: score=${pageSpeed.mobile?.performanceScore ?? 'n/a'}, LCP=${pageSpeed.mobile?.lcpMs ?? 'n/a'}ms, CLS=${pageSpeed.mobile?.cls ?? 'n/a'}, ${pageSpeed.mobile?.metricType ?? 'TBT'}=${pageSpeed.mobile?.inpOrTbtMs ?? 'n/a'}ms, FCP=${pageSpeed.mobile?.fcpMs ?? 'n/a'}ms\nDesktop: score=${pageSpeed.desktop?.performanceScore ?? 'n/a'}, LCP=${pageSpeed.desktop?.lcpMs ?? 'n/a'}ms, CLS=${pageSpeed.desktop?.cls ?? 'n/a'}`
      : `Source: estimated fallback (${pageSpeed?.note || 'PageSpeed unavailable'})`;

  const tapThreshold = renderedMetrics?.tapTargetThresholdPx ?? TAP_TARGET_MIN_CSS_PX;
  const renderedSummary = renderedMetrics
    ? `Fonts (${renderedMetrics.fontFamilies.length}): ${renderedMetrics.fontFamilies.slice(0, 5).join(', ')}\nPalette colors sampled: ${renderedMetrics.paletteHexCount}\n4px spacing grid ratio: ${renderedMetrics.spacingOnGridRatio ?? 'n/a'}\nTap targets under ${tapThreshold}x${tapThreshold}px (${TAP_TARGET_APPROXIMATION_NOTE}): ${renderedMetrics.smallTapTargets}/${renderedMetrics.totalTapTargets}\nLow contrast nodes: ${renderedMetrics.lowContrastNodes}`
    : 'Not captured (standard HTML fetch)';

  const webMatchesSummary = webMatches.length
    ? webMatches
        .slice(0, 4)
        .map((m) => `- ${m.similarityPct}% overlap with ${m.matchedUrl}: "${m.snippet.slice(0, 120)}"`)
        .join('\n')
    : searchProvider === 'none'
      ? 'Web search not configured'
      : 'No high-overlap external web matches found';

  const formatScoreLine = (s: number | null) => (s === null ? 'N/A' : `${s}/100`);

  const userPayload = `AUDIT MODE: ${inputMode}
TARGET: ${targetUrl || params.title || metrics.title}
SCORING VERSION: ${SCORING_VERSION}

DETERMINISTIC RUBRIC RESULTS (DO NOT OVERRIDE):
- Overall: ${scoreBundle.overallScore === null ? 'N/A' : `${scoreBundle.overallScore}/100`} (${scoreBundle.overallGrade})
- UI/UX: ${formatScoreLine(scoreBundle.pillars.uiux.score)} [${scoreBundle.pillars.uiux.source}]
- Practicality: ${formatScoreLine(scoreBundle.pillars.practicality.score)} [${scoreBundle.pillars.practicality.source}]
- Aesthetics: ${formatScoreLine(scoreBundle.pillars.aesthetics.score)} [${scoreBundle.pillars.aesthetics.source}]
- Performance: ${formatScoreLine(scoreBundle.pillars.performance.score)} [${scoreBundle.pillars.performance.source}]
- Accessibility: ${formatScoreLine(scoreBundle.pillars.accessibility.score)} [${scoreBundle.pillars.accessibility.source}]
- Writing Style Signal Score: ${scoreBundle.originalityScore === null ? 'Insufficient text (<30 words)' : `${scoreBundle.originalityScore}/100`}

MEASURED DOM METRICS:
- Title: ${metrics.title}
- Meta Description: ${metrics.metaDescription || '(missing)'}
- HTML Lang: ${metrics.lang || '(missing)'}
- Viewport Meta: ${metrics.hasViewport}
- Canonical: ${metrics.hasCanonical}
- OpenGraph Tags: ${metrics.hasOpenGraph}
- HTML Size: ${metrics.htmlBytes} bytes (${(metrics.htmlBytes / 1024).toFixed(1)} KB)
- DOM Nodes: ${metrics.domNodes}, Max Depth: ${metrics.maxDomDepth}
- Scripts: ${metrics.scriptCount} total (${metrics.externalScripts} external)
- Stylesheets: ${metrics.stylesheetCount} external, ${metrics.inlineStyleBlocks} inline <style> blocks
- Images: ${metrics.imageCount} total, ${metrics.imagesMissingAlt} missing alt, ${metrics.imagesLazyLoaded} lazy-loaded
- Headings: ${metrics.headingCount} total, ${metrics.h1Count} H1 tags, ${metrics.headingSkips} hierarchy skips
- Semantic Landmarks: ${metrics.landmarks.length ? metrics.landmarks.join(', ') : 'none'}
- Form Inputs: ${metrics.formInputs} total, ${metrics.inputsMissingLabel} missing labels
- Empty Links/Buttons: ${metrics.emptyInteractiveCount}
- Skip Link Present: ${metrics.hasSkipLink}
- ARIA/Role Attributes: ${metrics.ariaAttributeCount}
- Word Count: ${metrics.wordCount}
- Avg Sentence Length: ${metrics.avgSentenceLength} words
- Sentence Variety (Burstiness): ${metrics.burstinessRatio}/100
- Vocabulary Variety (MATTR-100): ${metrics.lexicalDiversity}%
- Stock Phrases Matched: ${metrics.clicheHits.length ? metrics.clicheHits.join(', ') : 'none'}
- Repeated Phrases (3-grams): ${metrics.repeatedPhrases.length ? metrics.repeatedPhrases.join(', ') : 'none'}

PAGESPEED / CWV:
${psiSummary}

RENDERED EXTENSION METRICS:
${renderedSummary}

AXE-CORE VIOLATIONS:
${axeSummary}

WEB PASSAGE MATCHES:
${webMatchesSummary}

HEADINGS SAMPLE:
${metrics.headingsSample.length ? metrics.headingsSample.slice(0, 8).join('\n') : '(no headings found)'}

VISIBLE TEXT EXCERPT (up to 4,500 chars):
${redactSensitiveText(metrics.extractedText).slice(0, 4_500) || '(little or no visible text)'}

HTML STRUCTURE EXCERPT (up to 3,500 chars):
${redactSensitiveHtml(htmlSnippet).slice(0, 3_500)}`;

  const fallbackCommentary = buildDeterministicFallbackAuditCommentary(scoreBundle, metrics);

  let aiResult: Partial<RawAuditResponse>;
  let commentarySource: CommentarySource = 'gemini';
  try {
    aiResult = await createJsonInteraction<RawAuditResponse>({
      systemInstruction,
      input: userPayload,
      schema: WEBSITE_AUDIT_SCHEMA,
      thinkingLevel: 'minimal',
      timeoutMs: geminiTimeoutMs,
    });
  } catch (err) {
    console.warn(
      '[gemini] Falling back to deterministic audit commentary:',
      err instanceof Error ? scrubSensitiveErrorText(err.message) : 'upstream failure',
    );
    aiResult = fallbackCommentary;
    commentarySource = 'fallback';
  }

  const metricMap = buildPillarMetricsMap(metrics, pageSpeed, axeViolations, renderedMetrics);
  const pillarIds: PillarId[] = [
    'uiux',
    'practicality',
    'aesthetics',
    'performance',
    'accessibility',
  ];

  const pillars = {} as Record<PillarId, PillarResult>;

  for (const id of pillarIds) {
    const det = scoreBundle.pillars[id];
    const commentary =
      det.score === null
        ? fallbackCommentary.pillars[id]
        : (aiResult.pillars?.[id] ?? fallbackCommentary.pillars[id]);
    const rawFindings =
      Array.isArray(commentary?.findings) && commentary.findings.length > 0
        ? commentary.findings
        : fallbackCommentary.pillars[id].findings;
    const normalizedBaseFindings = rawFindings
      .filter((f): f is NonNullable<typeof f> => Boolean(f && typeof f === 'object'))
      .slice(0, 5)
      .map((f, idx) => ({
        id: `${id}-${idx}`,
        title: typeof f.title === 'string' && f.title.trim() ? f.title.trim() : det.name,
        status: (f.status === 'pass' ||
        f.status === 'warn' ||
        f.status === 'fail' ||
        f.status === 'not-applicable'
          ? f.status
          : 'warn') as FindingStatus,
        detail: typeof f.detail === 'string' && f.detail.trim() ? f.detail.trim() : det.calculationNote,
        fix:
          typeof f.fix === 'string' && f.fix.trim()
            ? f.fix.trim()
            : 'Review pillar checks for remediation details.',
      }));

    const baseFindings =
      normalizedBaseFindings.length > 0
        ? normalizedBaseFindings
        : fallbackCommentary.pillars[id].findings.map((f, idx) => ({
            id: `${id}-fb-${idx}`,
            title: f.title,
            status: f.status,
            detail: f.detail,
            fix: f.fix,
          }));

    // For accessibility, append real axe-core violations directly so rule IDs, WCAG tags, and selectors are always accurate.
    const axeFindings =
      id === 'accessibility' && axeViolations?.length
        ? axeViolations.slice(0, 8).map((v) => ({
            id: `axe-${v.id}`,
            ruleId: v.id,
            wcagTags: v.wcagTags,
            selector: v.selectors[0],
            title: `${v.help} (${v.id})`,
            status: (v.impact === 'critical' || v.impact === 'serious' ? 'fail' : 'warn') as
              | 'fail'
              | 'warn',
            detail: `${v.description} [${v.wcagTags.join(', ')}]${v.selectors.length ? ` — ${v.selectors.slice(0, 2).join(', ')}` : ''}`,
            fix: v.fix,
          }))
        : [];

    pillars[id] = {
      id,
      name: det.name,
      shortName: det.shortName,
      score: det.score,
      grade: det.grade,
      summary:
        typeof commentary?.summary === 'string' && commentary.summary.trim()
          ? commentary.summary.trim()
          : fallbackCommentary.pillars[id].summary,
      checks: det.checks,
      calculationNote: det.calculationNote,
      source: det.source,
      metrics: metricMap[id],
      findings: [...axeFindings, ...baseFindings].slice(0, 10),
    };
  }

  const rawSentences =
    Array.isArray(aiResult.originality?.sentences) && aiResult.originality.sentences.length > 0
      ? aiResult.originality.sentences
      : fallbackCommentary.originality.sentences;

  const toCandidateSentences = (
    items: RawAuditResponse['originality']['sentences'],
    prefix: string,
  ): SentenceAnalysis[] =>
    items
      .filter((s): s is NonNullable<typeof s> => Boolean(s && typeof s === 'object' && typeof s.text === 'string'))
      .slice(0, 12)
      .map((s, idx) => ({
        id: `${prefix}-${idx}`,
        text: s.text,
        flag:
          s.flag === 'original' ||
          s.flag === 'generic' ||
          s.flag === 'ai-pattern' ||
          s.flag === 'boilerplate'
            ? s.flag
            : 'generic',
        confidence: certaintyToDeterministicConfidence(s.certainty),
        reason: typeof s.reason === 'string' ? s.reason : '',
        rewrite: typeof s.rewrite === 'string' ? s.rewrite : '',
      }));

  const primaryVerification = verifySentencesAgainstSource(
    toCandidateSentences(rawSentences, 'orig-s'),
    metrics.extractedText,
  );
  let verifiedSentences = primaryVerification.verified;
  const droppedCount = primaryVerification.droppedCount;

  // Backfill with verbatim deterministic source sentences if AI quotes were dropped or omitted
  if (verifiedSentences.length === 0 && fallbackCommentary.originality.sentences.length > 0) {
    verifiedSentences = verifySentencesAgainstSource(
      toCandidateSentences(fallbackCommentary.originality.sentences, 'orig-fb'),
      metrics.extractedText,
    ).verified;
  }

  const createdAt = new Date().toISOString();
  const auditId = crypto.randomUUID();
  const verdict = verdictFromOriginalityScore(
    scoreBundle.originalityScore,
    metrics.clicheHits.length,
  );

  const originality: OriginalityReport = {
    id: crypto.randomUUID(),
    createdAt,
    sourceLabel: params.title || metrics.title || targetUrl || 'Scanned Page',
    sourceUrl: targetUrl,
    wordCount: metrics.wordCount,
    originalityScore: scoreBundle.originalityScore,
    verdict,
    summary:
      aiResult.originality?.summary ||
      fallbackCommentary.originality.summary,
    writingStyleNote: WRITING_STYLE_NOTE,
    burstinessScore: metrics.burstinessRatio,
    lexicalDiversity: metrics.lexicalDiversity,
    lexicalDiversityMethod: 'MATTR-100',
    repeatedPhraseCount: metrics.repeatedPhrases.length,
    clicheHits: metrics.clicheHits,
    webMatches,
    searchProvider,
    droppedUnverifiedSentences: droppedCount,
    disclaimer: ORIGINALITY_DISCLAIMER,
    commentarySource,
    signals: buildWritingStyleSignals({
      wordCount: metrics.wordCount,
      burstinessRatio: metrics.burstinessRatio,
      lexicalDiversity: metrics.lexicalDiversity,
      clicheHits: metrics.clicheHits,
      repeatedPhrases: metrics.repeatedPhrases,
      webMatches,
      searchProvider,
    }),
    sentences: verifiedSentences,
    rawTextPreview: metrics.extractedText.slice(0, 1400),
  };

  const { extractedText: _omit, ...pageMetrics } = metrics;
  void _omit;

  const aiQuickWins = Array.isArray(aiResult.quickWins)
    ? aiResult.quickWins
        .filter((q): q is string => typeof q === 'string' && Boolean(q.trim()))
        .map((q) => q.trim())
        .slice(0, 5)
    : [];
  const quickWins = aiQuickWins.length > 0 ? aiQuickWins : fallbackCommentary.quickWins;

  return {
    id: auditId,
    type: 'full',
    status: 'complete',
    scoringVersion: SCORING_VERSION,
    commentarySource,
    createdAt,
    inputMode,
    targetUrl,
    title: params.title || metrics.title || targetUrl || 'Untitled Page',
    overallScore: scoreBundle.overallScore,
    overallGrade: scoreBundle.overallGrade,
    verdictTitle:
      typeof aiResult.verdictTitle === 'string' && aiResult.verdictTitle.trim()
        ? aiResult.verdictTitle.trim()
        : fallbackCommentary.verdictTitle,
    executiveSummary:
      typeof aiResult.executiveSummary === 'string' && aiResult.executiveSummary.trim()
        ? aiResult.executiveSummary.trim()
        : fallbackCommentary.executiveSummary,
    quickWins,
    pillars,
    originality,
    pageMetrics,
    pageSpeed,
    axeViolations,
    renderedMetrics,
    source,
  };
}

export async function runPlagiarismAuditWithGemini(params: {
  text: string;
  sourceLabel?: string;
  sourceUrl?: string;
  stats: {
    wordCount: number;
    avgSentenceLength: number;
    burstinessRatio: number;
    lexicalDiversity: number;
    lexicalDiversityMethod: 'MATTR-100';
    clicheHits: string[];
    repeatedPhrases: string[];
    sentences: string[];
  };
  webMatches?: WebPassageMatch[];
  searchProvider?: 'google-cse' | 'brave' | 'tavily' | 'serper' | 'none';
  geminiTimeoutMs?: number;
}): Promise<OriginalityReport> {
  const { text, stats, webMatches = [], searchProvider = 'none', geminiTimeoutMs } = params;

  const maxWebSimilarityPct = webMatches.reduce(
    (max, match) => Math.max(max, match.similarityPct),
    0,
  );

  const { originalityScore } = computeDeterministicOriginalityScore({
    wordCount: stats.wordCount,
    burstinessRatio: stats.burstinessRatio,
    mattrLexicalDiversity: stats.lexicalDiversity,
    clicheCount: stats.clicheHits.length,
    repeatedPhraseCount: stats.repeatedPhrases.length,
    maxWebSimilarityPct,
  });

  const verdict = verdictFromOriginalityScore(originalityScore, stats.clicheHits.length);

  const systemInstruction = `You are PageLens Writing Style Reviewer, a careful editorial analyst.
IMPORTANT: The writing style score has already been computed deterministically in code. Do NOT output numeric scores or verdicts.
Rules:
- Describe writing style signals only: sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap.
- NEVER state or imply who or what wrote the text (these describe writing style and cannot tell authorship).
- Quote 4-10 sentences VERBATIM from TEXT TO INSPECT. Any sentence not found verbatim in the source text will be automatically dropped.
- For each sentence, assign flag ('original', 'generic', 'ai-pattern', or 'boilerplate'), certainty ('low', 'medium', or 'high' — never a number), a short evidence-based reason, and a clearer, specific rewrite suggestion.
- Provide 4-5 concise signal observations covering sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap.`;

  const userPayload = `SOURCE: ${params.sourceLabel || 'Pasted Copy'}
DETERMINISTIC WRITING STYLE SCORE: ${originalityScore === null ? 'Insufficient text (<30 words)' : `${originalityScore}/100`} (label: ${verdict})
MEASURED WRITING STYLE SIGNALS:
- Word count: ${stats.wordCount}
- Average sentence length: ${stats.avgSentenceLength} words
- Sentence variety (burstiness): ${stats.burstinessRatio}/100
- Vocabulary variety (MATTR-100): ${stats.lexicalDiversity}%
- Stock phrases matched: ${stats.clicheHits.length ? stats.clicheHits.join(', ') : 'none'}
- Repeated phrases (3-grams): ${stats.repeatedPhrases.length ? stats.repeatedPhrases.join(', ') : 'none'}
- Web overlap: ${
    webMatches.length
      ? webMatches.map((m) => `${m.similarityPct}% (${m.matchedUrl})`).join(', ')
      : searchProvider === 'none'
        ? 'web search not configured'
        : 'none'
  }

TEXT TO INSPECT:
${redactSensitiveText(text).slice(0, 6_000)}`;

  const fallbackPlag = buildDeterministicFallbackPlagiarismCommentary({
    originalityScore,
    verdict,
    sourceText: text,
    stats,
    webMatches,
    searchProvider,
  });

  let aiResult: Partial<RawPlagiarismResponse>;
  let commentarySource: CommentarySource = 'gemini';
  try {
    aiResult = await createJsonInteraction<RawPlagiarismResponse>({
      systemInstruction,
      input: userPayload,
      schema: PLAGIARISM_SCHEMA,
      thinkingLevel: 'minimal',
      timeoutMs: geminiTimeoutMs,
    });
  } catch (err) {
    console.warn(
      '[gemini] Falling back to deterministic writing style commentary:',
      err instanceof Error ? scrubSensitiveErrorText(err.message) : 'upstream failure',
    );
    aiResult = fallbackPlag;
    commentarySource = 'fallback';
  }

  const rawSentences =
    Array.isArray(aiResult.sentences) && aiResult.sentences.length > 0
      ? aiResult.sentences
      : fallbackPlag.sentences;

  const toCandidates = (
    items: RawPlagiarismResponse['sentences'],
    prefix: string,
  ): SentenceAnalysis[] =>
    items
      .filter((s): s is NonNullable<typeof s> => Boolean(s && typeof s === 'object' && typeof s.text === 'string'))
      .slice(0, 16)
      .map((s, idx) => ({
        id: `${prefix}-${idx}`,
        text: s.text,
        flag:
          s.flag === 'original' ||
          s.flag === 'generic' ||
          s.flag === 'ai-pattern' ||
          s.flag === 'boilerplate'
            ? s.flag
            : 'generic',
        confidence: certaintyToDeterministicConfidence(s.certainty),
        reason: typeof s.reason === 'string' ? s.reason : '',
        rewrite: typeof s.rewrite === 'string' ? s.rewrite : '',
      }));

  const primaryVerification = verifySentencesAgainstSource(
    toCandidates(rawSentences, 'plag-s'),
    text,
  );
  let verifiedSentences = primaryVerification.verified;
  const droppedCount = primaryVerification.droppedCount;

  if (verifiedSentences.length === 0 && fallbackPlag.sentences.length > 0) {
    verifiedSentences = verifySentencesAgainstSource(
      toCandidates(fallbackPlag.sentences, 'plag-fb'),
      text,
    ).verified;
  }

  const aiSignals = Array.isArray(aiResult.signals)
    ? aiResult.signals
        .filter((sig): sig is NonNullable<typeof sig> => Boolean(sig && typeof sig === 'object'))
        .slice(0, 5)
        .map((sig) => ({
          label: typeof sig.label === 'string' && sig.label.trim() ? sig.label.trim() : 'Signal',
          value: typeof sig.value === 'string' && sig.value.trim() ? sig.value.trim() : '—',
          interpretation: typeof sig.interpretation === 'string' ? sig.interpretation : '',
        }))
    : [];
  const safeSignals =
    commentarySource === 'gemini' && aiSignals.length >= 4 ? aiSignals : fallbackPlag.signals;

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    sourceLabel: params.sourceLabel?.trim() || 'Pasted Copy',
    sourceUrl: params.sourceUrl,
    wordCount: stats.wordCount,
    originalityScore,
    verdict,
    summary:
      typeof aiResult.summary === 'string' && aiResult.summary.trim()
        ? aiResult.summary.trim()
        : fallbackPlag.summary,
    writingStyleNote: WRITING_STYLE_NOTE,
    burstinessScore: stats.burstinessRatio,
    lexicalDiversity: stats.lexicalDiversity,
    lexicalDiversityMethod: 'MATTR-100',
    repeatedPhraseCount: stats.repeatedPhrases.length,
    clicheHits: stats.clicheHits,
    webMatches,
    searchProvider,
    droppedUnverifiedSentences: droppedCount,
    disclaimer: ORIGINALITY_DISCLAIMER,
    commentarySource,
    signals: safeSignals,
    sentences: verifiedSentences,
    rawTextPreview: text.slice(0, 1800),
  };
}
