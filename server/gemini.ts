import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import type {
  AuditRecord,
  ExtractedPageMetrics,
  InputMode,
  OriginalityReport,
  OriginalityVerdict,
  PillarId,
  PillarResult,
  SentenceAnalysis,
  SpanFlag,
} from '../src/types/audit.ts';
import { scoreToGrade } from '../src/types/audit.ts';

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Check your Settings > Secrets panel and try again.',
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

async function createJsonInteraction<T>(opts: {
  systemInstruction: string;
  input: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
}): Promise<T> {
  const ai = getGeminiClient();
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: opts.systemInstruction,
        input: opts.input,
        store: false,
        generation_config: {
          thinking_level: opts.thinkingLevel ?? 'minimal',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: opts.schema,
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw new Error('The AI grader returned an empty response. Please try again.');
      }
      return JSON.parse(raw) as T;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('ECONNRESET') ||
        msg.includes('fetch failed');
      if (attempt === 0 && isTransient) {
        await new Promise((r) => setTimeout(r, 650));
        continue;
      }
      throw formatGeminiError(err);
    }
  }

  throw formatGeminiError(lastError);
}

function formatGeminiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : 'Unexpected grading error.';
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return new Error(
      'The Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
    );
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return new Error(
      'Rate limit reached on the AI grading service. Wait a moment and run your scan again.',
    );
  }
  return new Error(raw);
}

function clampScore(value: unknown, fallback = 65): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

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

const PILLAR_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer' },
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: PILLAR_FINDING_SCHEMA,
    },
  },
  required: ['score', 'summary', 'findings'],
};

const WEBSITE_AUDIT_SCHEMA = {
  type: 'object',
  properties: {
    verdictTitle: { type: 'string' },
    executiveSummary: { type: 'string' },
    quickWins: { type: 'array', items: { type: 'string' } },
    pillars: {
      type: 'object',
      properties: {
        uiux: PILLAR_SCHEMA,
        practicality: PILLAR_SCHEMA,
        aesthetics: PILLAR_SCHEMA,
        performance: PILLAR_SCHEMA,
        accessibility: PILLAR_SCHEMA,
      },
      required: ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'],
    },
    originality: {
      type: 'object',
      properties: {
        originalityScore: { type: 'integer' },
        aiProbability: { type: 'integer' },
        verdict: {
          type: 'string',
          enum: [
            'Likely Human',
            'Mostly Human',
            'Mixed / Assisted',
            'Likely AI',
            'Template-Heavy',
          ],
        },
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
              confidence: { type: 'integer' },
              reason: { type: 'string' },
              rewrite: { type: 'string' },
            },
            required: ['text', 'flag', 'confidence', 'reason', 'rewrite'],
          },
        },
      },
      required: ['originalityScore', 'aiProbability', 'verdict', 'summary', 'sentences'],
    },
  },
  required: ['verdictTitle', 'executiveSummary', 'quickWins', 'pillars', 'originality'],
};

const PLAGIARISM_SCHEMA = {
  type: 'object',
  properties: {
    originalityScore: { type: 'integer' },
    aiProbability: { type: 'integer' },
    verdict: {
      type: 'string',
      enum: [
        'Likely Human',
        'Mostly Human',
        'Mixed / Assisted',
        'Likely AI',
        'Template-Heavy',
      ],
    },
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
          confidence: { type: 'integer' },
          reason: { type: 'string' },
          rewrite: { type: 'string' },
        },
        required: ['text', 'flag', 'confidence', 'reason', 'rewrite'],
      },
    },
  },
  required: ['originalityScore', 'aiProbability', 'verdict', 'summary', 'signals', 'sentences'],
};

interface RawAuditResponse {
  verdictTitle: string;
  executiveSummary: string;
  quickWins: string[];
  pillars: Record<
    PillarId,
    {
      score: number;
      summary: string;
      findings: Array<{
        title: string;
        status: 'pass' | 'warn' | 'fail';
        detail: string;
        fix: string;
      }>;
    }
  >;
  originality: {
    originalityScore: number;
    aiProbability: number;
    verdict: OriginalityVerdict;
    summary: string;
    sentences: Array<{
      text: string;
      flag: SpanFlag;
      confidence: number;
      reason: string;
      rewrite: string;
    }>;
  };
}

interface RawPlagiarismResponse {
  originalityScore: number;
  aiProbability: number;
  verdict: OriginalityVerdict;
  summary: string;
  signals: Array<{
    label: string;
    value: string;
    interpretation: string;
  }>;
  sentences: Array<{
    text: string;
    flag: SpanFlag;
    confidence: number;
    reason: string;
    rewrite: string;
  }>;
}

function buildPillarMetricsMap(
  metrics: ExtractedPageMetrics,
): Record<PillarId, Array<{ label: string; value: string; hint?: string }>> {
  const kb = (metrics.htmlBytes / 1024).toFixed(1);
  return {
    uiux: [
      { label: 'Headings', value: `${metrics.headingCount} total`, hint: `${metrics.h1Count} H1 tags` },
      { label: 'Controls', value: `${metrics.buttonCount} btn / ${metrics.linkCount} links` },
      { label: 'Viewport Meta', value: metrics.hasViewport ? 'Present' : 'Missing' },
      { label: 'Copy Density', value: `${metrics.wordCount} words` },
    ],
    practicality: [
      { label: 'Meta Summary', value: metrics.metaDescription ? 'Present' : 'Missing' },
      { label: 'Form Inputs', value: `${metrics.formInputs} fields` },
      { label: 'Canonical URL', value: metrics.hasCanonical ? 'Set' : 'Not set' },
      { label: 'Social Preview', value: metrics.hasOpenGraph ? 'Configured' : 'Missing' },
    ],
    aesthetics: [
      { label: 'Heading Skips', value: `${metrics.headingSkips}` },
      { label: 'DOM Depth', value: `${metrics.maxDomDepth} levels` },
      { label: 'Images', value: `${metrics.imageCount} tags` },
      { label: 'Stylesheets', value: `${metrics.stylesheetCount} ext / ${metrics.inlineStyleBlocks} inline` },
    ],
    performance: [
      { label: 'HTML Size', value: `${kb} KB` },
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
        label: 'Missing Alt',
        value:
          metrics.imageCount > 0 ? `${metrics.imagesMissingAlt}/${metrics.imageCount}` : '0',
      },
      {
        label: 'Unlabeled Inputs',
        value: metrics.formInputs > 0 ? `${metrics.inputsMissingLabel}` : '0',
      },
      { label: 'Landmarks', value: metrics.landmarks.length > 0 ? metrics.landmarks.join(', ') : 'None' },
    ],
  };
}

export async function runWebsiteAuditWithGemini(params: {
  inputMode: InputMode;
  targetUrl?: string;
  title?: string;
  metrics: ExtractedPageMetrics;
  htmlSnippet: string;
}): Promise<AuditRecord> {
  const { inputMode, targetUrl, metrics, htmlSnippet } = params;

  const systemInstruction = `You are PageLens, a sharp, candid senior product designer, web performance engineer, accessibility auditor, and editorial originality reviewer.
You evaluate real web pages and copy strictly from the supplied HTML metrics, heading structure, and visible text.
Rules:
- Score honestly on a realistic 0-100 scale. Do not inflate mediocre pages; genuinely crafted pages score 80-95, average pages 60-78, weak/cluttered/AI-slop pages 30-59.
- Never invent telemetry numbers not present in the input. Cite real facts provided (missing alt tags, HTML size, H1 count, burstiness, cliche phrases, copy specificity).
- Keep summaries crisp (1 sentence each) and practical—no corporate filler or buzzwords.
- Give 2-3 concrete findings per pillar (mix of pass, warn, and fail matching the actual page facts) with short one-line fix guidance.
- In originality.sentences, evaluate 3-6 representative sentences taken directly from the visible page text. Flag generic/AI-sounding/boilerplate phrasing candidly and provide punchy human-voiced rewrites.
- Keep output compact and well-structured JSON matching the schema.`;

  const isSpaShell =
    inputMode === 'url' &&
    metrics.wordCount < 15 &&
    /<div[^>]+id=["'](root|app|__next|__nuxt)["']/i.test(htmlSnippet);

  const spaNote = isSpaShell
    ? '\nNOTE: This URL returned a client-rendered SPA shell (<div id="root"></div>) with almost no server-rendered HTML text. Grade honestly based ONLY on the observable <head> tags, title, meta tags, fonts, stylesheets, scripts, and viewport. Mention that installing the PageLens Chrome Extension captures the full JS-rendered DOM automatically from the browser tab.'
    : '';

  const userPayload = `AUDIT MODE: ${inputMode}${spaNote}
TARGET: ${targetUrl || params.title || metrics.title}
MEASURED METRICS:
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
- Burstiness Score (0-100, higher = varied human cadence): ${metrics.burstinessRatio}
- Lexical Diversity: ${metrics.lexicalDiversity}%
- AI Cliche Hits: ${metrics.clicheHits.length ? metrics.clicheHits.join(', ') : 'none'}
- Repeated 3-grams: ${metrics.repeatedPhrases.length ? metrics.repeatedPhrases.join(', ') : 'none'}

HEADINGS SAMPLE:
${metrics.headingsSample.length ? metrics.headingsSample.join('\n') : '(no headings found)'}

VISIBLE TEXT EXCERPT:
${metrics.extractedText.slice(0, 4800) || '(little or no visible text — client-rendered SPA shell)'}

HTML STRUCTURE EXCERPT:
${htmlSnippet.slice(0, 2600)}`;

  const aiResult = await createJsonInteraction<RawAuditResponse>({
    systemInstruction,
    input: userPayload,
    schema: WEBSITE_AUDIT_SCHEMA,
    thinkingLevel: 'minimal',
  });

  const metricMap = buildPillarMetricsMap(metrics);
  const pillarMeta: Array<{ id: PillarId; name: string; shortName: string }> = [
    { id: 'uiux', name: 'UI / UX Clarity', shortName: 'UI/UX' },
    { id: 'practicality', name: 'Practicality', shortName: 'Practicality' },
    { id: 'aesthetics', name: 'Aesthetics', shortName: 'Aesthetics' },
    { id: 'performance', name: 'Performance', shortName: 'Performance' },
    { id: 'accessibility', name: 'Accessibility', shortName: 'Accessibility' },
  ];

  const pillars = {} as Record<PillarId, PillarResult>;
  let weightedSum = 0;

  for (const meta of pillarMeta) {
    const rawPillar = aiResult.pillars[meta.id];
    const score = clampScore(rawPillar?.score, 62);
    weightedSum += score;
    pillars[meta.id] = {
      id: meta.id,
      name: meta.name,
      shortName: meta.shortName,
      score,
      grade: scoreToGrade(score),
      summary: rawPillar?.summary || 'Measured from page structure and visible copy.',
      metrics: metricMap[meta.id],
      findings: (rawPillar?.findings || []).slice(0, 6).map((f, idx) => ({
        id: `${meta.id}-${idx}`,
        title: f.title,
        status: f.status === 'pass' || f.status === 'warn' || f.status === 'fail' ? f.status : 'warn',
        detail: f.detail,
        fix: f.fix,
      })),
    };
  }

  const originalityScore = clampScore(aiResult.originality?.originalityScore, 70);
  const aiProbability = clampScore(aiResult.originality?.aiProbability, 100 - originalityScore);
  // Overall composite weights the 5 core website pillars cleanly (20% each)
  const overallScore = Math.round(weightedSum / 5);

  const createdAt = new Date().toISOString();
  const auditId = crypto.randomUUID();

  const originality: OriginalityReport = {
    id: crypto.randomUUID(),
    createdAt,
    sourceLabel: params.title || metrics.title || targetUrl || 'Scanned Page',
    sourceUrl: targetUrl,
    wordCount: metrics.wordCount,
    originalityScore,
    aiProbability,
    verdict: aiResult.originality?.verdict || 'Mixed / Assisted',
    summary: aiResult.originality?.summary || 'Copy originality assessed from rhythm and phrasing.',
    burstinessScore: metrics.burstinessRatio,
    lexicalDiversity: metrics.lexicalDiversity,
    repeatedPhraseCount: metrics.repeatedPhrases.length,
    clicheHits: metrics.clicheHits,
    signals: [
      {
        label: 'Sentence Burstiness',
        value: `${metrics.burstinessRatio}/100`,
        interpretation:
          metrics.burstinessRatio >= 55
            ? 'Natural variation in sentence rhythm'
            : 'Uniform cadence typical of draft templates',
      },
      {
        label: 'Lexical Diversity',
        value: `${metrics.lexicalDiversity}%`,
        interpretation:
          metrics.lexicalDiversity >= 58
            ? 'Rich, specific vocabulary range'
            : 'Repeated phrasing across paragraphs',
      },
      {
        label: 'AI Cliché Hits',
        value: `${metrics.clicheHits.length}`,
        interpretation:
          metrics.clicheHits.length === 0
            ? 'No high-frequency stock buzzwords found'
            : `Matched: ${metrics.clicheHits.slice(0, 3).join(', ')}`,
      },
    ],
    sentences: (aiResult.originality?.sentences || []).slice(0, 12).map((s, idx): SentenceAnalysis => ({
      id: `orig-s-${idx}`,
      text: s.text,
      flag:
        s.flag === 'original' ||
        s.flag === 'generic' ||
        s.flag === 'ai-pattern' ||
        s.flag === 'boilerplate'
          ? s.flag
          : 'generic',
      confidence: clampScore(s.confidence, 60),
      reason: s.reason,
      rewrite: s.rewrite,
    })),
    rawTextPreview: metrics.extractedText.slice(0, 1400),
  };

  const { extractedText: _omit, ...pageMetrics } = metrics;
  void _omit;

  return {
    id: auditId,
    type: 'full',
    createdAt,
    inputMode,
    targetUrl,
    title: params.title || metrics.title || targetUrl || 'Untitled Page',
    overallScore,
    overallGrade: scoreToGrade(overallScore),
    verdictTitle: aiResult.verdictTitle || 'Solid foundation with room to tighten',
    executiveSummary:
      aiResult.executiveSummary || 'Review the five pillar dials below for targeted improvements.',
    quickWins: (aiResult.quickWins || []).slice(0, 5),
    pillars,
    originality,
    pageMetrics,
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
    clicheHits: string[];
    repeatedPhrases: string[];
    sentences: string[];
  };
}): Promise<OriginalityReport> {
  const { text, stats } = params;

  const systemInstruction = `You are PageLens Originality, a forensic editor and AI-writing detector.
Evaluate the supplied text for originality, boilerplate phrasing, template repetition, and synthetic AI writing patterns.
Rules:
- Be balanced and evidence-driven. Concrete specifics, lived anecdotes, uneven sentence rhythm, and domain voice point toward Likely Human. Buzzwords, symmetric three-part hype lists, vague abstractions, and uniform transitions point toward Likely AI or Template-Heavy.
- Break out 6-14 key sentences directly from the input text. Give each a flag ('original', 'generic', 'ai-pattern', or 'boilerplate'), confidence (0-100), a concise plain-English reason, and a crisp human-voiced rewrite (for 'original' sentences, keep the rewrite minimal or polish lightly).
- Provide 3-4 sharp signal observations grounded in the measured statistics provided.`;

  const userPayload = `SOURCE: ${params.sourceLabel || 'Pasted Copy'}
MEASURED TEXT SIGNALS:
- Word count: ${stats.wordCount}
- Average sentence length: ${stats.avgSentenceLength} words
- Burstiness (0-100, higher = more human rhythm variance): ${stats.burstinessRatio}
- Lexical diversity: ${stats.lexicalDiversity}%
- AI cliché matches: ${stats.clicheHits.length ? stats.clicheHits.join(', ') : 'none'}
- Repeated 3-grams: ${stats.repeatedPhrases.length ? stats.repeatedPhrases.join(', ') : 'none'}

TEXT TO INSPECT:
${text.slice(0, 9000)}`;

  const aiResult = await createJsonInteraction<RawPlagiarismResponse>({
    systemInstruction,
    input: userPayload,
    schema: PLAGIARISM_SCHEMA,
    thinkingLevel: 'minimal',
  });

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    sourceLabel: params.sourceLabel?.trim() || 'Pasted Copy',
    sourceUrl: params.sourceUrl,
    wordCount: stats.wordCount,
    originalityScore: clampScore(aiResult.originalityScore, 65),
    aiProbability: clampScore(aiResult.aiProbability, 35),
    verdict: aiResult.verdict || 'Mixed / Assisted',
    summary: aiResult.summary || 'Originality audit completed.',
    burstinessScore: stats.burstinessRatio,
    lexicalDiversity: stats.lexicalDiversity,
    repeatedPhraseCount: stats.repeatedPhrases.length,
    clicheHits: stats.clicheHits,
    signals: (aiResult.signals || []).slice(0, 5),
    sentences: (aiResult.sentences || []).slice(0, 16).map((s, idx) => ({
      id: `plag-s-${idx}`,
      text: s.text,
      flag:
        s.flag === 'original' ||
        s.flag === 'generic' ||
        s.flag === 'ai-pattern' ||
        s.flag === 'boilerplate'
          ? s.flag
          : 'generic',
      confidence: clampScore(s.confidence, 60),
      reason: s.reason,
      rewrite: s.rewrite,
    })),
    rawTextPreview: text.slice(0, 1800),
  };
}
