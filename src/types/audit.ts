export const SCORING_VERSION = '2.0.0';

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

export interface PillarCheck {
  id: string;
  label: string;
  weight: number;
  passed: boolean;
  status: FindingStatus;
  evidence: string;
  /** Weighted points earned (0..weight) */
  pointsEarned: number;
}

export interface PillarFinding {
  id: string;
  title: string;
  status: FindingStatus;
  detail: string;
  fix: string;
  wcagTags?: string[];
  selector?: string;
  ruleId?: string;
}

export interface PillarResult {
  id: PillarId;
  name: string;
  shortName: string;
  score: number;
  grade: LetterGrade;
  summary: string;
  /** Deterministic weighted rubric checks */
  checks: PillarCheck[];
  /** Human-readable formula explanation */
  calculationNote: string;
  /** Whether this pillar used live external/rendered instrumentation or HTML heuristics */
  source: 'measured' | 'estimated' | 'mixed';
  metrics: PillarMetric[];
  findings: PillarFinding[];
}

export interface CoreWebVitals {
  performanceScore: number;
  lcpMs: number;
  cls: number;
  inpOrTbtMs: number;
  fcpMs: number;
  metricType: 'INP' | 'TBT';
  fetchedAt: string;
}

export interface PageSpeedMetrics {
  source: 'pagespeed' | 'estimated';
  mobile?: CoreWebVitals;
  desktop?: CoreWebVitals;
  note?: string;
}

export interface AxeViolation {
  id: string;
  impact: 'minor' | 'moderate' | 'serious' | 'critical' | string;
  wcagTags: string[];
  description: string;
  help: string;
  helpUrl: string;
  selectors: string[];
  fix: string;
}

export interface RenderedStyleMetrics {
  fontFamilies: string[];
  fontSizesPx: number[];
  bodyFontSizePx?: number;
  paletteHexCount: number;
  paletteSample: string[];
  spacingValuesPx: number[];
  spacingOnGridRatio?: number;
  smallTapTargets: number;
  totalTapTargets: number;
  lowContrastNodes: number;
  minContrastRatio?: number;
  viewportWidth: number;
  viewportHeight?: number;
  screenshotDataUrl?: string;
  axeViolations?: AxeViolation[];
}

export interface WebPassageMatch {
  query: string;
  matchedUrl: string;
  title: string;
  snippet: string;
  similarityPct: number;
}

export type OriginalityVerdict =
  | 'Likely Human'
  | 'Possible Light Assistance'
  | 'Possible AI-Assisted'
  | 'Likely AI-Generated'
  | 'Possible Template-Heavy';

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
  lexicalDiversityMethod: 'MATTR-100';
  repeatedPhraseCount: number;
  clicheHits: string[];
  webMatches: WebPassageMatch[];
  searchProvider: 'google-cse' | 'brave' | 'none';
  droppedUnverifiedSentences: number;
  disclaimer: string;
  signals: Array<{
    label: string;
    value: string;
    interpretation: string;
  }>;
  sentences: SentenceAnalysis[];
  rawTextPreview: string;
}

export type AiStudioOriginStatus = 'detected' | 'uncertain' | 'not-detected';

export interface AiStudioOriginCheck {
  status: AiStudioOriginStatus;
  label: string;
  signals: string[];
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
  lexicalDiversityMethod: 'MATTR-100';
  clicheHits: string[];
  repeatedPhrases: string[];
  headingsSample: string[];
  extractedText: string;
  fetchTimeMs: number;
  statusCode?: number;
  isSpaShell?: boolean;
  aiStudioCheck?: AiStudioOriginCheck;
}

export interface NeedsRenderingResponse {
  status: 'needs-rendering';
  url?: string;
  title?: string;
  wordCount: number;
  scoringVersion: string;
  message: string;
  recommendation: string;
}

export interface AuditRecord {
  id: string;
  type: 'full' | 'originality';
  status?: 'complete' | 'needs-rendering';
  scoringVersion: string;
  createdAt: string;
  inputMode: InputMode;
  targetUrl?: string;
  title: string;
  /** Defined for full audits; omitted for originality-only reports */
  overallScore: number;
  overallGrade: LetterGrade;
  verdictTitle: string;
  executiveSummary: string;
  quickWins: string[];
  /** Defined only for full website audits (never copied from originalityScore) */
  pillars: Record<PillarId, PillarResult>;
  originality: OriginalityReport;
  pageMetrics?: Omit<ExtractedPageMetrics, 'extractedText'>;
  pageSpeed?: PageSpeedMetrics;
  axeViolations?: AxeViolation[];
  renderedMetrics?: RenderedStyleMetrics;
  sampleId?: string;
  source?: 'web' | 'extension' | 'batch';
}

export interface OriginalityOnlyRecord {
  id: string;
  type: 'originality';
  scoringVersion: string;
  createdAt: string;
  targetUrl?: string;
  title: string;
  originality: OriginalityReport;
  source?: 'web' | 'extension';
}

export interface TrendPoint {
  auditId: string;
  createdAt: string;
  scoringVersion: string;
  overallScore: number;
  overallGrade: LetterGrade;
  pillars: Record<PillarId, number>;
  originalityScore: number;
}

export interface TrendsResponse {
  url: string;
  scoringVersion: string;
  scanCount: number;
  scans: TrendPoint[];
  deltas: {
    overall: number | null;
    uiux: number | null;
    practicality: number | null;
    aesthetics: number | null;
    performance: number | null;
    accessibility: number | null;
    originality: number | null;
  };
  topRecurringFailures: Array<{
    checkId: string;
    label: string;
    pillarId: PillarId;
    failCount: number;
  }>;
  storageBackend: 'supabase' | 'memory';
}

export interface SitemapParseResult {
  source: string;
  urls: string[];
  totalFound: number;
  isIndex: boolean;
  childSitemaps: string[];
}

export type BatchItemStatus = 'queued' | 'scanning' | 'done' | 'error' | 'cancelled' | 'needs-rendering';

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
