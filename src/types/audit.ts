export type InputMode = 'url' | 'html' | 'copy';

export type PillarId =
  | 'uiux'
  | 'practicality'
  | 'aesthetics'
  | 'performance'
  | 'accessibility';

export type FindingStatus = 'pass' | 'warn' | 'fail';

export type LetterGrade =
  | 'A+'
  | 'A'
  | 'A-'
  | 'B+'
  | 'B'
  | 'B-'
  | 'C+'
  | 'C'
  | 'C-'
  | 'D'
  | 'F';

export interface PillarMetric {
  label: string;
  value: string;
  hint?: string;
}

export interface PillarFinding {
  id: string;
  title: string;
  status: FindingStatus;
  detail: string;
  fix: string;
}

export interface PillarResult {
  id: PillarId;
  name: string;
  shortName: string;
  score: number;
  grade: LetterGrade;
  summary: string;
  metrics: PillarMetric[];
  findings: PillarFinding[];
}

export type OriginalityVerdict =
  | 'Likely Human'
  | 'Mostly Human'
  | 'Mixed / Assisted'
  | 'Likely AI'
  | 'Template-Heavy';

export type SpanFlag = 'original' | 'generic' | 'ai-pattern' | 'boilerplate';

export interface SentenceAnalysis {
  id: string;
  text: string;
  flag: SpanFlag;
  confidence: number;
  reason: string;
  rewrite: string;
}

export interface OriginalityReport {
  id: string;
  createdAt: string;
  sourceLabel: string;
  sourceUrl?: string;
  wordCount: number;
  originalityScore: number;
  aiProbability: number;
  verdict: OriginalityVerdict;
  summary: string;
  burstinessScore: number;
  lexicalDiversity: number;
  repeatedPhraseCount: number;
  clicheHits: string[];
  signals: Array<{
    label: string;
    value: string;
    interpretation: string;
  }>;
  sentences: SentenceAnalysis[];
  rawTextPreview: string;
}

export interface ExtractedPageMetrics {
  title: string;
  metaDescription: string;
  lang: string;
  hasViewport: boolean;
  hasCanonical: boolean;
  hasOpenGraph: boolean;
  htmlBytes: number;
  wordCount: number;
  domNodes: number;
  maxDomDepth: number;
  scriptCount: number;
  externalScripts: number;
  stylesheetCount: number;
  inlineStyleBlocks: number;
  imageCount: number;
  imagesMissingAlt: number;
  imagesLazyLoaded: number;
  h1Count: number;
  headingCount: number;
  headingSkips: number;
  landmarks: string[];
  formInputs: number;
  inputsMissingLabel: number;
  linkCount: number;
  buttonCount: number;
  emptyInteractiveCount: number;
  hasSkipLink: boolean;
  ariaAttributeCount: number;
  avgSentenceLength: number;
  burstinessRatio: number;
  lexicalDiversity: number;
  clicheHits: string[];
  repeatedPhrases: string[];
  headingsSample: string[];
  extractedText: string;
  fetchTimeMs: number;
  statusCode?: number;
  aiStudioCheck?: AiStudioOriginCheck;
}

export type AiStudioOriginStatus = 'detected' | 'uncertain' | 'not-detected';

export interface AiStudioOriginCheck {
  status: AiStudioOriginStatus;
  label: string;
  signals: string[];
}

export interface AuditRecord {
  id: string;
  type: 'full' | 'originality';
  createdAt: string;
  inputMode: InputMode;
  targetUrl?: string;
  title: string;
  overallScore: number;
  overallGrade: LetterGrade;
  verdictTitle: string;
  executiveSummary: string;
  quickWins: string[];
  pillars: Record<PillarId, PillarResult>;
  originality: OriginalityReport;
  pageMetrics?: Omit<ExtractedPageMetrics, 'extractedText'>;
  sampleId?: string;
}

export interface SitemapParseResult {
  source: string;
  urls: string[];
  totalFound: number;
  isIndex: boolean;
  childSitemaps: string[];
}

export type BatchItemStatus = 'queued' | 'scanning' | 'done' | 'error' | 'cancelled';

export interface BatchJobItem {
  id: string;
  url: string;
  status: BatchItemStatus;
  audit?: AuditRecord;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface BatchSession {
  id: string;
  label: string;
  createdAt: string;
  sourceType: 'urls' | 'sitemap-url' | 'sitemap-file';
  items: BatchJobItem[];
}

export interface SampleSitePreset {
  id: string;
  name: string;
  url: string;
  tagline: string;
  badgeLabel: string;
  heroImage?: string;
  previewTheme: 'roaster' | 'studio' | 'generic-ai';
  html: string;
  copyText: string;
}

export function scoreToGrade(score: number): LetterGrade {
  if (score >= 95) return 'A+';
  if (score >= 90) return 'A';
  if (score >= 86) return 'A-';
  if (score >= 82) return 'B+';
  if (score >= 78) return 'B';
  if (score >= 74) return 'B-';
  if (score >= 70) return 'C+';
  if (score >= 65) return 'C';
  if (score >= 60) return 'C-';
  if (score >= 50) return 'D';
  return 'F';
}

export function scoreTone(score: number): 'emerald' | 'amber' | 'crimson' {
  if (score >= 78) return 'emerald';
  if (score >= 58) return 'amber';
  return 'crimson';
}
