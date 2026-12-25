import * as cheerio from 'cheerio';
import type { AiStudioOriginCheck, ExtractedPageMetrics } from '../src/types/audit.ts';

// High-confidence formulaic stock phrases only (removed common editorial words that caused false positives:
// "vibrant", "leverage", "holistic", "beacon", "robust solution", "comprehensive suite").
export const AI_CLICHE_PATTERNS = [
  'delve into',
  'in today\'s fast-paced',
  'digital landscape',
  'ever-evolving',
  'tapestry',
  'unleash',
  'unlock the power',
  'unlock your',
  'elevate your',
  'seamlessly',
  'game-changer',
  'game changer',
  'cutting-edge',
  'revolutionary',
  'testament to',
  'embark on',
  'foster a',
  'synergy',
  'empower your',
  'empowering',
  'transformative',
  'paradigm shift',
  'harness the power',
  'navigate the complexities',
  'at the forefront',
  'realm of',
  'it is important to note',
  'in conclusion',
  'furthermore,',
  'moreover,',
  'stands as a',
  'meticulously crafted',
  'curated experience',
  'spearhead',
  'bustling',
  'paramount',
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'your', 'are', 'from',
  'have', 'has', 'was', 'were', 'been', 'will', 'would', 'could', 'should',
  'into', 'about', 'more', 'than', 'then', 'them', 'they', 'their', 'our',
  'not', 'but', 'all', 'can', 'who', 'what', 'when', 'where', 'how', 'why',
  'its', 'out', 'also', 'just', 'one', 'two', 'get', 'use', 'any', 'new',
]);

/**
 * Moving-Average Type-Token Ratio (MATTR) normalised across fixed 100-word sliding windows.
 * Avoids the length bias of raw unique/total ratios on long vs. short articles.
 */
export function computeMattr(words: string[], windowSize = 100): number {
  if (words.length === 0) return 0;
  if (words.length <= windowSize) {
    return Math.round((new Set(words).size / words.length) * 100);
  }

  let ttrSum = 0;
  let windows = 0;
  const counts = new Map<string, number>();

  for (let i = 0; i < windowSize; i++) {
    counts.set(words[i], (counts.get(words[i]) || 0) + 1);
  }
  ttrSum += counts.size / windowSize;
  windows++;

  for (let i = windowSize; i < words.length; i++) {
    const outWord = words[i - windowSize];
    const remaining = (counts.get(outWord) || 1) - 1;
    if (remaining === 0) counts.delete(outWord);
    else counts.set(outWord, remaining);

    const inWord = words[i];
    counts.set(inWord, (counts.get(inWord) || 0) + 1);

    ttrSum += counts.size / windowSize;
    windows++;
  }

  return Math.round((ttrSum / windows) * 100);
}

export function analyzeTextSignals(rawText: string): {
  wordCount: number;
  avgSentenceLength: number;
  burstinessRatio: number;
  lexicalDiversity: number;
  lexicalDiversityMethod: 'MATTR-100';
  clicheHits: string[];
  repeatedPhrases: string[];
  sentences: string[];
} {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return {
      wordCount: 0,
      avgSentenceLength: 0,
      burstinessRatio: 0,
      lexicalDiversity: 0,
      lexicalDiversityMethod: 'MATTR-100',
      clicheHits: [],
      repeatedPhrases: [],
      sentences: [],
    };
  }

  const words = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);

  const wordCount = words.length;
  const lexicalDiversity = computeMattr(words, 100);

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 18);

  const sentenceLengths = sentences.map((s) => s.split(/\s+/).filter(Boolean).length);
  const avgSentenceLength =
    sentenceLengths.length > 0
      ? Number(
          (sentenceLengths.reduce((acc, v) => acc + v, 0) / sentenceLengths.length).toFixed(1),
        )
      : 0;

  let burstinessRatio = 0;
  if (sentenceLengths.length >= 2 && avgSentenceLength > 0) {
    const variance =
      sentenceLengths.reduce((acc, len) => acc + (len - avgSentenceLength) ** 2, 0) /
      sentenceLengths.length;
    const stdDev = Math.sqrt(variance);
    // Normalized burstiness (0–100 scale, higher = more human rhythm variation)
    burstinessRatio = Math.min(100, Math.round((stdDev / avgSentenceLength) * 125));
  }

  const lowerText = cleaned.toLowerCase();
  const clicheHits = AI_CLICHE_PATTERNS.filter((phrase) => lowerText.includes(phrase));

  // Find repeated 3-grams excluding all-stopword noise
  const trigramCounts = new Map<string, number>();
  for (let i = 0; i <= words.length - 3; i++) {
    const w1 = words[i];
    const w2 = words[i + 1];
    const w3 = words[i + 2];
    const meaningful = [w1, w2, w3].filter((w) => w.length > 2 && !STOP_WORDS.has(w));
    if (meaningful.length < 2) continue;
    const gram = `${w1} ${w2} ${w3}`;
    trigramCounts.set(gram, (trigramCounts.get(gram) || 0) + 1);
  }

  const repeatedPhrases = Array.from(trigramCounts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([phrase, count]) => `${phrase} (${count}x)`);

  return {
    wordCount,
    avgSentenceLength,
    burstinessRatio,
    lexicalDiversity,
    lexicalDiversityMethod: 'MATTR-100',
    clicheHits: clicheHits.slice(0, 12),
    repeatedPhrases,
    sentences: sentences.slice(0, 40),
  };
}

export function detectAiStudioOrigin(
  html: string,
  targetUrl?: string,
): AiStudioOriginCheck {
  const strongSignals: string[] = [];
  const softSignals: string[] = [];
  const lowerHtml = html.toLowerCase();
  const normalizedUrl = (targetUrl || '').trim();

  if (normalizedUrl) {
    try {
      const host = new URL(normalizedUrl).hostname.toLowerCase();
      if (/^ais-(dev|pre)-[a-z0-9-]+\.run\.app$/i.test(host)) {
        strongSignals.push(`Hosted on Google AI Studio preview domain (${host})`);
      } else if (host === 'aistudio.google.com' || host.endsWith('.aistudio.google.com')) {
        strongSignals.push(`Served directly from ${host}`);
      } else if (host.endsWith('.ai.studio')) {
        strongSignals.push(`Served from Google AI Studio domain (${host})`);
      }
    } catch {
      // Ignore invalid URL strings
    }
  }

  if (lowerHtml.includes('aistudiocdn.com')) {
    strongSignals.push('Contains aistudiocdn.com importmap runtime');
  }
  if (/aistudio-build|built with (?:google )?ai studio|generated (?:by|with) (?:google )?ai studio/i.test(html)) {
    strongSignals.push('HTML metadata explicitly references Google AI Studio Build');
  }
  if (lowerHtml.includes('ai.studio/apps') || lowerHtml.includes('aistudio.google.com/apps')) {
    strongSignals.push('References a Google AI Studio app link');
  }

  if (lowerHtml.includes('esm.sh/@google/genai') || lowerHtml.includes('@google/genai')) {
    softSignals.push('References @google/genai SDK');
  }
  if (
    (lowerHtml.includes('id="root"') || lowerHtml.includes("id='root'")) &&
    (lowerHtml.includes('/src/main.tsx') || lowerHtml.includes('/assets/index-'))
  ) {
    softSignals.push('Uses a standard Vite + React SPA shell (also common outside AI Studio)');
  }
  if (lowerHtml.includes('tailwindcss') || lowerHtml.includes('cdn.tailwindcss.com')) {
    softSignals.push('Loads Tailwind CSS styling');
  }

  if (strongSignals.length > 0) {
    return {
      status: 'detected',
      label: 'Built with Google AI Studio',
      signals: [...strongSignals, ...softSignals].slice(0, 4),
    };
  }

  if (softSignals.length > 0) {
    return {
      status: 'uncertain',
      label: 'Could not confirm AI Studio origin',
      signals: softSignals.slice(0, 3),
    };
  }

  return {
    status: 'not-detected',
    label: 'Not detected as an AI Studio website',
    signals: [
      normalizedUrl
        ? 'No Google AI Studio domain or HTML markers found at this URL'
        : 'No Google AI Studio HTML markers found in this snapshot',
    ],
  };
}

export function extractPageMetrics(
  html: string,
  fetchTimeMs = 0,
  statusCode?: number,
  fallbackTitle = 'Untitled Snapshot',
  targetUrl?: string,
): ExtractedPageMetrics {
  const $ = cheerio.load(html);
  const htmlBytes = Buffer.byteLength(html, 'utf8');

  const title =
    $('head title').first().text().trim() ||
    $('title').first().text().trim() ||
    fallbackTitle;
  const metaDescription =
    ($('meta[name="description" i]').attr('content') || '').trim();
  const lang = ($('html').attr('lang') || '').trim();
  const hasViewport = $('meta[name="viewport" i]').length > 0;
  const hasCanonical = Boolean(($('link[rel~="canonical" i]').attr('href') || '').trim());
  const hasOpenGraph =
    $('meta[property="og:title" i], meta[name="og:title" i]').length > 0 ||
    $('meta[property="og:description" i], meta[name="og:description" i]').length > 0;

  const domNodes = $('*').length;
  let maxDomDepth = 0;
  $('*').each((_, el) => {
    const depth = $(el).parents().length;
    if (depth > maxDomDepth) maxDomDepth = depth;
  });

  const scripts = $('script');
  const scriptCount = scripts.length;
  const externalScripts = scripts.filter((_, el) => Boolean($(el).attr('src'))).length;
  const stylesheetCount = $('link[rel~="stylesheet" i]').length;
  const inlineStyleBlocks = $('style').length;

  const imgs = $('img');
  const imageCount = imgs.length;
  let imagesMissingAlt = 0;
  let imagesLazyLoaded = 0;
  imgs.each((_, el) => {
    const alt = $(el).attr('alt');
    if (alt === undefined) {
      imagesMissingAlt++;
    }
    if ($(el).attr('loading')?.toLowerCase() === 'lazy') {
      imagesLazyLoaded++;
    }
  });

  const h1Count = $('h1').length;
  const headings = $('h1, h2, h3, h4, h5, h6');
  const headingCount = headings.length;
  const headingsSample: string[] = [];
  let prevLevel = 0;
  let headingSkips = 0;

  headings.each((_, el) => {
    const tag = (el.tagName || '').toLowerCase();
    const level = Number(tag.slice(1)) || 0;
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text && headingsSample.length < 14) {
      headingsSample.push(`${tag.toUpperCase()}: ${text.slice(0, 90)}`);
    }
    if (prevLevel > 0 && level > prevLevel + 1) {
      headingSkips++;
    }
    if (level > 0) prevLevel = level;
  });

  const landmarkTags = ['header', 'nav', 'main', 'footer', 'aside'];
  const landmarks = landmarkTags.filter((tag) => $(tag).length > 0);

  const inputs = $('input, select, textarea').filter((_, el) => {
    const type = ($(el).attr('type') || '').toLowerCase();
    return type !== 'hidden' && type !== 'submit' && type !== 'button' && type !== 'reset' && type !== 'image';
  });
  const formInputs = inputs.length;
  let inputsMissingLabel = 0;
  inputs.each((_, el) => {
    const $el = $(el);
    const id = $el.attr('id');
    const ariaLabel = $el.attr('aria-label') || $el.attr('aria-labelledby') || $el.attr('title');
    const hasWrappingLabel = $el.closest('label').length > 0;
    const hasForLabel = id ? $(`label[for="${id.replace(/"/g, '\\"')}"]`).length > 0 : false;
    if (!ariaLabel && !hasWrappingLabel && !hasForLabel) {
      inputsMissingLabel++;
    }
  });

  const links = $('a');
  const buttons = $('button');
  const extraRoleButtons = $('[role="button"]').filter((_, el) => {
    const tag = (el.tagName || '').toLowerCase();
    return tag !== 'button' && tag !== 'a';
  }).length;
  const allVisibleFormFields = $('input, select, textarea').filter((_, el) => {
    const type = ($(el).attr('type') || '').toLowerCase();
    return type !== 'hidden';
  }).length;
  const meaningfulElementCount =
    imageCount + links.length + buttons.length + extraRoleButtons + allVisibleFormFields;

  let emptyInteractiveCount = 0;
  const hasSvgAccessibleLabel = ($el: cheerio.Cheerio<any>) => {
    const svgAria = ($el.find('svg[aria-label]').attr('aria-label') || '').trim();
    const svgTitle = ($el.find('svg title').first().text() || '').trim();
    return Boolean(svgAria || svgTitle);
  };
  links.each((_, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = (
      $el.attr('aria-label') ||
      $el.attr('aria-labelledby') ||
      $el.attr('title') ||
      ''
    ).trim();
    const imgAlt = ($el.find('img[alt]').attr('alt') || '').trim();
    if (!txt && !aria && !imgAlt && !hasSvgAccessibleLabel($el)) emptyInteractiveCount++;
  });
  buttons.each((_, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = (
      $el.attr('aria-label') ||
      $el.attr('aria-labelledby') ||
      $el.attr('title') ||
      ''
    ).trim();
    const imgAlt = ($el.find('img[alt]').attr('alt') || '').trim();
    if (!txt && !aria && !imgAlt && !hasSvgAccessibleLabel($el)) emptyInteractiveCount++;
  });

  const hasSkipLink = $('a[href^="#"]').filter((_, el) => {
    return /skip/i.test($(el).text());
  }).length > 0;

  let ariaAttributeCount = 0;
  $('*').each((_, el) => {
    if (el.type !== 'tag') return;
    const attrs = el.attribs || {};
    for (const key of Object.keys(attrs)) {
      if (key.startsWith('aria-') || key === 'role') {
        ariaAttributeCount++;
      }
    }
  });

  // Clone body and remove non-visible script/style/svg before extracting prose
  const $copy = cheerio.load(html);
  $copy('script, style, noscript, svg, template').remove();
  const extractedText = ($copy('body').text() || $copy.text())
    .replace(/\s+/g, ' ')
    .trim();

  const textStats = analyzeTextSignals(extractedText);
  const isSpaShell =
    textStats.wordCount < 15 &&
    (/<(?:div|main)[^>]+id=["'](?:root|app|__next|__nuxt|svelte|___gatsby)["']/i.test(html) ||
      /<app-root\b/i.test(html));

  return {
    title,
    metaDescription,
    lang,
    hasViewport,
    hasCanonical,
    hasOpenGraph,
    htmlBytes,
    wordCount: textStats.wordCount,
    domNodes,
    maxDomDepth,
    scriptCount,
    externalScripts,
    stylesheetCount,
    inlineStyleBlocks,
    imageCount,
    imagesMissingAlt,
    imagesLazyLoaded,
    h1Count,
    headingCount,
    headingSkips,
    landmarks,
    formInputs,
    inputsMissingLabel,
    linkCount: links.length,
    buttonCount: buttons.length,
    meaningfulElementCount,
    emptyInteractiveCount,
    hasSkipLink,
    ariaAttributeCount,
    avgSentenceLength: textStats.avgSentenceLength,
    burstinessRatio: textStats.burstinessRatio,
    lexicalDiversity: textStats.lexicalDiversity,
    lexicalDiversityMethod: 'MATTR-100',
    clicheHits: textStats.clicheHits,
    repeatedPhrases: textStats.repeatedPhrases,
    headingsSample,
    extractedText: extractedText.slice(0, 12000),
    fetchTimeMs,
    statusCode,
    isSpaShell,
    aiStudioCheck: detectAiStudioOrigin(html, targetUrl),
  };
}
