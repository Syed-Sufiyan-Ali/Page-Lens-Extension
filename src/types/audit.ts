export const SCORING_VERSION = '2.1.0';

export type InputMode = 'url' | 'html' | 'copy';

export type PillarId =
  | 'uiux'
  | 'practicality'
  | 'aesthetics'
  | 'performance'
  | 'accessibility';

export type FindingStatus = 'pass' | 'warn' | 'fail' | 'not-applicable';

export type CommentarySource = 'gemini' | 'fallback';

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
  score: number | null;
  grade: LetterGrade | 'N/A';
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
  speedIndexMs?: number;
  ttfbMs?: number;
  totalByteWeightKb?: number;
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

export interface RuntimeTimingSnapshot {
  ttfbMs?: number;
  domInteractiveMs?: number;
  domContentLoadedMs?: number;
  loadEventMs?: number;
  firstPaintMs?: number;
  fcpMs?: number;
  lcpMs?: number;
  cls?: number;
  fpsEstimate?: number;
  avgFrameMs?: number;
  p95FrameMs?: number;
  droppedFrames?: number;
  longTaskCount?: number;
  longTaskTotalMs?: number;
  transferSizeKb?: number;
  frameSamplesMs?: number[];
}

export interface BrowserMemoryTelemetry {
  usedJsHeapMb?: number;
  totalJsHeapMb?: number;
  jsHeapLimitMb?: number;
  styleRuleCount?: number;
  decodedImageCount?: number;
  canvasCount?: number;
  iframeCount?: number;
  svgCount?: number;
  source: 'chromium-performance-memory' | 'dom-only';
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
  exemptInlineTapTargets?: number;
  exemptSpacingTapTargets?: number;
  tapTargetThresholdPx?: number;
  lowContrastNodes: number;
  minContrastRatio?: number;
  viewportWidth: number;
  viewportHeight?: number;
  screenshotDataUrl?: string;
  axeViolations?: AxeViolation[];
  runtimeTiming?: RuntimeTimingSnapshot;
  memoryTelemetry?: BrowserMemoryTelemetry;
}

export interface DiagnosticCheckItem {
  id: string;
  label: string;
  status: FindingStatus;
  value: string;
  target: string;
  detail: string;
}

export interface RenderingTimelineStage {
  label: string;
  ms: number;
  source: 'measured' | 'estimated';
  note: string;
}

export interface RenderingSpeedReport {
  score: number;
  grade: LetterGrade;
  source: 'measured' | 'mixed' | 'estimated';
  summary: string;
  ttfbMs: number;
  fcpMs: number;
  lcpMs: number;
  speedIndexMs?: number;
  inpOrTbtMs: number;
  metricType: 'INP' | 'TBT';
  cls: number;
  fpsEstimate?: number;
  avgFrameMs?: number;
  p95FrameMs?: number;
  droppedFrames?: number;
  longTaskCount: number;
  longTaskTotalMs: number;
  renderBlockingScripts: number;
  renderBlockingStyles: number;
  frameSamplesMs: number[];
  timeline: RenderingTimelineStage[];
  bottlenecks: string[];
  checks: DiagnosticCheckItem[];
}

export interface RenderingQualityReport {
  score: number;
  grade: LetterGrade;
  source: 'measured' | 'mixed' | 'estimated';
  summary: string;
  checks: DiagnosticCheckItem[];
  assetStats: {
    totalImages: number;
    imagesWithDimensions: number;
    imagesWithSrcset: number;
    pictureElements: number;
    lazyImages: number;
    inlineSvgs: number;
    fontPreloads: number;
    cssCustomPropsCount: number;
    hasColorSchemeMeta: boolean;
    paletteCount?: number;
    fontFamilyCount?: number;
    minContrastRatio?: number;
    lowContrastNodes?: number;
    smallTapTargets?: number;
    totalTapTargets?: number;
  };
}

export interface MemoryBreakdownSegment {
  id: 'dom' | 'scripts' | 'styles' | 'media' | 'embeds';
  label: string;
  mb: number;
  sharePct: number;
  detail: string;
}

export interface MemoryConsumptionReport {
  score: number;
  grade: LetterGrade;
  pressureLevel: 'Low' | 'Moderate' | 'High' | 'Critical';
  source: 'measured-heap' | 'estimated-footprint';
  summary: string;
  usedJsHeapMb?: number;
  totalJsHeapMb?: number;
  jsHeapLimitMb?: number;
  estimatedTotalMb: number;
  domNodes: number;
  maxDomDepth: number;
  breakdown: MemoryBreakdownSegment[];
  heavyDrivers: string[];
  recommendations: string[];
}

export type SecuritySeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface SecurityHeaderFinding {
  name: string;
  present: boolean;
  status: 'pass' | 'warn' | 'fail' | 'not-observed';
  value: string;
  recommendation: string;
}

export interface SecurityVulnerability {
  id: string;
  title: string;
  severity: SecuritySeverity;
  category:
    | 'Transport & Headers'
    | 'Cookies & Sessions'
    | 'XSS & Script Surface'
    | 'Supply Chain & Integrity'
    | 'Information Exposure'
    | 'Forms & Navigation';
  reference: string;
  evidence: string;
  fix: string;
}

export interface SecurityAuditReport {
  score: number;
  grade: LetterGrade;
  riskLevel: 'Low' | 'Moderate' | 'Elevated' | 'High';
  source: 'headers+html' | 'html-only';
  httpsEnabled: boolean;
  summary: string;
  headers: SecurityHeaderFinding[];
  vulnerabilities: SecurityVulnerability[];
  counts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
  };
}

export interface TechnicalDiagnostics {
  computedAt: string;
  renderingSpeed: RenderingSpeedReport;
  renderingQuality: RenderingQualityReport;
  memory: MemoryConsumptionReport;
  security: SecurityAuditReport;
}

export interface WebPassageMatch {
  query: string;
  matchedUrl: string;
  title: string;
  snippet: string;
  similarityPct: number;
}

export type WritingStyleVerdict =
  | 'Distinctive & Low Overlap'
  | 'Varied Writing Style'
  | 'Mixed Style Signals'
  | 'Formulaic or Overlapping Style'
  | 'Insufficient Text';

export type OriginalityVerdict = WritingStyleVerdict | (string & {});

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
  originalityScore: number | null;
  /** Deprecated legacy field retained optionally for reading older saved reports */
  aiProbability?: number;
  verdict: OriginalityVerdict;
  summary: string;
  burstinessScore: number;
  lexicalDiversity: number;
  lexicalDiversityMethod: 'MATTR-100';
  repeatedPhraseCount: number;
  clicheHits: string[];
  webMatches: WebPassageMatch[];
  searchProvider: 'google-cse' | 'brave' | 'tavily' | 'serper' | 'none';
  droppedUnverifiedSentences: number;
  disclaimer: string;
  writingStyleNote?: string;
  commentarySource?: 'gemini' | 'fallback';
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
  meaningfulElementCount?: number;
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
  /** Defined for full audits; null if all pillars were N/A */
  overallScore: number | null;
  overallGrade: LetterGrade | 'N/A';
  verdictTitle: string;
  executiveSummary: string;
  quickWins: string[];
  /** Defined only for full website audits (never copied from originalityScore) */
  pillars: Record<PillarId, PillarResult>;
  originality: OriginalityReport;
  commentarySource?: 'gemini' | 'fallback';
  pageMetrics?: Omit<ExtractedPageMetrics, 'extractedText'>;
  pageSpeed?: PageSpeedMetrics;
  axeViolations?: AxeViolation[];
  renderedMetrics?: RenderedStyleMetrics;
  diagnostics?: TechnicalDiagnostics;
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
  overallScore: number | null;
  overallGrade: LetterGrade | 'N/A';
  pillars: Record<PillarId, number | null>;
  originalityScore: number | null;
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

export interface CompetitorSiteItem {
  name: string;
  url: string;
  domain: string;
  summary: string;
  whySimilar: string;
  category?: string;
  source: 'google-search-grounding' | 'search-api';
  verified: boolean;
}

export interface CompetitorsResponse {
  targetUrl: string;
  targetDomain: string;
  targetTitle?: string;
  nicheSummary: string;
  provider: 'gemini-google-search' | 'tavily' | 'serper' | 'google-cse' | 'brave' | 'hybrid';
  fetchedAt: string;
  competitors: CompetitorSiteItem[];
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

export function scoreToGrade(score: number): LetterGrade;
export function scoreToGrade(score: null): 'N/A';
export function scoreToGrade(score: number | null): LetterGrade | 'N/A';
export function scoreToGrade(score: number | null): LetterGrade | 'N/A' {
  if (score === null || !Number.isFinite(score)) return 'N/A';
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

export function scoreTone(score: number): 'emerald' | 'amber' | 'crimson';
export function scoreTone(score: number | null): 'emerald' | 'amber' | 'crimson' | 'neutral';
export function scoreTone(score: number | null): 'emerald' | 'amber' | 'crimson' | 'neutral' {
  if (score === null || !Number.isFinite(score)) return 'neutral';
  if (score >= 78) return 'emerald';
  if (score >= 58) return 'amber';
  return 'crimson';
}

export type ScreenshotViewport = 'desktop' | 'mobile' | 'fullpage';
export type ScreenshotFormat = 'png' | 'jpeg';

export interface CapturedScreenshotItem {
  id: string;
  label: string;
  viewport: ScreenshotViewport;
  width: number;
  height: number;
  mimeType: 'image/png' | 'image/jpeg';
  dataUrl: string;
  byteSize: number;
  fullPage: boolean;
}

export interface ScreenshotCaptureResponse {
  url: string;
  finalUrl: string;
  title: string;
  capturedAt: string;
  engine: 'headless-chromium' | 'pagespeed-fallback';
  loginWallDetected: boolean;
  loginWallNote?: string;
  geminiCaption?: string;
  captionSource: 'gemini' | 'none';
  screenshots: CapturedScreenshotItem[];
  legalNotice: string;
}
