// src/lib/urlUtils.ts
var INVISIBLE_CHARS_RE = /[\u200B-\u200D\u2060\uFEFF\u00AD\u0000-\u001F\u007F]/g;
function parseNormalizedUrl(raw, opts = {}) {
  if (typeof raw !== "string") return null;
  const stripHash = opts.stripHash ?? true;
  const defaultProtocol = opts.defaultProtocol ?? "https:";
  const allowLocalhost = opts.allowLocalhost ?? true;
  let cleaned = raw.replace(INVISIBLE_CHARS_RE, "").trim();
  if (!cleaned) return null;
  for (let i = 0; i < 4; i++) {
    const next = cleaned.replace(/^[\s"'`“”‘’<(\[]+/, "").replace(/[\s"'`“”‘’>)\],;]+$/, "");
    if (next === cleaned) break;
    cleaned = next;
  }
  if (!cleaned) return null;
  cleaned = cleaned.replace(/^(https?):[\\/]+\s+/i, "$1://");
  cleaned = cleaned.replace(/^(https?):\\+/i, "$1://");
  cleaned = cleaned.replace(/^(https?):\/([^/])/i, "$1://$2");
  cleaned = cleaned.replace(/^https?:\/\/(https?:\/\/)/i, "$1");
  if (cleaned.startsWith("//")) {
    cleaned = `${defaultProtocol}${cleaned}`;
  }
  cleaned = cleaned.replace(/^https:\/\//i, "https://").replace(/^http:\/\//i, "http://");
  const explicitSchemeMatch = /^([a-z][a-z0-9+.-]*):(\/\/|[^0-9])/i.exec(cleaned);
  if (explicitSchemeMatch) {
    const scheme = explicitSchemeMatch[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      return null;
    }
  }
  const explicitScheme = /^https?:\/\//i.test(cleaned);
  const candidate = explicitScheme ? cleaned : `${defaultProtocol}//${cleaned}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.hostname.endsWith(".")) {
    const strippedHost = parsed.hostname.replace(/\.+$/, "");
    if (!strippedHost) return null;
    parsed.hostname = strippedHost;
  }
  const bareHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!bareHost || bareHost.startsWith(".") || bareHost.includes("..")) {
    return null;
  }
  const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(bareHost);
  const isIpv6 = bareHost.includes(":");
  const isLocal = bareHost === "localhost" || bareHost.endsWith(".localhost");
  if (!isIpv4 && !isIpv6 && !bareHost.includes(".")) {
    if (!allowLocalhost || !isLocal) {
      return null;
    }
  }
  if (stripHash) {
    parsed.hash = "";
  }
  parsed.pathname = parsed.pathname.replace(/[\s\\<>"{}|^`]/g, (ch) => encodeURIComponent(ch));
  return {
    normalized: parsed.toString(),
    url: parsed,
    explicitScheme
  };
}
function normalizeUrlInput(raw, opts = {}) {
  return parseNormalizedUrl(raw, opts)?.normalized ?? null;
}
function normalizeAuditHistoryKey(rawUrl) {
  if (!rawUrl) return null;
  const parsed = parseNormalizedUrl(rawUrl, { stripHash: true, allowLocalhost: true });
  if (!parsed) return null;
  const host = parsed.url.hostname.toLowerCase().replace(/^www\./, "");
  const port = parsed.url.port ? `:${parsed.url.port}` : "";
  const pathname = parsed.url.pathname.replace(/\/+$/, "") || "/";
  return `${parsed.url.protocol}//${host}${port}${pathname}${parsed.url.search}`;
}

// src/types/audit.ts
var SCORING_VERSION = "2.1.0";
function scoreToGrade(score) {
  if (score === null || !Number.isFinite(score)) return "N/A";
  if (score >= 95) return "A+";
  if (score >= 90) return "A";
  if (score >= 86) return "A-";
  if (score >= 82) return "B+";
  if (score >= 78) return "B";
  if (score >= 74) return "B-";
  if (score >= 70) return "C+";
  if (score >= 65) return "C";
  if (score >= 60) return "C-";
  if (score >= 50) return "D";
  return "F";
}

// server/analyzer.ts
import * as cheerio from "cheerio";
var AI_CLICHE_PATTERNS = [
  "delve into",
  "in today's fast-paced",
  "digital landscape",
  "ever-evolving",
  "tapestry",
  "unleash",
  "unlock the power",
  "unlock your",
  "elevate your",
  "seamlessly",
  "game-changer",
  "game changer",
  "cutting-edge",
  "revolutionary",
  "testament to",
  "embark on",
  "foster a",
  "synergy",
  "empower your",
  "empowering",
  "transformative",
  "paradigm shift",
  "harness the power",
  "navigate the complexities",
  "at the forefront",
  "realm of",
  "it is important to note",
  "in conclusion",
  "furthermore,",
  "moreover,",
  "stands as a",
  "meticulously crafted",
  "curated experience",
  "spearhead",
  "bustling",
  "paramount"
];
var STOP_WORDS = /* @__PURE__ */ new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "you",
  "your",
  "are",
  "from",
  "have",
  "has",
  "was",
  "were",
  "been",
  "will",
  "would",
  "could",
  "should",
  "into",
  "about",
  "more",
  "than",
  "then",
  "them",
  "they",
  "their",
  "our",
  "not",
  "but",
  "all",
  "can",
  "who",
  "what",
  "when",
  "where",
  "how",
  "why",
  "its",
  "out",
  "also",
  "just",
  "one",
  "two",
  "get",
  "use",
  "any",
  "new"
]);
function computeMattr(words, windowSize = 100) {
  if (words.length === 0) return 0;
  if (words.length <= windowSize) {
    return Math.round(new Set(words).size / words.length * 100);
  }
  let ttrSum = 0;
  let windows = 0;
  const counts = /* @__PURE__ */ new Map();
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
  return Math.round(ttrSum / windows * 100);
}
function analyzeTextSignals(rawText) {
  const cleaned = rawText.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return {
      wordCount: 0,
      avgSentenceLength: 0,
      burstinessRatio: 0,
      lexicalDiversity: 0,
      lexicalDiversityMethod: "MATTR-100",
      clicheHits: [],
      repeatedPhrases: [],
      sentences: []
    };
  }
  const words = cleaned.toLowerCase().replace(/[^a-z0-9'\s-]/g, " ").split(/\s+/).filter((w) => w.length > 0);
  const wordCount = words.length;
  const lexicalDiversity = computeMattr(words, 100);
  const sentences = cleaned.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 18);
  const sentenceLengths = sentences.map((s) => s.split(/\s+/).filter(Boolean).length);
  const avgSentenceLength = sentenceLengths.length > 0 ? Number(
    (sentenceLengths.reduce((acc, v) => acc + v, 0) / sentenceLengths.length).toFixed(1)
  ) : 0;
  let burstinessRatio = 0;
  if (sentenceLengths.length >= 2 && avgSentenceLength > 0) {
    const variance = sentenceLengths.reduce((acc, len) => acc + (len - avgSentenceLength) ** 2, 0) / sentenceLengths.length;
    const stdDev = Math.sqrt(variance);
    burstinessRatio = Math.min(100, Math.round(stdDev / avgSentenceLength * 125));
  }
  const lowerText = cleaned.toLowerCase();
  const clicheHits = AI_CLICHE_PATTERNS.filter((phrase) => lowerText.includes(phrase));
  const trigramCounts = /* @__PURE__ */ new Map();
  for (let i = 0; i <= words.length - 3; i++) {
    const w1 = words[i];
    const w2 = words[i + 1];
    const w3 = words[i + 2];
    const meaningful = [w1, w2, w3].filter((w) => w.length > 2 && !STOP_WORDS.has(w));
    if (meaningful.length < 2) continue;
    const gram = `${w1} ${w2} ${w3}`;
    trigramCounts.set(gram, (trigramCounts.get(gram) || 0) + 1);
  }
  const repeatedPhrases = Array.from(trigramCounts.entries()).filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([phrase, count]) => `${phrase} (${count}x)`);
  return {
    wordCount,
    avgSentenceLength,
    burstinessRatio,
    lexicalDiversity,
    lexicalDiversityMethod: "MATTR-100",
    clicheHits: clicheHits.slice(0, 12),
    repeatedPhrases,
    sentences: sentences.slice(0, 40)
  };
}
function detectAiStudioOrigin(html, targetUrl) {
  const strongSignals = [];
  const softSignals = [];
  const lowerHtml = html.toLowerCase();
  const normalizedUrl = (targetUrl || "").trim();
  if (normalizedUrl) {
    try {
      const host = new URL(normalizedUrl).hostname.toLowerCase();
      if (/^ais-(dev|pre)-[a-z0-9-]+\.run\.app$/i.test(host)) {
        strongSignals.push(`Hosted on Google AI Studio preview domain (${host})`);
      } else if (host === "aistudio.google.com" || host.endsWith(".aistudio.google.com")) {
        strongSignals.push(`Served directly from ${host}`);
      } else if (host.endsWith(".ai.studio")) {
        strongSignals.push(`Served from Google AI Studio domain (${host})`);
      }
    } catch {
    }
  }
  if (lowerHtml.includes("aistudiocdn.com")) {
    strongSignals.push("Contains aistudiocdn.com importmap runtime");
  }
  if (/aistudio-build|built with (?:google )?ai studio|generated (?:by|with) (?:google )?ai studio/i.test(html)) {
    strongSignals.push("HTML metadata explicitly references Google AI Studio Build");
  }
  if (lowerHtml.includes("ai.studio/apps") || lowerHtml.includes("aistudio.google.com/apps")) {
    strongSignals.push("References a Google AI Studio app link");
  }
  if (lowerHtml.includes("esm.sh/@google/genai") || lowerHtml.includes("@google/genai")) {
    softSignals.push("References @google/genai SDK");
  }
  if ((lowerHtml.includes('id="root"') || lowerHtml.includes("id='root'")) && (lowerHtml.includes("/src/main.tsx") || lowerHtml.includes("/assets/index-"))) {
    softSignals.push("Uses a standard Vite + React SPA shell (also common outside AI Studio)");
  }
  if (lowerHtml.includes("tailwindcss") || lowerHtml.includes("cdn.tailwindcss.com")) {
    softSignals.push("Loads Tailwind CSS styling");
  }
  if (strongSignals.length > 0) {
    return {
      status: "detected",
      label: "Built with Google AI Studio",
      signals: [...strongSignals, ...softSignals].slice(0, 4)
    };
  }
  if (softSignals.length > 0) {
    return {
      status: "uncertain",
      label: "Could not confirm AI Studio origin",
      signals: softSignals.slice(0, 3)
    };
  }
  return {
    status: "not-detected",
    label: "Not detected as an AI Studio website",
    signals: [
      normalizedUrl ? "No Google AI Studio domain or HTML markers found at this URL" : "No Google AI Studio HTML markers found in this snapshot"
    ]
  };
}
function extractPageMetrics(html, fetchTimeMs = 0, statusCode, fallbackTitle = "Untitled Snapshot", targetUrl) {
  const $ = cheerio.load(html);
  const htmlBytes = Buffer.byteLength(html, "utf8");
  const title = $("head title").first().text().trim() || $("title").first().text().trim() || fallbackTitle;
  const metaDescription = ($('meta[name="description" i]').attr("content") || "").trim();
  const lang = ($("html").attr("lang") || "").trim();
  const hasViewport = $('meta[name="viewport" i]').length > 0;
  const hasCanonical = Boolean(($('link[rel~="canonical" i]').attr("href") || "").trim());
  const hasOpenGraph = $('meta[property="og:title" i], meta[name="og:title" i]').length > 0 || $('meta[property="og:description" i], meta[name="og:description" i]').length > 0;
  const domNodes = $("*").length;
  let maxDomDepth = 0;
  $("*").each((_, el) => {
    const depth = $(el).parents().length;
    if (depth > maxDomDepth) maxDomDepth = depth;
  });
  const scripts = $("script");
  const scriptCount = scripts.length;
  const externalScripts = scripts.filter((_, el) => Boolean($(el).attr("src"))).length;
  const stylesheetCount = $('link[rel~="stylesheet" i]').length;
  const inlineStyleBlocks = $("style").length;
  const imgs = $("img");
  const imageCount = imgs.length;
  let imagesMissingAlt = 0;
  let imagesLazyLoaded = 0;
  imgs.each((_, el) => {
    const alt = $(el).attr("alt");
    if (alt === void 0) {
      imagesMissingAlt++;
    }
    if ($(el).attr("loading")?.toLowerCase() === "lazy") {
      imagesLazyLoaded++;
    }
  });
  const h1Count = $("h1").length;
  const headings = $("h1, h2, h3, h4, h5, h6");
  const headingCount = headings.length;
  const headingsSample = [];
  let prevLevel = 0;
  let headingSkips = 0;
  headings.each((_, el) => {
    const tag = (el.tagName || "").toLowerCase();
    const level = Number(tag.slice(1)) || 0;
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (text && headingsSample.length < 14) {
      headingsSample.push(`${tag.toUpperCase()}: ${text.slice(0, 90)}`);
    }
    if (prevLevel > 0 && level > prevLevel + 1) {
      headingSkips++;
    }
    if (level > 0) prevLevel = level;
  });
  const landmarkTags = ["header", "nav", "main", "footer", "aside"];
  const landmarks = landmarkTags.filter((tag) => $(tag).length > 0);
  const inputs = $("input, select, textarea").filter((_, el) => {
    const type = ($(el).attr("type") || "").toLowerCase();
    return type !== "hidden" && type !== "submit" && type !== "button" && type !== "reset" && type !== "image";
  });
  const formInputs = inputs.length;
  let inputsMissingLabel = 0;
  inputs.each((_, el) => {
    const $el = $(el);
    const id = $el.attr("id");
    const ariaLabel = $el.attr("aria-label") || $el.attr("aria-labelledby") || $el.attr("title");
    const hasWrappingLabel = $el.closest("label").length > 0;
    const hasForLabel = id ? $(`label[for="${id.replace(/"/g, '\\"')}"]`).length > 0 : false;
    if (!ariaLabel && !hasWrappingLabel && !hasForLabel) {
      inputsMissingLabel++;
    }
  });
  const links = $("a");
  const buttons = $("button");
  const extraRoleButtons = $('[role="button"]').filter((_, el) => {
    const tag = (el.tagName || "").toLowerCase();
    return tag !== "button" && tag !== "a";
  }).length;
  const allVisibleFormFields = $("input, select, textarea").filter((_, el) => {
    const type = ($(el).attr("type") || "").toLowerCase();
    return type !== "hidden";
  }).length;
  const meaningfulElementCount = imageCount + links.length + buttons.length + extraRoleButtons + allVisibleFormFields;
  let emptyInteractiveCount = 0;
  const hasSvgAccessibleLabel = ($el) => {
    const svgAria = ($el.find("svg[aria-label]").attr("aria-label") || "").trim();
    const svgTitle = ($el.find("svg title").first().text() || "").trim();
    return Boolean(svgAria || svgTitle);
  };
  links.each((_, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = ($el.attr("aria-label") || $el.attr("aria-labelledby") || $el.attr("title") || "").trim();
    const imgAlt = ($el.find("img[alt]").attr("alt") || "").trim();
    if (!txt && !aria && !imgAlt && !hasSvgAccessibleLabel($el)) emptyInteractiveCount++;
  });
  buttons.each((_, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = ($el.attr("aria-label") || $el.attr("aria-labelledby") || $el.attr("title") || "").trim();
    const imgAlt = ($el.find("img[alt]").attr("alt") || "").trim();
    if (!txt && !aria && !imgAlt && !hasSvgAccessibleLabel($el)) emptyInteractiveCount++;
  });
  const hasSkipLink = $('a[href^="#"]').filter((_, el) => {
    return /skip/i.test($(el).text());
  }).length > 0;
  let ariaAttributeCount = 0;
  $("*").each((_, el) => {
    if (el.type !== "tag") return;
    const attrs = el.attribs || {};
    for (const key of Object.keys(attrs)) {
      if (key.startsWith("aria-") || key === "role") {
        ariaAttributeCount++;
      }
    }
  });
  const $copy = cheerio.load(html);
  $copy("script, style, noscript, svg, template").remove();
  const extractedText = ($copy("body").text() || $copy.text()).replace(/\s+/g, " ").trim();
  const textStats = analyzeTextSignals(extractedText);
  const isSpaShell = textStats.wordCount < 15 && (/<(?:div|main)[^>]+id=["'](?:root|app|__next|__nuxt|svelte|___gatsby)["']/i.test(html) || /<app-root\b/i.test(html));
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
    lexicalDiversityMethod: "MATTR-100",
    clicheHits: textStats.clicheHits,
    repeatedPhrases: textStats.repeatedPhrases,
    headingsSample,
    extractedText: extractedText.slice(0, 12e3),
    fetchTimeMs,
    statusCode,
    isSpaShell,
    aiStudioCheck: detectAiStudioOrigin(html, targetUrl)
  };
}

// server/axe.ts
import * as cheerio2 from "cheerio";
function extractWcagTags(tags) {
  const wcag = tags.filter(
    (t) => t.startsWith("wcag") || t === "best-practice" || t === "ACT"
  );
  return wcag.length > 0 ? wcag.slice(0, 6) : ["wcag-general"];
}
function buildFixSummary(violation) {
  const firstNode = violation.nodes[0];
  if (firstNode?.failureSummary) {
    const cleaned = firstNode.failureSummary.replace(/^Fix (any|all) of the following:\s*/i, "").replace(/\s+/g, " ").trim();
    if (cleaned) return cleaned.slice(0, 260);
  }
  return `${violation.help}. See ${violation.helpUrl}`;
}
function runStructuralWcagFallback(html) {
  const $ = cheerio2.load(html);
  const violations = [];
  if (!$("html").attr("lang")?.trim()) {
    violations.push({
      id: "html-has-lang",
      impact: "serious",
      wcagTags: ["wcag2a", "wcag311"],
      description: "Ensures every HTML document has a lang attribute.",
      help: "<html> element must have a lang attribute",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/html-has-lang",
      selectors: ["html"],
      fix: 'Add a valid lang attribute to the <html> tag (e.g. <html lang="en">).'
    });
  }
  if (!$("head title").first().text().trim() && !$("title").first().text().trim()) {
    violations.push({
      id: "document-title",
      impact: "serious",
      wcagTags: ["wcag2a", "wcag242"],
      description: "Ensures each HTML document contains a non-empty <title> element.",
      help: "Documents must have <title> element to aid in navigation",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/document-title",
      selectors: ["head"],
      fix: "Add a concise, descriptive <title> inside <head>."
    });
  }
  const missingAltSelectors = [];
  $("img").each((idx, el) => {
    if ($(el).attr("alt") === void 0 && missingAltSelectors.length < 6) {
      const id = $(el).attr("id");
      const src = $(el).attr("src")?.slice(0, 40);
      missingAltSelectors.push(id ? `#${id}` : src ? `img[src^="${src}"]` : `img:nth-of-type(${idx + 1})`);
    }
  });
  if (missingAltSelectors.length > 0) {
    violations.push({
      id: "image-alt",
      impact: "critical",
      wcagTags: ["wcag2a", "wcag111"],
      description: "Ensures <img> elements have alternate text or a role of none/presentation.",
      help: "Images must have alternate text",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/image-alt",
      selectors: missingAltSelectors,
      fix: 'Add descriptive alt="..." text to informative images, or alt="" for decorative images.'
    });
  }
  const unlabeledInputs = [];
  $("input, select, textarea").each((idx, el) => {
    const type = ($(el).attr("type") || "").toLowerCase();
    if (["hidden", "submit", "button", "reset", "image"].includes(type)) return;
    const $el = $(el);
    const id = $el.attr("id");
    const hasAria = Boolean($el.attr("aria-label") || $el.attr("aria-labelledby") || $el.attr("title"));
    const hasWrap = $el.closest("label").length > 0;
    const hasFor = id ? $(`label[for="${id.replace(/"/g, '\\"')}"]`).length > 0 : false;
    if (!hasAria && !hasWrap && !hasFor && unlabeledInputs.length < 6) {
      unlabeledInputs.push(id ? `#${id}` : `${el.tagName}:nth-of-type(${idx + 1})`);
    }
  });
  if (unlabeledInputs.length > 0) {
    violations.push({
      id: "label",
      impact: "critical",
      wcagTags: ["wcag2a", "wcag412"],
      description: "Ensures every form element has a label.",
      help: "Form elements must have labels",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/label",
      selectors: unlabeledInputs,
      fix: 'Associate a <label for="..."> element or aria-label with each input control.'
    });
  }
  const hasSvgLabel = ($el) => {
    const svgAria = ($el.find("svg[aria-label]").attr("aria-label") || "").trim();
    const svgTitle = ($el.find("svg title").first().text() || "").trim();
    return Boolean(svgAria || svgTitle);
  };
  const emptyLinks = [];
  $("a").each((idx, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = ($el.attr("aria-label") || $el.attr("aria-labelledby") || $el.attr("title") || "").trim();
    const imgAlt = ($el.find("img[alt]").attr("alt") || "").trim();
    if (!txt && !aria && !imgAlt && !hasSvgLabel($el) && emptyLinks.length < 6) {
      emptyLinks.push(`a:nth-of-type(${idx + 1})`);
    }
  });
  if (emptyLinks.length > 0) {
    violations.push({
      id: "link-name",
      impact: "serious",
      wcagTags: ["wcag2a", "wcag244", "wcag412"],
      description: "Ensures links have discernible text.",
      help: "Links must have discernible text",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/link-name",
      selectors: emptyLinks,
      fix: "Provide descriptive link text or an aria-label attribute."
    });
  }
  const emptyButtons = [];
  $("button").each((idx, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = ($el.attr("aria-label") || $el.attr("aria-labelledby") || $el.attr("title") || "").trim();
    const imgAlt = ($el.find("img[alt]").attr("alt") || "").trim();
    if (!txt && !aria && !imgAlt && !hasSvgLabel($el) && emptyButtons.length < 6) {
      emptyButtons.push(`button:nth-of-type(${idx + 1})`);
    }
  });
  if (emptyButtons.length > 0) {
    violations.push({
      id: "button-name",
      impact: "critical",
      wcagTags: ["wcag2a", "wcag412"],
      description: "Ensures buttons have discernible text.",
      help: "Buttons must have discernible text",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/button-name",
      selectors: emptyButtons,
      fix: "Add visible text or an aria-label to icon-only buttons."
    });
  }
  if ($("h1").length === 0) {
    violations.push({
      id: "page-has-heading-one",
      impact: "moderate",
      wcagTags: ["best-practice"],
      description: "Ensure that the page contains a level-one heading.",
      help: "Page should contain a level-one heading",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/page-has-heading-one",
      selectors: ["body"],
      fix: "Add a single primary <h1> heading summarizing the main page topic."
    });
  }
  if ($('main, [role="main"]').length === 0) {
    violations.push({
      id: "landmark-one-main",
      impact: "moderate",
      wcagTags: ["best-practice"],
      description: "Ensures the document has a main landmark.",
      help: "Document should have one main landmark",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/landmark-one-main",
      selectors: ["body"],
      fix: "Wrap primary page content inside a <main> element."
    });
  }
  const viewportContent = ($('meta[name="viewport" i]').attr("content") || "").toLowerCase();
  if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/.test(viewportContent)) {
    violations.push({
      id: "meta-viewport",
      impact: "critical",
      wcagTags: ["wcag2aa", "wcag144"],
      description: 'Ensures <meta name="viewport"> does not disable text scaling and zooming.',
      help: "Zooming and scaling must not be disabled",
      helpUrl: "https://dequeuniversity.com/rules/axe/4.10/meta-viewport",
      selectors: ['meta[name="viewport"]'],
      fix: "Remove user-scalable=no and maximum-scale=1 from the viewport meta tag."
    });
  }
  return violations;
}
async function runAxeOnHtml(html, opts = {}) {
  if (process.env.VERCEL === "1") {
    return runStructuralWcagFallback(html);
  }
  let dom = null;
  try {
    const jsdomPkg = "jsdom";
    const axePkg = "axe-core";
    const [jsdomMod, axeMod] = await Promise.all([
      import(jsdomPkg),
      import(axePkg)
    ]);
    const JSDOM = jsdomMod.JSDOM ?? jsdomMod.default?.JSDOM;
    const VirtualConsole = jsdomMod.VirtualConsole ?? jsdomMod.default?.VirtualConsole;
    const axeLib = axeMod.default ?? axeMod;
    if (!JSDOM || typeof axeLib?.run !== "function") {
      throw new Error("JSDOM or axe-core export unavailable in this runtime.");
    }
    const virtualConsole = VirtualConsole ? new VirtualConsole() : void 0;
    dom = new JSDOM(html, {
      pretendToBeVisual: true,
      runScripts: "outside-only",
      ...virtualConsole ? { virtualConsole } : {}
    });
    const config = {
      resultTypes: ["violations"],
      rules: {
        // JSDOM does not compute real CSS paint contrast accurately; only enable when explicitly requested.
        "color-contrast": { enabled: Boolean(opts.includeColorContrast) }
      }
    };
    const context = dom.window.document.documentElement;
    const results = await axeLib.run(context, config);
    return (results.violations || []).map((v) => {
      const selectors = [];
      for (const node of v.nodes.slice(0, 6)) {
        const target = Array.isArray(node.target) ? node.target.map((t) => String(t)).join(" ") : "";
        if (target) selectors.push(target.slice(0, 140));
      }
      return {
        id: v.id,
        impact: v.impact || "moderate",
        wcagTags: extractWcagTags(v.tags || []),
        description: v.description,
        help: v.help,
        helpUrl: v.helpUrl,
        selectors,
        fix: buildFixSummary(v)
      };
    });
  } catch (err) {
    console.warn(
      "[axe-core] Falling back to structural Cheerio WCAG audit:",
      err instanceof Error ? err.message : String(err)
    );
    return runStructuralWcagFallback(html);
  } finally {
    try {
      dom?.window.close();
    } catch {
    }
  }
}
function mergeAxeViolations(serverViolations, clientViolations) {
  const merged = /* @__PURE__ */ new Map();
  for (const v of serverViolations) {
    merged.set(v.id, v);
  }
  for (const v of clientViolations ?? []) {
    if (!merged.has(v.id)) {
      merged.set(v.id, v);
    } else {
      const existing = merged.get(v.id);
      const combinedSelectors = Array.from(
        /* @__PURE__ */ new Set([...existing.selectors, ...v.selectors])
      ).slice(0, 6);
      merged.set(v.id, { ...existing, selectors: combinedSelectors });
    }
  }
  return Array.from(merged.values());
}

// server/db.ts
import crypto from "node:crypto";

// server/redact.ts
var SECRET_PATTERNS = [
  // Authorization headers & bearer tokens
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]"],
  [/\bBasic\s+[A-Za-z0-9+/=]{12,}/gi, "Basic [REDACTED]"],
  // Common provider API keys
  [/\bAIza[0-9A-Za-z\-_]{20,}/g, "[REDACTED_API_KEY]"],
  [/\bsk-(?:proj-|live-|test-)?[0-9A-Za-z\-_]{20,}/g, "[REDACTED_API_KEY]"],
  [/\bsb_secret_[0-9A-Za-z\-_]{16,}/g, "[REDACTED_SECRET_KEY]"],
  [/\bsb_publishable_[0-9A-Za-z\-_]{16,}/g, "[REDACTED_KEY]"],
  [/\bgh[pousr]_[0-9A-Za-z]{20,}/g, "[REDACTED_TOKEN]"],
  [/\btvly-[0-9A-Za-z\-_]{16,}/g, "[REDACTED_API_KEY]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]"],
  [/\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}/g, "[REDACTED_JWT]"],
  // Key-value query or body secrets
  [
    /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|client[_-]?secret|service[_-]?role|password|passwd|secret|set-cookie|cookie)\s*[:=]\s*["']?)([^"'\s&;,<>]{6,})/gi,
    "$1[REDACTED]"
  ],
  // URL userinfo credentials: https://user:pass@host
  [/\b(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, "$1[REDACTED]:[REDACTED]@"]
];
var PII_PATTERNS = [
  // Email addresses
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]"],
  // US SSN-like patterns
  [/\b\d{3}-\d{2}-\d{4}\b/g, "[REDACTED_SSN]"],
  // Credit-card-like sequences (13-19 digits, optionally spaced/hyphenated)
  [/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
    const digits = match.replace(/\D/g, "");
    return digits.length >= 13 && digits.length <= 19 && passesLuhn(digits) ? "[REDACTED_CARD]" : match;
  }]
];
function passesLuhn(digits) {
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
function redactSecretsOnly(input) {
  if (!input) return "";
  let output = input;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}
function redactSensitiveText(input) {
  if (!input) return "";
  let output = redactSecretsOnly(input);
  for (const [pattern, replacement] of PII_PATTERNS) {
    if (pattern.source.includes("\\d[ -]*?")) {
      output = output.replace(pattern, (match) => {
        const digits = match.replace(/\D/g, "");
        return digits.length >= 13 && digits.length <= 19 && passesLuhn(digits) ? "[REDACTED_CARD]" : match;
      });
    } else {
      output = output.replace(pattern, replacement);
    }
  }
  return output;
}
function redactSensitiveHtml(html) {
  if (!html) return "";
  let output = html;
  output = output.replace(
    /<input\b([^>]*\b(?:type=["']?(?:password|hidden|email)["']?|name=["']?[^"']*(?:pass|token|secret|key|csrf|auth|card|ssn|cvv)[^"']*["']?)[^>]*?)\bvalue=["'][^"']*["']/gi,
    '<input$1value="[REDACTED]"'
  );
  output = output.replace(
    /<meta\b([^>]*\bname=["']?[^"']*(?:csrf|token|secret|api[-_]?key)[^"']*["']?[^>]*?)\bcontent=["'][^"']*["']/gi,
    '<meta$1content="[REDACTED]"'
  );
  output = redactSecretsOnly(output);
  return output;
}
function redactUrlSecrets(rawUrl) {
  if (!rawUrl) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = "";
      parsed.password = "";
    }
    const sensitiveParams = [
      "token",
      "access_token",
      "refresh_token",
      "id_token",
      "api_key",
      "apikey",
      "key",
      "secret",
      "password",
      "passwd",
      "auth",
      "signature",
      "sig",
      "session",
      "sessionid",
      "code"
    ];
    for (const param of sensitiveParams) {
      if (parsed.searchParams.has(param)) {
        parsed.searchParams.set(param, "[REDACTED]");
      }
    }
    return parsed.toString();
  } catch {
    return redactSecretsOnly(rawUrl);
  }
}
function redactObjectStrings(value, depth = 0) {
  if (depth > 8 || value == null) return value;
  if (typeof value === "string") return redactSensitiveText(value);
  if (Array.isArray(value)) {
    return value.map((item) => redactObjectStrings(item, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/^(?:password|secret|token|authorization|cookie|set-cookie|apikey|api_key|service_role)$/i.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactObjectStrings(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

// server/db.ts
var PILLAR_IDS = [
  "uiux",
  "practicality",
  "aesthetics",
  "performance",
  "accessibility"
];
function getRetentionDays() {
  const raw = Number(process.env.AUDIT_RETENTION_DAYS ?? 90);
  if (!Number.isFinite(raw)) return 90;
  return Math.max(1, Math.min(3650, Math.round(raw)));
}
function normalizeAuditUrl(rawUrl) {
  return normalizeAuditHistoryKey(rawUrl);
}
function normalizeSupabaseOrigin(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}
function getSupabaseConfig() {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !key) return null;
  const url = normalizeSupabaseOrigin(rawUrl);
  if (!url) return null;
  return { url, key };
}
async function supabaseFetch(cfg, pathAndQuery, init = {}) {
  const isOpaqueSecretKey = cfg.key.startsWith("sb_secret_");
  const authHeaders = isOpaqueSecretKey ? { apikey: cfg.key } : { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` };
  const cleanPath = pathAndQuery.replace(/^\/+/, "");
  const res = await fetch(`${cfg.url}/rest/v1/${cleanPath}`, {
    ...init,
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
      ...init.headers ?? {}
    }
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const hint = body.includes("42501") ? " (Run the GRANT statements at the bottom of sql/schema.sql in the Supabase SQL Editor.)" : "";
    throw new Error(`Supabase REST error (${res.status}): ${body.slice(0, 240)}${hint}`);
  }
  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return void 0;
  }
  const text = await res.text();
  return text ? JSON.parse(text) : void 0;
}
var globalKey = "__pagelens_memory_store_v3__";
var logGlobalKey = "__pagelens_audit_logs_v1__";
var accountGlobalKey = "__pagelens_org_accounts_v1__";
var g = globalThis;
function getMemoryStore() {
  if (!g[globalKey]) g[globalKey] = [];
  return g[globalKey];
}
function getAuditLogStore() {
  if (!g[logGlobalKey]) g[logGlobalKey] = [];
  return g[logGlobalKey];
}
function getAccountStore() {
  if (!g[accountGlobalKey]) g[accountGlobalKey] = [];
  return g[accountGlobalKey];
}
function getStorageBackendName() {
  return getSupabaseConfig() ? "supabase" : "memory";
}
function sanitizeRecordForStorage(record) {
  const safeTargetUrl = record.targetUrl ? redactUrlSecrets(record.targetUrl) : void 0;
  const cleaned = redactObjectStrings({
    ...record,
    targetUrl: safeTargetUrl
  });
  return cleaned;
}
async function purgeExpiredAudits(orgId, retentionDaysOverride) {
  const retentionDays = typeof retentionDaysOverride === "number" && Number.isFinite(retentionDaysOverride) ? Math.max(1, Math.min(3650, Math.round(retentionDaysOverride))) : getRetentionDays();
  const cutoffMs = Date.now() - retentionDays * 864e5;
  const cutoffIso = new Date(cutoffMs).toISOString();
  const store = getMemoryStore();
  let memoryDeleted = 0;
  for (let i = store.length - 1; i >= 0; i--) {
    const entry = store[i];
    if (orgId && entry.orgId !== orgId) continue;
    const ts = new Date(entry.record.createdAt).getTime();
    if (!Number.isNaN(ts) && ts < cutoffMs) {
      store.splice(i, 1);
      memoryDeleted++;
    }
  }
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return {
      deletedCount: memoryDeleted,
      retentionDays,
      cutoffIso,
      storageBackend: "memory"
    };
  }
  try {
    const params = new URLSearchParams();
    params.set("created_at", `lt.${cutoffIso}`);
    if (orgId) params.set("org_id", `eq.${orgId}`);
    const deleted = await supabaseFetch(
      cfg,
      `audits?${params.toString()}`,
      {
        method: "DELETE",
        headers: { Prefer: "return=representation" }
      }
    );
    return {
      deletedCount: (Array.isArray(deleted) ? deleted.length : 0) + memoryDeleted,
      retentionDays,
      cutoffIso,
      storageBackend: "supabase"
    };
  } catch (err) {
    console.warn(
      "[db] Retention purge against Supabase failed:",
      err instanceof Error ? err.message : String(err)
    );
    return {
      deletedCount: memoryDeleted,
      retentionDays,
      cutoffIso,
      storageBackend: "memory"
    };
  }
}
async function saveAuditRecord(record, orgId) {
  if (!orgId || !orgId.trim()) {
    throw new Error("Organization scope (orgId) is required to persist audit records.");
  }
  const safeOrgId = orgId.trim();
  const safeRecord = sanitizeRecordForStorage(record);
  const cfg = getSupabaseConfig();
  const normalizedUrl = normalizeAuditUrl(safeRecord.targetUrl);
  purgeExpiredAudits(safeOrgId).catch(() => {
  });
  if (!cfg) {
    const store = getMemoryStore();
    const idx = store.findIndex((item) => item.orgId === safeOrgId && item.record.id === safeRecord.id);
    if (idx >= 0) store.splice(idx, 1);
    store.unshift({ orgId: safeOrgId, record: safeRecord });
    if (store.length > 500) store.length = 500;
    return;
  }
  try {
    const isFull = safeRecord.type === "full";
    await supabaseFetch(cfg, "audits", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        id: safeRecord.id,
        org_id: safeOrgId,
        audit_type: safeRecord.type,
        scoring_version: safeRecord.scoringVersion,
        created_at: safeRecord.createdAt,
        input_mode: isFull ? safeRecord.inputMode : "copy",
        source: safeRecord.source ?? "web",
        target_url: safeRecord.targetUrl ?? null,
        normalized_url: normalizedUrl,
        title: safeRecord.title,
        overall_score: isFull ? safeRecord.overallScore : null,
        overall_grade: isFull ? safeRecord.overallGrade : null,
        verdict_title: isFull ? safeRecord.verdictTitle : safeRecord.originality.verdict,
        executive_summary: isFull ? safeRecord.executiveSummary : safeRecord.originality.summary,
        originality_score: safeRecord.originality.originalityScore,
        ai_probability: safeRecord.originality.aiProbability ?? null,
        originality_verdict: safeRecord.originality.verdict,
        report_json: safeRecord
      })
    });
    if (isFull) {
      const pillarRows = PILLAR_IDS.map((pillarId) => {
        const p = safeRecord.pillars[pillarId];
        return {
          audit_id: safeRecord.id,
          org_id: safeOrgId,
          pillar_id: pillarId,
          score: p.score,
          grade: p.grade,
          source: p.source,
          calculation_note: p.calculationNote
        };
      });
      await supabaseFetch(cfg, "pillar_scores?on_conflict=audit_id,pillar_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(pillarRows)
      });
      const checkRows = PILLAR_IDS.flatMap(
        (pillarId) => safeRecord.pillars[pillarId].checks.map((c) => ({
          audit_id: safeRecord.id,
          org_id: safeOrgId,
          pillar_id: pillarId,
          check_id: c.id,
          label: c.label,
          weight: c.weight,
          points_earned: c.pointsEarned,
          passed: c.passed,
          status: c.status,
          evidence: c.evidence
        }))
      );
      if (checkRows.length > 0) {
        await supabaseFetch(cfg, "checks", {
          method: "POST",
          body: JSON.stringify(checkRows)
        });
      }
      await supabaseFetch(cfg, "metrics_raw?on_conflict=audit_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          audit_id: safeRecord.id,
          org_id: safeOrgId,
          page_metrics: safeRecord.pageMetrics ?? null,
          pagespeed: safeRecord.pageSpeed ?? null,
          axe_violations: safeRecord.axeViolations ?? null,
          rendered_metrics: safeRecord.renderedMetrics ?? null,
          web_matches: safeRecord.originality.webMatches ?? []
        })
      });
    } else {
      await supabaseFetch(cfg, "metrics_raw?on_conflict=audit_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          audit_id: safeRecord.id,
          org_id: safeOrgId,
          page_metrics: null,
          pagespeed: null,
          axe_violations: null,
          rendered_metrics: null,
          web_matches: safeRecord.originality.webMatches ?? []
        })
      });
    }
  } catch (err) {
    console.warn(
      "[db] Supabase write failed, keeping scoped record in process memory:",
      err instanceof Error ? err.message : String(err)
    );
    const store = getMemoryStore();
    store.unshift({ orgId: safeOrgId, record: safeRecord });
    if (store.length > 500) store.length = 500;
  }
}
async function listAuditHistory(opts) {
  const safeOrgId = opts.orgId.trim();
  const limit = Math.max(1, Math.min(100, opts.limit ?? 50));
  const filterType = opts.type && opts.type !== "all" ? opts.type : void 0;
  const normalizedFilterUrl = opts.url ? normalizeAuditUrl(opts.url) : null;
  const retentionDays = getRetentionDays();
  await purgeExpiredAudits(safeOrgId, retentionDays);
  const cfg = getSupabaseConfig();
  if (!cfg) {
    let items = getMemoryStore().filter((entry) => entry.orgId === safeOrgId).map((entry) => entry.record);
    if (filterType) items = items.filter((item) => item.type === filterType);
    if (normalizedFilterUrl) {
      items = items.filter((item) => normalizeAuditUrl(item.targetUrl) === normalizedFilterUrl);
    }
    return { items: items.slice(0, limit), storageBackend: "memory", retentionDays };
  }
  try {
    const params = new URLSearchParams();
    params.set("select", "report_json");
    params.set("org_id", `eq.${safeOrgId}`);
    params.set("order", "created_at.desc");
    params.set("limit", String(limit));
    if (filterType) params.set("audit_type", `eq.${filterType}`);
    if (normalizedFilterUrl) params.set("normalized_url", `eq.${normalizedFilterUrl}`);
    const rows = await supabaseFetch(
      cfg,
      `audits?${params.toString()}`
    );
    return {
      items: (rows || []).map((r) => r.report_json),
      storageBackend: "supabase",
      retentionDays
    };
  } catch (err) {
    console.warn(
      "[db] Supabase read failed, falling back to scoped memory:",
      err instanceof Error ? err.message : String(err)
    );
    const items = getMemoryStore().filter((entry) => entry.orgId === safeOrgId).map((entry) => entry.record);
    return { items: items.slice(0, limit), storageBackend: "memory", retentionDays };
  }
}
async function getTrendsForUrl(rawUrl, orgId, scoringVersion = SCORING_VERSION) {
  const safeOrgId = orgId.trim();
  const normalizedUrl = normalizeAuditUrl(rawUrl) || rawUrl.trim();
  await purgeExpiredAudits(safeOrgId);
  const cfg = getSupabaseConfig();
  let matchingFullAudits = [];
  let storageBackend = "memory";
  if (!cfg) {
    matchingFullAudits = getMemoryStore().filter((entry) => entry.orgId === safeOrgId).map((entry) => entry.record).filter(
      (r) => r.type === "full" && r.scoringVersion === scoringVersion && normalizeAuditUrl(r.targetUrl) === normalizedUrl
    ).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } else {
    storageBackend = "supabase";
    try {
      const params = new URLSearchParams();
      params.set("select", "report_json");
      params.set("org_id", `eq.${safeOrgId}`);
      params.set("audit_type", "eq.full");
      params.set("normalized_url", `eq.${normalizedUrl}`);
      params.set("scoring_version", `eq.${scoringVersion}`);
      params.set("order", "created_at.asc");
      params.set("limit", "100");
      const rows = await supabaseFetch(
        cfg,
        `audits?${params.toString()}`
      );
      matchingFullAudits = (rows || []).map((r) => r.report_json);
    } catch (err) {
      console.warn(
        "[db] Supabase trends read failed, falling back to scoped memory:",
        err instanceof Error ? err.message : String(err)
      );
      storageBackend = "memory";
      matchingFullAudits = getMemoryStore().filter((entry) => entry.orgId === safeOrgId).map((entry) => entry.record).filter(
        (r) => r.type === "full" && r.scoringVersion === scoringVersion && normalizeAuditUrl(r.targetUrl) === normalizedUrl
      ).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }
  }
  const scans = matchingFullAudits.map((a) => ({
    auditId: a.id,
    createdAt: a.createdAt,
    scoringVersion: a.scoringVersion,
    overallScore: a.overallScore,
    overallGrade: a.overallGrade,
    pillars: {
      uiux: a.pillars.uiux.score,
      practicality: a.pillars.practicality.score,
      aesthetics: a.pillars.aesthetics.score,
      performance: a.pillars.performance.score,
      accessibility: a.pillars.accessibility.score
    },
    originalityScore: a.originality.originalityScore
  }));
  const latest = scans.length >= 1 ? scans[scans.length - 1] : void 0;
  const previous = scans.length >= 2 ? scans[scans.length - 2] : void 0;
  const delta = (curr, prev) => typeof curr === "number" && typeof prev === "number" ? curr - prev : null;
  const failureMap = /* @__PURE__ */ new Map();
  for (const audit of matchingFullAudits) {
    for (const pillarId of PILLAR_IDS) {
      const checks = audit.pillars[pillarId]?.checks ?? [];
      for (const c of checks) {
        if (c.passed || c.status === "not-applicable") continue;
        const key = `${pillarId}:${c.id}`;
        const existing = failureMap.get(key);
        if (existing) existing.failCount++;
        else {
          failureMap.set(key, {
            checkId: c.id,
            label: c.label,
            pillarId,
            failCount: 1
          });
        }
      }
    }
  }
  const topRecurringFailures = Array.from(failureMap.values()).sort((a, b) => b.failCount - a.failCount).slice(0, 6);
  return {
    url: normalizedUrl,
    scoringVersion,
    scanCount: scans.length,
    scans,
    deltas: {
      overall: delta(latest?.overallScore, previous?.overallScore),
      uiux: delta(latest?.pillars.uiux, previous?.pillars.uiux),
      practicality: delta(latest?.pillars.practicality, previous?.pillars.practicality),
      aesthetics: delta(latest?.pillars.aesthetics, previous?.pillars.aesthetics),
      performance: delta(latest?.pillars.performance, previous?.pillars.performance),
      accessibility: delta(latest?.pillars.accessibility, previous?.pillars.accessibility),
      originality: delta(latest?.originalityScore, previous?.originalityScore)
    },
    topRecurringFailures,
    storageBackend
  };
}
async function recordAuditEvent(input) {
  const entry = {
    id: crypto.randomUUID(),
    orgId: input.orgId.trim(),
    actor: input.actor.trim().slice(0, 200),
    action: input.action.trim().slice(0, 100),
    target: input.target ? redactUrlSecrets(input.target).slice(0, 400) : void 0,
    metadata: input.metadata ? redactObjectStrings(input.metadata) : void 0,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const logs = getAuditLogStore();
  logs.unshift(entry);
  if (logs.length > 500) logs.length = 500;
  const cfg = getSupabaseConfig();
  if (!cfg) return entry;
  try {
    await supabaseFetch(cfg, "audit_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        id: entry.id,
        org_id: entry.orgId,
        actor: entry.actor,
        action: entry.action,
        target: entry.target ?? null,
        metadata: entry.metadata ?? null,
        created_at: entry.createdAt
      })
    });
  } catch (err) {
    console.warn(
      "[db] Audit log Supabase write failed (kept in memory):",
      err instanceof Error ? err.message : String(err)
    );
  }
  return entry;
}
async function listAuditLogs(orgId, limit = 50) {
  const safeOrgId = orgId.trim();
  const capped = Math.max(1, Math.min(200, limit));
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return {
      items: getAuditLogStore().filter((item) => item.orgId === safeOrgId).slice(0, capped),
      storageBackend: "memory"
    };
  }
  try {
    const params = new URLSearchParams();
    params.set("select", "id,org_id,actor,action,target,metadata,created_at");
    params.set("org_id", `eq.${safeOrgId}`);
    params.set("order", "created_at.desc");
    params.set("limit", String(capped));
    const rows = await supabaseFetch(cfg, `audit_logs?${params.toString()}`);
    return {
      items: (rows || []).map((row) => ({
        id: row.id,
        orgId: row.org_id,
        actor: row.actor,
        action: row.action,
        target: row.target ?? void 0,
        metadata: row.metadata ?? void 0,
        createdAt: row.created_at
      })),
      storageBackend: "supabase"
    };
  } catch (err) {
    console.warn(
      "[db] Audit log Supabase read failed, falling back to memory:",
      err instanceof Error ? err.message : String(err)
    );
    return {
      items: getAuditLogStore().filter((item) => item.orgId === safeOrgId).slice(0, capped),
      storageBackend: "memory"
    };
  }
}
async function findOrgAccountByEmail(email) {
  const normalized = email.trim().toLowerCase();
  const cfg = getSupabaseConfig();
  if (cfg) {
    try {
      const params = new URLSearchParams();
      params.set("select", "id,org_id,email,password_hash,role,created_at");
      params.set("email", `eq.${normalized}`);
      params.set("limit", "1");
      const rows = await supabaseFetch(cfg, `org_accounts?${params.toString()}`);
      if (rows && rows[0]) {
        const r = rows[0];
        return {
          id: r.id,
          orgId: r.org_id,
          email: r.email,
          passwordHash: r.password_hash,
          role: r.role,
          createdAt: r.created_at
        };
      }
    } catch {
    }
  }
  return getAccountStore().find((a) => a.email === normalized) ?? null;
}
async function countOrgAccounts() {
  const cfg = getSupabaseConfig();
  if (cfg) {
    try {
      const rows = await supabaseFetch(
        cfg,
        "org_accounts?select=id&limit=1"
      );
      if (Array.isArray(rows) && rows.length > 0) return rows.length;
    } catch {
    }
  }
  return getAccountStore().length;
}
async function createOrgAccount(account) {
  const normalized = {
    ...account,
    email: account.email.trim().toLowerCase()
  };
  const accounts = getAccountStore();
  accounts.push(normalized);
  const cfg = getSupabaseConfig();
  if (cfg) {
    try {
      await supabaseFetch(cfg, "org_accounts", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          id: normalized.id,
          org_id: normalized.orgId,
          email: normalized.email,
          password_hash: normalized.passwordHash,
          role: normalized.role,
          created_at: normalized.createdAt
        })
      });
    } catch (err) {
      console.warn(
        "[db] org_accounts Supabase write failed (kept in memory):",
        err instanceof Error ? err.message : String(err)
      );
    }
  }
  return normalized;
}

// server/diagnostics.ts
import * as cheerio4 from "cheerio";

// server/securityAudit.ts
import * as cheerio3 from "cheerio";
function clampScore(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}
function parseSemver(raw) {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(raw);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}
function isVersionLessThan(actual, target) {
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== target[i]) return actual[i] < target[i];
  }
  return false;
}
function getHostname(rawUrl) {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}
function isExternalAssetUrl(src, pageHost) {
  if (!/^https?:\/\//i.test(src)) return false;
  if (!pageHost) return true;
  try {
    return new URL(src).hostname.toLowerCase() !== pageHost;
  } catch {
    return false;
  }
}
function sanitizeHeaderPreview(value) {
  return value.replace(/\s+/g, " ").trim().slice(0, 140);
}
function runPassiveSecurityAudit(params) {
  const { html, targetUrl, inputMode } = params;
  const headersMap = params.responseHeaders ?? {};
  const hasHeaders = inputMode === "url" && Object.keys(headersMap).length > 0;
  const setCookies = params.setCookies ?? [];
  const httpsEnabled = targetUrl ? /^https:\/\//i.test(targetUrl) : true;
  const pageHost = getHostname(targetUrl);
  const $ = cheerio3.load(html);
  const headers = [];
  const vulnerabilities = [];
  const pushVuln = (v) => {
    if (!vulnerabilities.some((x) => x.id === v.id)) {
      vulnerabilities.push(v);
    }
  };
  if (hasHeaders) {
    if (!httpsEnabled && targetUrl) {
      pushVuln({
        id: "insecure-http-transport",
        title: "Unencrypted HTTP transport",
        severity: "high",
        category: "Transport & Headers",
        reference: "OWASP A02 / CWE-319",
        evidence: `Target responded over plain HTTP (${targetUrl.slice(0, 90)}).`,
        fix: "Serve all pages over HTTPS with a valid TLS certificate and issue 301 redirects from HTTP to HTTPS."
      });
    }
    const hsts = headersMap["strict-transport-security"];
    if (!hsts) {
      headers.push({
        name: "Strict-Transport-Security",
        present: false,
        status: httpsEnabled ? "fail" : "warn",
        value: "Missing",
        recommendation: "Add Strict-Transport-Security: max-age=31536000; includeSubDomains; preload."
      });
      pushVuln({
        id: "missing-hsts",
        title: "Missing HTTP Strict Transport Security (HSTS)",
        severity: "medium",
        category: "Transport & Headers",
        reference: "OWASP A05 / CWE-523",
        evidence: "Response did not include a Strict-Transport-Security header.",
        fix: "Enable HSTS with at least a 6\u201312 month max-age so browsers enforce HTTPS on repeat visits."
      });
    } else {
      const maxAgeMatch = /max-age\s*=\s*(\d+)/i.exec(hsts);
      const maxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : 0;
      const strong = maxAge >= 15552e3;
      headers.push({
        name: "Strict-Transport-Security",
        present: true,
        status: strong ? "pass" : "warn",
        value: sanitizeHeaderPreview(hsts),
        recommendation: strong ? "HSTS enforces HTTPS cleanly." : "Increase max-age to at least 31536000 (1 year)."
      });
      if (!strong) {
        pushVuln({
          id: "weak-hsts",
          title: "Short HSTS max-age duration",
          severity: "low",
          category: "Transport & Headers",
          reference: "OWASP A05 / CWE-523",
          evidence: `HSTS max-age is ${maxAge}s (< 180 days).`,
          fix: "Extend max-age to 31536000 seconds and consider includeSubDomains."
        });
      }
    }
    const csp = headersMap["content-security-policy"];
    if (!csp) {
      headers.push({
        name: "Content-Security-Policy",
        present: false,
        status: "fail",
        value: "Missing",
        recommendation: "Define a strict Content-Security-Policy restricting default-src, script-src, and frame-ancestors."
      });
      pushVuln({
        id: "missing-csp",
        title: "Missing Content-Security-Policy (CSP)",
        severity: "high",
        category: "Transport & Headers",
        reference: "OWASP A05 / CWE-693",
        evidence: "No Content-Security-Policy header was returned by the server.",
        fix: "Roll out a CSP starting in Report-Only mode, restricting script-src to 'self' and trusted CDNs with nonces or hashes."
      });
    } else {
      const hasUnsafeInline = /'unsafe-inline'/i.test(csp);
      const hasUnsafeEval = /'unsafe-eval'/i.test(csp);
      const hasWildcardScript = /script-src[^;]*\s\*/i.test(csp);
      const weakened = hasUnsafeInline || hasUnsafeEval || hasWildcardScript;
      headers.push({
        name: "Content-Security-Policy",
        present: true,
        status: weakened ? "warn" : "pass",
        value: sanitizeHeaderPreview(csp),
        recommendation: weakened ? "Tighten script-src by removing 'unsafe-inline', 'unsafe-eval', and wildcard origins." : "CSP header is configured without obvious unsafe script directives."
      });
      if (hasUnsafeEval || hasWildcardScript) {
        pushVuln({
          id: "weak-csp-script",
          title: "Permissive Content-Security-Policy script directive",
          severity: "medium",
          category: "XSS & Script Surface",
          reference: "OWASP A03 / CWE-693",
          evidence: hasUnsafeEval ? "CSP includes 'unsafe-eval', allowing dynamic code execution." : "CSP script-src permits wildcard (*) origins.",
          fix: "Remove 'unsafe-eval' and wildcard sources from script-src; use nonces or SRI hashes instead."
        });
      } else if (hasUnsafeInline) {
        pushVuln({
          id: "csp-unsafe-inline",
          title: "CSP permits 'unsafe-inline'",
          severity: "low",
          category: "XSS & Script Surface",
          reference: "OWASP A03 / CWE-79",
          evidence: "Content-Security-Policy includes 'unsafe-inline'.",
          fix: "Migrate inline scripts and styles to external files or cryptographic nonces where feasible."
        });
      }
    }
    const xcto = headersMap["x-content-type-options"];
    const xctoPass = xcto?.toLowerCase().includes("nosniff") ?? false;
    headers.push({
      name: "X-Content-Type-Options",
      present: Boolean(xcto),
      status: xctoPass ? "pass" : "fail",
      value: xcto ? sanitizeHeaderPreview(xcto) : "Missing",
      recommendation: xctoPass ? "MIME-type sniffing protection is active." : "Set X-Content-Type-Options: nosniff on all responses."
    });
    if (!xctoPass) {
      pushVuln({
        id: "missing-xcto",
        title: "Missing X-Content-Type-Options: nosniff",
        severity: "low",
        category: "Transport & Headers",
        reference: "OWASP A05 / CWE-16",
        evidence: xcto ? `Unexpected value "${sanitizeHeaderPreview(xcto)}".` : "Header not present.",
        fix: "Configure your server or CDN to send X-Content-Type-Options: nosniff."
      });
    }
    const xfo = headersMap["x-frame-options"];
    const hasFrameAncestors = Boolean(csp && /frame-ancestors/i.test(csp));
    const frameOk = Boolean(xfo) || hasFrameAncestors;
    headers.push({
      name: "X-Frame-Options / frame-ancestors",
      present: frameOk,
      status: frameOk ? "pass" : "warn",
      value: xfo ? sanitizeHeaderPreview(xfo) : hasFrameAncestors ? "Covered by CSP frame-ancestors" : "Missing",
      recommendation: frameOk ? "Clickjacking framing protection is declared." : "Add X-Frame-Options: DENY (or SAMEORIGIN) and CSP frame-ancestors 'self'."
    });
    if (!frameOk) {
      pushVuln({
        id: "missing-clickjacking-protection",
        title: "No clickjacking framing protection",
        severity: "medium",
        category: "Transport & Headers",
        reference: "OWASP A05 / CWE-1021",
        evidence: "Neither X-Frame-Options nor CSP frame-ancestors was sent.",
        fix: "Set X-Frame-Options: SAMEORIGIN and add frame-ancestors 'self' (or 'none') to your CSP."
      });
    }
    const refPol = headersMap["referrer-policy"];
    const refOk = Boolean(refPol) && !/^(unsafe-url|no-referrer-when-downgrade)$/i.test(refPol.trim());
    headers.push({
      name: "Referrer-Policy",
      present: Boolean(refPol),
      status: refOk ? "pass" : "warn",
      value: refPol ? sanitizeHeaderPreview(refPol) : "Missing",
      recommendation: refOk ? "Referrer leakage is constrained." : "Set Referrer-Policy: strict-origin-when-cross-origin."
    });
    const permPol = headersMap["permissions-policy"];
    headers.push({
      name: "Permissions-Policy",
      present: Boolean(permPol),
      status: permPol ? "pass" : "warn",
      value: permPol ? sanitizeHeaderPreview(permPol) : "Missing",
      recommendation: permPol ? "Browser feature permissions are explicitly bounded." : "Add Permissions-Policy to disable unused APIs like camera, microphone, and geolocation."
    });
    const coop = headersMap["cross-origin-opener-policy"];
    headers.push({
      name: "Cross-Origin-Opener-Policy",
      present: Boolean(coop),
      status: coop ? "pass" : "warn",
      value: coop ? sanitizeHeaderPreview(coop) : "Missing",
      recommendation: coop ? "Cross-origin window isolation is configured." : "Consider Cross-Origin-Opener-Policy: same-origin-allow-popups (or same-origin) to isolate browsing contexts."
    });
    const poweredBy = headersMap["x-powered-by"];
    const serverHdr = headersMap["server"];
    const exposesVersion = Boolean(
      poweredBy && poweredBy.trim().length > 0 || serverHdr && /\/\d+\.\d+/.test(serverHdr)
    );
    if (exposesVersion) {
      const disclosed = [
        poweredBy ? `X-Powered-By: ${sanitizeHeaderPreview(poweredBy)}` : "",
        serverHdr && /\/\d+\.\d+/.test(serverHdr) ? `Server: ${sanitizeHeaderPreview(serverHdr)}` : ""
      ].filter(Boolean).join(" \xB7 ");
      pushVuln({
        id: "server-version-disclosure",
        title: "Server or runtime header disclosure",
        severity: "low",
        category: "Information Exposure",
        reference: "OWASP A05 / CWE-200",
        evidence: disclosed,
        fix: 'Strip X-Powered-By (e.g., app.disable("x-powered-by")) and suppress version numbers from the Server header.'
      });
    }
    if (setCookies.length > 0) {
      let missingSecure = 0;
      let missingHttpOnly = 0;
      let missingSameSite = 0;
      for (const cookie of setCookies) {
        if (!/;\s*secure\b/i.test(cookie)) missingSecure++;
        if (!/;\s*httponly\b/i.test(cookie)) missingHttpOnly++;
        if (!/;\s*samesite\s*=/i.test(cookie)) missingSameSite++;
      }
      if (missingSecure > 0 || missingHttpOnly > 0 || missingSameSite > 0) {
        pushVuln({
          id: "cookie-flags-incomplete",
          title: "Incomplete Set-Cookie security flags",
          severity: missingSecure > 0 ? "medium" : "low",
          category: "Cookies & Sessions",
          reference: "OWASP A07 / CWE-614",
          evidence: `Checked ${setCookies.length} Set-Cookie header(s): ${missingSecure} missing Secure, ${missingHttpOnly} missing HttpOnly, ${missingSameSite} missing SameSite (values omitted).`,
          fix: "Set Secure, HttpOnly, and SameSite=Lax (or Strict) on session and authentication cookies."
        });
      }
    }
  } else {
    [
      "Strict-Transport-Security",
      "Content-Security-Policy",
      "X-Content-Type-Options",
      "X-Frame-Options / frame-ancestors",
      "Referrer-Policy",
      "Permissions-Policy",
      "Cross-Origin-Opener-Policy"
    ].forEach((name) => {
      headers.push({
        name,
        present: false,
        status: "not-observed",
        value: "Not observed (HTML/copy input)",
        recommendation: "Run a live URL scan to inspect HTTP response security headers."
      });
    });
  }
  if (httpsEnabled) {
    const mixedUrls = [];
    $("script[src], link[href], img[src], iframe[src]").each((_, el) => {
      const attr = el.tagName === "link" ? $(el).attr("href") : $(el).attr("src");
      if (attr && /^http:\/\//i.test(attr.trim()) && mixedUrls.length < 4) {
        mixedUrls.push(attr.trim().slice(0, 80));
      }
    });
    if (mixedUrls.length > 0) {
      pushVuln({
        id: "mixed-content",
        title: "Mixed content (HTTP resources on HTTPS page)",
        severity: "high",
        category: "Transport & Headers",
        reference: "OWASP A02 / CWE-319",
        evidence: `${mixedUrls.length} subresource(s) use http:// (e.g., ${mixedUrls[0]}).`,
        fix: "Upgrade all embedded script, stylesheet, image, and iframe URLs to https://."
      });
    }
  }
  let externalNoSri = 0;
  let sampleNoSri = "";
  $('script[src], link[rel="stylesheet"][href]').each((_, el) => {
    const src = (el.tagName === "link" ? $(el).attr("href") : $(el).attr("src")) || "";
    if (!isExternalAssetUrl(src, pageHost)) return;
    if (!$(el).attr("integrity")) {
      externalNoSri++;
      if (!sampleNoSri) sampleNoSri = src.slice(0, 80);
    }
  });
  if (externalNoSri > 0) {
    pushVuln({
      id: "missing-sri",
      title: "External assets missing Subresource Integrity (SRI)",
      severity: externalNoSri >= 3 ? "medium" : "low",
      category: "Supply Chain & Integrity",
      reference: "OWASP A08 / CWE-353",
      evidence: `${externalNoSri} external script/stylesheet tag(s) lack an integrity hash (e.g., ${sampleNoSri}).`,
      fix: 'Add integrity="sha384-..." and crossorigin="anonymous" to pinned third-party CDN scripts and styles, or self-host them.'
    });
  }
  const eventAttrs = [
    "onclick",
    "onload",
    "onerror",
    "onmouseover",
    "onfocus",
    "onsubmit",
    "oninput",
    "onchange",
    "onkeydown",
    "onkeyup"
  ];
  let inlineHandlerCount = 0;
  $("*").each((_, el) => {
    if (el.type !== "tag" || !el.attribs) return;
    for (const k of Object.keys(el.attribs)) {
      if (eventAttrs.includes(k.toLowerCase())) inlineHandlerCount++;
    }
  });
  if (inlineHandlerCount > 0) {
    pushVuln({
      id: "inline-event-handlers",
      title: "Inline HTML event handlers detected",
      severity: inlineHandlerCount >= 5 ? "medium" : "low",
      category: "XSS & Script Surface",
      reference: "OWASP A03 / CWE-79",
      evidence: `Found ${inlineHandlerCount} inline on* event attribute(s) in HTML markup.`,
      fix: "Move event listeners into external JavaScript modules using addEventListener so a strict CSP can block inline scripts."
    });
  }
  let inlineScriptsText = "";
  let inlineScriptCount = 0;
  $("script:not([src])").each((_, el) => {
    const type = ($(el).attr("type") || "").toLowerCase();
    if (type === "application/ld+json" || type === "application/json" || type === "importmap") return;
    inlineScriptCount++;
    inlineScriptsText += `
${$(el).html() || ""}`;
  });
  const riskyPatterns = [];
  if (/\beval\s*\(/.test(inlineScriptsText)) riskyPatterns.push("eval()");
  if (/\bnew\s+Function\s*\(/.test(inlineScriptsText)) riskyPatterns.push("new Function()");
  if (/\bdocument\.write\s*\(/.test(inlineScriptsText)) riskyPatterns.push("document.write()");
  if (/\.innerHTML\s*=/.test(inlineScriptsText)) riskyPatterns.push("innerHTML assignment");
  if (/javascript:\s*[^\s"']+/i.test(html)) riskyPatterns.push("javascript: URI");
  if (riskyPatterns.length > 0) {
    pushVuln({
      id: "risky-dom-sinks",
      title: "Potentially unsafe DOM/script patterns in markup",
      severity: riskyPatterns.includes("eval()") || riskyPatterns.includes("new Function()") ? "high" : "medium",
      category: "XSS & Script Surface",
      reference: "OWASP A03 / CWE-79 / CWE-95",
      evidence: `Detected passive pattern(s): ${riskyPatterns.join(", ")} (${inlineScriptCount} inline script block(s)).`,
      fix: "Avoid eval(), new Function(), document.write(), and raw innerHTML assignment; use textContent or a vetted sanitizer like DOMPurify."
    });
  }
  let unsafeBlankLinks = 0;
  $('a[target="_blank"]').each((_, el) => {
    const rel = ($(el).attr("rel") || "").toLowerCase();
    if (!rel.includes("noopener") && !rel.includes("noreferrer")) {
      unsafeBlankLinks++;
    }
  });
  if (unsafeBlankLinks > 0) {
    pushVuln({
      id: "tabnabbing-blank-links",
      title: 'External links missing rel="noopener"',
      severity: "low",
      category: "Forms & Navigation",
      reference: "CWE-1022",
      evidence: `${unsafeBlankLinks} link(s) use target="_blank" without rel="noopener" or "noreferrer".`,
      fix: 'Add rel="noopener noreferrer" to all target="_blank" anchor tags.'
    });
  }
  let insecureForms = 0;
  $("form").each((_, el) => {
    const action = ($(el).attr("action") || "").trim();
    if (/^http:\/\//i.test(action)) insecureForms++;
  });
  if (insecureForms > 0) {
    pushVuln({
      id: "insecure-form-action",
      title: "Form submits over unencrypted HTTP",
      severity: "high",
      category: "Forms & Navigation",
      reference: "OWASP A02 / CWE-319",
      evidence: `${insecureForms} <form> tag(s) target an http:// action URL.`,
      fix: "Change all form action URLs to HTTPS endpoints to protect submitted user data."
    });
  }
  const hasSourceMapHint = /sourceMappingURL=[^\s*]+/i.test(html);
  if (hasSourceMapHint) {
    pushVuln({
      id: "sourcemap-reference",
      title: "Source map comment referenced in HTML",
      severity: "info",
      category: "Information Exposure",
      reference: "CWE-540",
      evidence: "Detected sourceMappingURL comment hint in delivered markup.",
      fix: "Disable public source map comments in production builds or restrict .map access to authenticated monitoring tools."
    });
  }
  const secretHintMatch = /(?:api[_-]?key|secret[_-]?key|access[_-]?token|private[_-]?key)\s*[:=]\s*["']([^"']{8,})["']/i.exec(
    html.replace(/<!--[\s\S]*?-->/g, "")
  );
  if (secretHintMatch) {
    pushVuln({
      id: "possible-client-secret-hint",
      title: "Possible hardcoded key or token pattern in HTML",
      severity: "critical",
      category: "Information Exposure",
      reference: "OWASP A02 / CWE-798",
      evidence: "Found an inline key/token-like assignment pattern in delivered HTML (value redacted for safety).",
      fix: "Move private credentials to server-side environment variables and rotate any key that was exposed publicly."
    });
  }
  const scriptSrcs = [];
  $("script[src]").each((_, el) => {
    const src = $(el).attr("src");
    if (src) scriptSrcs.push(src);
  });
  const libraryChecks = [
    {
      name: "jQuery",
      regex: /jquery[.-](\d+\.\d+(?:\.\d+)?)/i,
      minSafe: [3, 5, 0],
      minLabel: "3.5.0",
      ref: "CWE-1104 (known XSS fixes in >= 3.5.0)"
    },
    {
      name: "Bootstrap JS",
      regex: /bootstrap[.-](?:bundle[.-])?(\d+\.\d+(?:\.\d+)?)/i,
      minSafe: [4, 6, 0],
      minLabel: "4.6.0",
      ref: "CWE-1104 (known XSS fixes in >= 4.6 / 5.x)"
    },
    {
      name: "Lodash",
      regex: /lodash[.-](\d+\.\d+(?:\.\d+)?)/i,
      minSafe: [4, 17, 21],
      minLabel: "4.17.21",
      ref: "CWE-1321 (prototype pollution fixed in 4.17.21)"
    },
    {
      name: "AngularJS (1.x EOL)",
      regex: /angular(?:\.min)?[.-](1\.\d+(?:\.\d+)?)/i,
      minSafe: [2, 0, 0],
      minLabel: "Modern Angular / React / Vue",
      ref: "CWE-1104 (AngularJS 1.x reached end of life)"
    }
  ];
  for (const src of scriptSrcs) {
    for (const lib of libraryChecks) {
      const m = lib.regex.exec(src);
      if (!m) continue;
      const parsed = parseSemver(m[1]);
      if (parsed && isVersionLessThan(parsed, lib.minSafe)) {
        pushVuln({
          id: `outdated-lib-${lib.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          title: `Outdated ${lib.name} detected (${m[1]})`,
          severity: "high",
          category: "Supply Chain & Integrity",
          reference: `OWASP A06 / ${lib.ref}`,
          evidence: `Script URL indicates ${lib.name} v${m[1]}: ${src.slice(0, 90)}`,
          fix: `Upgrade ${lib.name} to ${lib.minLabel} or newer and run npm audit to check transitive packages.`
        });
      }
    }
  }
  const counts = {
    critical: vulnerabilities.filter((v) => v.severity === "critical").length,
    high: vulnerabilities.filter((v) => v.severity === "high").length,
    medium: vulnerabilities.filter((v) => v.severity === "medium").length,
    low: vulnerabilities.filter((v) => v.severity === "low").length,
    info: vulnerabilities.filter((v) => v.severity === "info").length
  };
  const severityRank = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    info: 4
  };
  vulnerabilities.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  const penalty = counts.critical * 28 + counts.high * 15 + counts.medium * 8 + counts.low * 3;
  const score = clampScore(100 - penalty);
  const riskLevel = counts.critical > 0 || score < 45 ? "High" : counts.high >= 2 || score < 65 ? "Elevated" : counts.high >= 1 || counts.medium >= 2 || score < 82 ? "Moderate" : "Low";
  const summary = hasHeaders ? `Passive inspection of HTTPS headers and HTML found ${counts.critical} critical, ${counts.high} high, ${counts.medium} medium, and ${counts.low} low-severity risk signal(s).` : `Passive HTML-only inspection found ${counts.critical} critical, ${counts.high} high, ${counts.medium} medium, and ${counts.low} low-severity risk signal(s). Scan a live URL to include HTTP security headers.`;
  return {
    score,
    grade: scoreToGrade(score),
    riskLevel,
    source: hasHeaders ? "headers+html" : "html-only",
    httpsEnabled,
    summary,
    headers,
    vulnerabilities,
    counts
  };
}

// server/diagnostics.ts
function clamp(n, min = 0, max = 100) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}
function roundMb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0.01;
  return Number(Math.max(0.01, bytes / (1024 * 1024)).toFixed(2));
}
function inspectExtraDomSignals(html) {
  const $ = cheerio4.load(html);
  const imgs = $("img");
  let imagesWithDimensions = 0;
  let imagesWithSrcset = 0;
  let declaredImagePixels = 0;
  imgs.each((_, el) => {
    const w = Number($(el).attr("width"));
    const h = Number($(el).attr("height"));
    if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
      imagesWithDimensions++;
      declaredImagePixels += Math.min(w, 2400) * Math.min(h, 2400);
    }
    if ($(el).attr("srcset")) imagesWithSrcset++;
  });
  const pictureElements = $("picture").length;
  const inlineSvgs = $("svg").length;
  const canvasCount = $("canvas").length;
  const iframeCount = $("iframe").length;
  const videoCount = $("video").length;
  const fontPreloads = $('link[rel="preload" i][as="font" i]').length;
  const hasColorSchemeMeta = $('meta[name="color-scheme" i]').length > 0 || /color-scheme\s*:/i.test(html);
  let inlineStyleBytes = 0;
  $("style").each((_, el) => {
    inlineStyleBytes += Buffer.byteLength($(el).html() || "", "utf8");
  });
  let inlineScriptBytes = 0;
  $("script:not([src])").each((_, el) => {
    inlineScriptBytes += Buffer.byteLength($(el).html() || "", "utf8");
  });
  const customPropMatches = new Set(
    (html.match(/--[a-z][a-z0-9-]{2,32}\s*:/gi) || []).map((s) => s.toLowerCase())
  );
  let renderBlockingScripts = 0;
  $("head script[src]").each((_, el) => {
    const type = ($(el).attr("type") || "").toLowerCase();
    const hasAsync = $(el).attr("async") !== void 0;
    const hasDefer = $(el).attr("defer") !== void 0;
    if (!hasAsync && !hasDefer && type !== "module") {
      renderBlockingScripts++;
    }
  });
  let renderBlockingStyles = 0;
  $('head link[rel~="stylesheet" i]').each((_, el) => {
    const media = ($(el).attr("media") || "").toLowerCase().trim();
    if (media !== "print") renderBlockingStyles++;
  });
  return {
    totalImages: imgs.length,
    imagesWithDimensions,
    imagesWithSrcset,
    declaredImagePixels,
    pictureElements,
    inlineSvgs,
    canvasCount,
    iframeCount,
    videoCount,
    fontPreloads,
    hasColorSchemeMeta,
    inlineStyleBytes,
    inlineScriptBytes,
    cssCustomPropsCount: customPropMatches.size,
    renderBlockingScripts,
    renderBlockingStyles
  };
}
function buildRenderingSpeedReport(metrics, extra, pageSpeed, rendered) {
  const psi = pageSpeed?.source === "pagespeed" ? pageSpeed.mobile ?? pageSpeed.desktop : void 0;
  const rt = rendered?.runtimeTiming;
  const hasMeasuredPsi = Boolean(psi);
  const hasMeasuredRuntime = Boolean(rt && (rt.fcpMs || rt.lcpMs || rt.fpsEstimate));
  const source = hasMeasuredPsi && hasMeasuredRuntime ? "measured" : hasMeasuredPsi || hasMeasuredRuntime ? "mixed" : "estimated";
  const htmlKb = metrics.htmlBytes / 1024;
  const estTtfb = metrics.fetchTimeMs > 0 ? metrics.fetchTimeMs : Math.round(110 + htmlKb * 0.9);
  const estFcp = Math.round(estTtfb + extra.renderBlockingScripts * 190 + extra.renderBlockingStyles * 120 + htmlKb * 2.1);
  const estLcp = Math.round(estFcp + 280 + Math.min(1800, metrics.imageCount * 85 + metrics.domNodes * 0.45));
  const estTbt = Math.round(extra.renderBlockingScripts * 65 + Math.max(0, metrics.externalScripts - 2) * 28 + extra.inlineScriptBytes / 1200);
  const unmeasuredImages = Math.max(0, extra.totalImages - extra.imagesWithDimensions);
  const estCls = Number(Math.min(0.45, unmeasuredImages * 0.035).toFixed(3));
  const ttfbMs = Math.round(rt?.ttfbMs ?? psi?.ttfbMs ?? estTtfb);
  const fcpMs = Math.round(rt?.fcpMs ?? psi?.fcpMs ?? estFcp);
  const lcpMs = Math.round(rt?.lcpMs ?? psi?.lcpMs ?? estLcp);
  const speedIndexMs = psi?.speedIndexMs;
  const inpOrTbtMs = Math.round(psi?.inpOrTbtMs ?? rt?.longTaskTotalMs ?? estTbt);
  const metricType = psi?.metricType ?? "TBT";
  const cls = Number((rt?.cls ?? psi?.cls ?? estCls).toFixed(3));
  const longTaskCount = rt?.longTaskCount ?? (estTbt > 250 ? Math.max(1, Math.round(estTbt / 180)) : 0);
  const longTaskTotalMs = Math.round(rt?.longTaskTotalMs ?? (longTaskCount > 0 ? inpOrTbtMs : 0));
  const timeline = [
    {
      label: "TTFB (First Byte)",
      ms: ttfbMs,
      source: rt?.ttfbMs || psi?.ttfbMs || metrics.fetchTimeMs > 0 ? "measured" : "estimated",
      note: "Server response + initial network arrival."
    },
    {
      label: "First Contentful Paint",
      ms: fcpMs,
      source: rt?.fcpMs || psi?.fcpMs ? "measured" : "estimated",
      note: "First text or image rendered on screen."
    },
    {
      label: "Largest Contentful Paint",
      ms: lcpMs,
      source: rt?.lcpMs || psi?.lcpMs ? "measured" : "estimated",
      note: "Main hero element finished painting."
    }
  ];
  if (typeof speedIndexMs === "number") {
    timeline.push({
      label: "Speed Index",
      ms: speedIndexMs,
      source: "measured",
      note: "Visual completeness progression from Lighthouse."
    });
  }
  if (rt?.domContentLoadedMs) {
    timeline.push({
      label: "DOMContentLoaded",
      ms: Math.round(rt.domContentLoadedMs),
      source: "measured",
      note: "Initial HTML parsed and deferred scripts executed."
    });
  }
  if (rt?.loadEventMs) {
    timeline.push({
      label: "Full Load Event",
      ms: Math.round(rt.loadEventMs),
      source: "measured",
      note: "All stylesheets, images, and frames finished loading."
    });
  }
  const checks = [
    {
      id: "speed-lcp",
      label: "Largest Contentful Paint (LCP)",
      status: lcpMs <= 2500 ? "pass" : lcpMs <= 4e3 ? "warn" : "fail",
      value: `${(lcpMs / 1e3).toFixed(2)}s`,
      target: "\u2264 2.50s",
      detail: hasMeasuredPsi || rt?.lcpMs ? "Measured from live telemetry." : "Estimated from blocking tags & image count."
    },
    {
      id: "speed-fcp",
      label: "First Contentful Paint (FCP)",
      status: fcpMs <= 1800 ? "pass" : fcpMs <= 3e3 ? "warn" : "fail",
      value: `${(fcpMs / 1e3).toFixed(2)}s`,
      target: "\u2264 1.80s",
      detail: hasMeasuredPsi || rt?.fcpMs ? "Measured paint timing." : "Estimated from HTML size & head resources."
    },
    {
      id: "speed-blocking",
      label: "Render-Blocking Head Assets",
      status: extra.renderBlockingScripts === 0 && extra.renderBlockingStyles <= 2 ? "pass" : extra.renderBlockingScripts <= 2 ? "warn" : "fail",
      value: `${extra.renderBlockingScripts} JS \xB7 ${extra.renderBlockingStyles} CSS`,
      target: "0 JS \xB7 \u2264 2 CSS",
      detail: "Synchronous <script> tags in <head> pause HTML parsing and first paint."
    },
    {
      id: "speed-responsiveness",
      label: `Main-Thread Blocking (${metricType})`,
      status: inpOrTbtMs <= 200 ? "pass" : inpOrTbtMs <= 600 ? "warn" : "fail",
      value: `${inpOrTbtMs}ms`,
      target: "\u2264 200ms",
      detail: psi ? "Measured by PageSpeed Insights." : "Estimated from script footprint."
    },
    {
      id: "speed-cls",
      label: "Cumulative Layout Shift (CLS)",
      status: cls <= 0.1 ? "pass" : cls <= 0.25 ? "warn" : "fail",
      value: cls.toFixed(3),
      target: "\u2264 0.100",
      detail: rt?.cls !== void 0 || psi ? "Measured layout stability." : "Estimated from images missing width/height."
    }
  ];
  if (rt?.fpsEstimate !== void 0) {
    checks.push({
      id: "speed-fps",
      label: "Live Frame Rate (Extension Sample)",
      status: rt.fpsEstimate >= 55 ? "pass" : rt.fpsEstimate >= 40 ? "warn" : "fail",
      value: `${Math.round(rt.fpsEstimate)} fps`,
      target: "\u2265 55 fps",
      detail: `Average frame ${rt.avgFrameMs?.toFixed(1) ?? "\u2014"}ms \xB7 p95 ${rt.p95FrameMs?.toFixed(1) ?? "\u2014"}ms \xB7 ${rt.droppedFrames ?? 0} dropped frame(s).`
    });
  }
  const bottlenecks = [];
  if (extra.renderBlockingScripts > 0) {
    bottlenecks.push(
      `${extra.renderBlockingScripts} synchronous <script> tag(s) in <head> delay initial paint \u2014 add defer or type="module".`
    );
  }
  if (extra.renderBlockingStyles > 3) {
    bottlenecks.push(
      `${extra.renderBlockingStyles} blocking stylesheets in <head> \u2014 inline critical CSS and defer non-essential stylesheets.`
    );
  }
  if (lcpMs > 2500) {
    bottlenecks.push(
      `LCP (${(lcpMs / 1e3).toFixed(2)}s) exceeds 2.5s \u2014 preload the hero image/font and compress large media.`
    );
  }
  if (metrics.domNodes > 1200) {
    bottlenecks.push(
      `Large DOM tree (${metrics.domNodes} nodes) increases style recalculation and paint cost.`
    );
  }
  if (inpOrTbtMs > 200) {
    bottlenecks.push(
      `${metricType} (${inpOrTbtMs}ms) indicates main-thread contention \u2014 split heavy JavaScript bundles and defer analytics.`
    );
  }
  if (bottlenecks.length === 0) {
    bottlenecks.push("No major rendering-speed bottlenecks detected in the captured profile.");
  }
  let score;
  if (psi) {
    score = clamp(psi.performanceScore);
  } else {
    const lcpPts = lcpMs <= 2e3 ? 30 : lcpMs <= 2500 ? 26 : lcpMs <= 4e3 ? 17 : 8;
    const fcpPts = fcpMs <= 1400 ? 20 : fcpMs <= 1800 ? 17 : fcpMs <= 3e3 ? 11 : 5;
    const tbtPts = inpOrTbtMs <= 150 ? 20 : inpOrTbtMs <= 300 ? 14 : inpOrTbtMs <= 600 ? 8 : 3;
    const blockPts = extra.renderBlockingScripts === 0 ? 15 : extra.renderBlockingScripts === 1 ? 10 : extra.renderBlockingScripts === 2 ? 6 : 2;
    const clsPts = cls <= 0.05 ? 15 : cls <= 0.1 ? 12 : cls <= 0.25 ? 7 : 2;
    score = clamp(lcpPts + fcpPts + tbtPts + blockPts + clsPts);
  }
  const summary = source === "estimated" ? `Estimated rendering speed score ${score}/100 (LCP ~${(lcpMs / 1e3).toFixed(2)}s, ${extra.renderBlockingScripts} blocking head scripts). Add PAGESPEED_API_KEY or run the Chrome extension for live paint & FPS timings.` : `Measured rendering speed score ${score}/100 (LCP ${(lcpMs / 1e3).toFixed(2)}s, FCP ${(fcpMs / 1e3).toFixed(2)}s, ${metricType} ${inpOrTbtMs}ms).`;
  return {
    score,
    grade: scoreToGrade(score),
    source,
    summary,
    ttfbMs,
    fcpMs,
    lcpMs,
    speedIndexMs,
    inpOrTbtMs,
    metricType,
    cls,
    fpsEstimate: rt?.fpsEstimate,
    avgFrameMs: rt?.avgFrameMs,
    p95FrameMs: rt?.p95FrameMs,
    droppedFrames: rt?.droppedFrames,
    longTaskCount,
    longTaskTotalMs,
    renderBlockingScripts: extra.renderBlockingScripts,
    renderBlockingStyles: extra.renderBlockingStyles,
    frameSamplesMs: rt?.frameSamplesMs ?? [],
    timeline,
    bottlenecks,
    checks
  };
}
function buildRenderingQualityReport(metrics, extra, pageSpeed, rendered) {
  const source = rendered ? "measured" : pageSpeed?.source === "pagespeed" ? "mixed" : "estimated";
  const tapThreshold = rendered?.tapTargetThresholdPx ?? 24;
  const imgDimRatio = extra.totalImages > 0 ? extra.imagesWithDimensions / extra.totalImages : 0;
  const srcsetRatio = extra.totalImages > 0 ? (extra.imagesWithSrcset + extra.pictureElements) / extra.totalImages : 0;
  const lazyRatio = extra.totalImages > 2 ? Math.min(1, metrics.imagesLazyLoaded / Math.max(1, extra.totalImages - 1)) : 1;
  const checks = [
    extra.totalImages === 0 ? {
      id: "rq-img-dimensions",
      label: "Intrinsic Image Dimensions (Reflow Guard)",
      status: "not-applicable",
      value: "N/A",
      target: "100% explicit width/height",
      detail: "No <img> elements found on page (not applicable)."
    } : {
      id: "rq-img-dimensions",
      label: "Intrinsic Image Dimensions (Reflow Guard)",
      status: imgDimRatio >= 0.9 ? "pass" : imgDimRatio >= 0.5 ? "warn" : "fail",
      value: `${extra.imagesWithDimensions}/${extra.totalImages} sized`,
      target: "100% explicit width/height",
      detail: "Reserves layout space before images download, preventing visual jumps."
    },
    extra.totalImages === 0 ? {
      id: "rq-responsive-media",
      label: "Responsive / High-DPI Media (srcset / picture)",
      status: "not-applicable",
      value: "N/A",
      target: "\u2265 60% responsive assets",
      detail: "No <img> elements found on page (not applicable)."
    } : {
      id: "rq-responsive-media",
      label: "Responsive / High-DPI Media (srcset / picture)",
      status: srcsetRatio >= 0.6 ? "pass" : srcsetRatio >= 0.25 ? "warn" : "fail",
      value: `${extra.imagesWithSrcset} srcset \xB7 ${extra.pictureElements} <picture>`,
      target: "\u2265 60% responsive assets",
      detail: "Delivers sharp images at Retina/HiDPI without sending oversized bytes to mobile."
    },
    {
      id: "rq-viewport",
      label: "Responsive Viewport Scaling",
      status: metrics.hasViewport ? "pass" : "fail",
      value: metrics.hasViewport ? "Configured" : "Missing",
      target: "width=device-width, initial-scale=1",
      detail: "Prevents zoomed-out desktop layout rendering on mobile viewports."
    },
    metrics.headingCount === 0 ? {
      id: "rq-typography",
      label: "Typography Scale & Webfont Preloading",
      status: "not-applicable",
      value: "N/A",
      target: "1 H1 \xB7 0 hierarchy skips",
      detail: "No headings detected on page (not applicable)."
    } : {
      id: "rq-typography",
      label: "Typography Scale & Webfont Preloading",
      status: metrics.h1Count === 1 && metrics.headingSkips === 0 ? "pass" : metrics.headingSkips <= 1 ? "warn" : "fail",
      value: `${metrics.h1Count} H1 \xB7 ${metrics.headingSkips} skip(s) \xB7 ${extra.fontPreloads} preload`,
      target: "1 H1 \xB7 0 hierarchy skips",
      detail: rendered ? `${rendered.fontFamilies.length} font family/families sampled (body ${rendered.bodyFontSizePx ?? 16}px).` : "Consistent heading hierarchy reduces visual scanning friction."
    },
    {
      id: "rq-contrast",
      label: "Text Contrast & Color Discipline",
      status: rendered ? rendered.lowContrastNodes === 0 ? "pass" : rendered.lowContrastNodes <= 4 ? "warn" : "fail" : "warn",
      value: rendered ? `${rendered.lowContrastNodes} low-contrast \xB7 min ${rendered.minContrastRatio?.toFixed(2) ?? "\u2014"}:1` : "Needs extension capture",
      target: "\u2265 4.5:1 body \xB7 0 violations",
      detail: rendered ? `${rendered.paletteHexCount} distinct palette tones sampled across visible elements.` : "Use the Chrome extension to measure computed foreground/background contrast ratios."
    },
    rendered ? rendered.totalTapTargets === 0 ? {
      id: "rq-tap-targets",
      label: `Interactive Target Sizing (\u2265${tapThreshold}\xD7${tapThreshold} CSS px approx.)`,
      status: "not-applicable",
      value: "N/A",
      target: `\u2265${tapThreshold}\xD7${tapThreshold} CSS px (SC 2.5.8 automated approx.)`,
      detail: "No visible interactive tap targets found (not applicable). Automated approximation, not a full compliance result."
    } : {
      id: "rq-tap-targets",
      label: `Interactive Target Sizing (\u2265${tapThreshold}\xD7${tapThreshold} CSS px approx.)`,
      status: rendered.smallTapTargets / rendered.totalTapTargets <= 0.1 ? "pass" : rendered.smallTapTargets / rendered.totalTapTargets <= 0.25 ? "warn" : "fail",
      value: `${rendered.smallTapTargets}/${rendered.totalTapTargets} under ${tapThreshold}px`,
      target: `\u2265${tapThreshold}\xD7${tapThreshold} CSS px (SC 2.5.8 automated approx.)`,
      detail: "Automated WCAG 2.2 AA SC 2.5.8 approximation with inline-text and 24px spacing exceptions \u2014 not a full compliance result."
    } : {
      id: "rq-tap-targets",
      label: `Interactive Target Sizing (\u2265${tapThreshold}\xD7${tapThreshold} CSS px approx.)`,
      status: "warn",
      value: "Needs extension capture",
      target: `\u2265${tapThreshold}\xD7${tapThreshold} CSS px (SC 2.5.8 automated approx.)`,
      detail: "Automated approximation of WCAG 2.2 AA SC 2.5.8 requires rendered layout geometry."
    }
  ];
  let earned = 0;
  let total = 0;
  const add = (weight, ratio) => {
    total += weight;
    earned += weight * Math.max(0, Math.min(1, ratio));
  };
  if (extra.totalImages > 0) {
    add(20, imgDimRatio);
    add(15, Math.max(0.3, srcsetRatio));
    if (extra.totalImages > 2) {
      add(10, lazyRatio);
    }
  }
  add(15, metrics.hasViewport ? 1 : 0);
  if (metrics.headingCount > 0) {
    add(15, metrics.h1Count === 1 ? metrics.headingSkips === 0 ? 1 : 0.7 : 0.4);
  }
  if (rendered) {
    add(
      15,
      rendered.lowContrastNodes === 0 ? 1 : rendered.lowContrastNodes <= 4 ? 0.65 : 0.25
    );
    if (rendered.totalTapTargets > 0) {
      add(10, 1 - rendered.smallTapTargets / rendered.totalTapTargets);
    }
  } else {
    add(10, extra.cssCustomPropsCount >= 4 ? 0.85 : 0.65);
    add(15, extra.hasColorSchemeMeta ? 0.9 : 0.72);
  }
  const score = total > 0 ? clamp(earned / total * 100) : 0;
  const summary = source === "measured" ? `Visual rendering quality scored ${score}/100 from computed styles, contrast sampling, image geometry, and 24\xD724 CSS px tap-target approximations.` : `Structural rendering quality scored ${score}/100 from applicable image dimensions, responsive media hints, typography hierarchy, and viewport tags. Capture via Chrome extension for computed contrast & palette scoring.`;
  return {
    score,
    grade: scoreToGrade(score),
    source,
    summary,
    checks,
    assetStats: {
      totalImages: extra.totalImages,
      imagesWithDimensions: extra.imagesWithDimensions,
      imagesWithSrcset: extra.imagesWithSrcset,
      pictureElements: extra.pictureElements,
      lazyImages: metrics.imagesLazyLoaded,
      inlineSvgs: extra.inlineSvgs,
      fontPreloads: extra.fontPreloads,
      cssCustomPropsCount: extra.cssCustomPropsCount,
      hasColorSchemeMeta: extra.hasColorSchemeMeta,
      paletteCount: rendered?.paletteHexCount,
      fontFamilyCount: rendered?.fontFamilies.length,
      minContrastRatio: rendered?.minContrastRatio,
      lowContrastNodes: rendered?.lowContrastNodes,
      smallTapTargets: rendered?.smallTapTargets,
      totalTapTargets: rendered?.totalTapTargets
    }
  };
}
function buildMemoryConsumptionReport(metrics, extra, pageSpeed, rendered) {
  const mem = rendered?.memoryTelemetry;
  const hasRealHeap = Boolean(mem?.source === "chromium-performance-memory" && typeof mem.usedJsHeapMb === "number");
  const domBytes = metrics.domNodes * 1850 + metrics.maxDomDepth * 800;
  const psiTotalKb = pageSpeed?.mobile?.totalByteWeightKb ?? pageSpeed?.desktop?.totalByteWeightKb;
  const scriptBytes = extra.inlineScriptBytes * 6 + metrics.externalScripts * (psiTotalKb ? Math.min(25e5, psiTotalKb * 1024 / Math.max(2, metrics.externalScripts) * 1.9) : 95e4) + 65e4;
  const styleBytes = extra.inlineStyleBytes * 4 + metrics.stylesheetCount * 22e4 + (mem?.styleRuleCount ?? 0) * 180;
  const unmeasuredImages = Math.max(0, extra.totalImages - extra.imagesWithDimensions);
  const imageBitmapBytes = extra.declaredImagePixels * 4 + unmeasuredImages * 640 * 480 * 4 + extra.inlineSvgs * 14e3;
  const embedBytes = extra.canvasCount * 45e5 + extra.iframeCount * 14e6 + extra.videoCount * 12e6;
  const totalEstimatedBytes = domBytes + scriptBytes + styleBytes + imageBitmapBytes + embedBytes;
  const estimatedTotalMb = Number(roundMb(totalEstimatedBytes).toFixed(1));
  const segments = [
    {
      id: "dom",
      label: "DOM Tree & Layout",
      bytes: domBytes,
      detail: `${metrics.domNodes} nodes (max depth ${metrics.maxDomDepth})`
    },
    {
      id: "scripts",
      label: "JavaScript Runtime",
      bytes: scriptBytes,
      detail: `${metrics.externalScripts} external + ${(extra.inlineScriptBytes / 1024).toFixed(1)} KB inline scripts`
    },
    {
      id: "styles",
      label: "CSSOM & Stylesheets",
      bytes: styleBytes,
      detail: `${metrics.stylesheetCount} stylesheet(s) + ${(extra.inlineStyleBytes / 1024).toFixed(1)} KB inline CSS`
    },
    {
      id: "media",
      label: "Decoded Images & SVGs",
      bytes: imageBitmapBytes,
      detail: `${extra.totalImages} image(s) \xB7 ${extra.inlineSvgs} inline SVG(s)`
    },
    {
      id: "embeds",
      label: "Canvas, Video & Iframes",
      bytes: embedBytes,
      detail: `${extra.canvasCount} canvas \xB7 ${extra.videoCount} video \xB7 ${extra.iframeCount} iframe(s)`
    }
  ];
  const breakdown = segments.map((s) => ({
    id: s.id,
    label: s.label,
    mb: roundMb(s.bytes),
    sharePct: Math.round(s.bytes / Math.max(1, totalEstimatedBytes) * 100),
    detail: s.detail
  }));
  const effectiveMb = hasRealHeap && mem?.usedJsHeapMb ? mem.usedJsHeapMb : estimatedTotalMb;
  const pressureLevel = effectiveMb <= 35 ? "Low" : effectiveMb <= 75 ? "Moderate" : effectiveMb <= 140 ? "High" : "Critical";
  const heavyDrivers = [];
  if (extra.iframeCount > 0) {
    heavyDrivers.push(`${extra.iframeCount} embedded <iframe> context(s) allocate separate browsing processes.`);
  }
  if (extra.canvasCount > 0) {
    heavyDrivers.push(`${extra.canvasCount} <canvas> element(s) consume GPU/CPU bitmap backing memory.`);
  }
  if (extra.totalImages >= 12) {
    heavyDrivers.push(`${extra.totalImages} images can expand significantly in RAM once decoded as RGBA bitmaps.`);
  }
  if (metrics.domNodes > 1e3) {
    heavyDrivers.push(`DOM tree contains ${metrics.domNodes} nodes (depth ${metrics.maxDomDepth}), raising layout memory.`);
  }
  if (metrics.externalScripts > 10) {
    heavyDrivers.push(`${metrics.externalScripts} external scripts enlarge parsed bytecode and JS heap pressure.`);
  }
  if (heavyDrivers.length === 0) {
    heavyDrivers.push("Lightweight DOM, media, and script footprint with no heavy memory outliers.");
  }
  const recommendations = [];
  if (extra.totalImages > 4 && metrics.imagesLazyLoaded < extra.totalImages - 2) {
    recommendations.push('Add loading="lazy" and decoding="async" to below-the-fold images.');
  }
  if (extra.iframeCount > 0) {
    recommendations.push('Lazy-load third-party iframes using loading="lazy" or click-to-load facades.');
  }
  if (metrics.domNodes > 1e3) {
    recommendations.push("Virtualize long feeds/tables and flatten deeply nested wrapper divs.");
  }
  if (metrics.externalScripts > 8) {
    recommendations.push("Audit third-party scripts and code-split route bundles to trim JS heap usage.");
  }
  if (recommendations.length === 0) {
    recommendations.push("Current page keeps DOM and decoded asset memory lean across desktop and mobile devices.");
  }
  const score = effectiveMb <= 20 ? 96 : effectiveMb <= 35 ? 88 : effectiveMb <= 60 ? 76 : effectiveMb <= 95 ? 62 : effectiveMb <= 140 ? 48 : 32;
  const summary = hasRealHeap && mem?.usedJsHeapMb ? `Measured Chromium JS heap: ${mem.usedJsHeapMb.toFixed(1)} MB used (${mem.totalJsHeapMb?.toFixed(1) ?? "\u2014"} MB allocated), plus ${estimatedTotalMb.toFixed(1)} MB estimated total DOM & media footprint (${pressureLevel} pressure).` : `Estimated total page memory footprint: ${estimatedTotalMb.toFixed(1)} MB (${pressureLevel} pressure) modeled from ${metrics.domNodes} DOM nodes, ${extra.totalImages} images, and ${metrics.externalScripts} external scripts. Run the Chrome extension for live Chromium JS heap telemetry.`;
  return {
    score,
    grade: scoreToGrade(score),
    pressureLevel,
    source: hasRealHeap ? "measured-heap" : "estimated-footprint",
    summary,
    usedJsHeapMb: mem?.usedJsHeapMb,
    totalJsHeapMb: mem?.totalJsHeapMb,
    jsHeapLimitMb: mem?.jsHeapLimitMb,
    estimatedTotalMb,
    domNodes: metrics.domNodes,
    maxDomDepth: metrics.maxDomDepth,
    breakdown,
    heavyDrivers,
    recommendations
  };
}
function buildTechnicalDiagnostics(params) {
  const extra = inspectExtraDomSignals(params.html);
  return {
    computedAt: (/* @__PURE__ */ new Date()).toISOString(),
    renderingSpeed: buildRenderingSpeedReport(
      params.metrics,
      extra,
      params.pageSpeed,
      params.renderedMetrics
    ),
    renderingQuality: buildRenderingQualityReport(
      params.metrics,
      extra,
      params.pageSpeed,
      params.renderedMetrics
    ),
    memory: buildMemoryConsumptionReport(
      params.metrics,
      extra,
      params.pageSpeed,
      params.renderedMetrics
    ),
    security: runPassiveSecurityAudit({
      html: params.html,
      targetUrl: params.targetUrl,
      responseHeaders: params.responseHeaders,
      setCookies: params.setCookies,
      inputMode: params.inputMode
    })
  };
}

// server/errors.ts
var AppHttpError = class extends Error {
  constructor(statusCode, message, code = "APP_ERROR", details) {
    super(message);
    this.name = "AppHttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
};
function badRequest(message, code = "INVALID_INPUT", details) {
  return new AppHttpError(400, message, code, details);
}
function unauthorized(message = "Authentication required. Please sign in to continue.", code = "UNAUTHORIZED") {
  return new AppHttpError(401, message, code);
}
function forbidden(message = "You do not have permission to perform this action.", code = "FORBIDDEN") {
  return new AppHttpError(403, message, code);
}
function notFound(message = "The requested resource was not found.", code = "NOT_FOUND") {
  return new AppHttpError(404, message, code);
}
function conflict(message, code = "CONFLICT") {
  return new AppHttpError(409, message, code);
}
function unprocessableEntity(message, code = "UNSCORABLE_PAGE", details) {
  return new AppHttpError(422, message, code, details);
}
function tooManyRequests(message, retryAfterSeconds) {
  return new AppHttpError(429, message, "RATE_LIMITED", {
    retryAfterSeconds
  });
}
function badGateway(message, code = "UPSTREAM_FAILURE") {
  return new AppHttpError(502, message, code);
}
function scrubSensitiveErrorText(input) {
  if (!input) return "Unexpected server error.";
  let cleaned = redactSecretsOnly(input);
  cleaned = cleaned.replace(/\s+at\s+[^\n]+/g, "");
  cleaned = cleaned.replace(/(?:\/[a-zA-Z0-9._-]+){2,}\.(?:ts|js|mjs|cjs|tsx|jsx)(?::\d+){0,2}/g, "[internal]");
  cleaned = cleaned.replace(/\r?\n/g, " ").trim();
  return cleaned.slice(0, 320) || "Unexpected server error.";
}
function toHttpErrorResponse(err) {
  if (err instanceof AppHttpError) {
    return {
      statusCode: err.statusCode,
      body: {
        error: scrubSensitiveErrorText(err.message),
        code: err.code,
        ...err.details ?? {}
      }
    };
  }
  if (err && typeof err === "object") {
    const bodyErr = err;
    const status = typeof bodyErr.statusCode === "number" ? bodyErr.statusCode : typeof bodyErr.status === "number" ? bodyErr.status : void 0;
    if (bodyErr.type === "entity.parse.failed" || err instanceof SyntaxError && status === 400) {
      return {
        statusCode: 400,
        body: {
          error: "Invalid JSON request body. Check the payload syntax and try again.",
          code: "INVALID_JSON"
        }
      };
    }
    if (bodyErr.type === "entity.too.large" || status === 413) {
      return {
        statusCode: 413,
        body: {
          error: "Request payload is too large. Reduce the pasted HTML size or scan a URL instead.",
          code: "PAYLOAD_TOO_LARGE"
        }
      };
    }
  }
  const raw = err instanceof Error ? err.message : "";
  if (raw) {
    console.error("[api] Unhandled server error:", scrubSensitiveErrorText(raw));
  }
  return {
    statusCode: 500,
    body: {
      error: "An unexpected server error occurred. Please try again shortly.",
      code: "INTERNAL_ERROR"
    }
  };
}

// server/gemini.ts
import { GoogleGenAI } from "@google/genai";
import crypto2 from "node:crypto";

// server/originality.ts
var WRITING_STYLE_NOTE = "These describe writing style. They cannot tell who or what wrote the text.";
var ORIGINALITY_DISCLAIMER = "These describe writing style. They cannot tell who or what wrote the text. Technical documentation, legal copy, and templated marketing pages can score differently; review highlighted passages and web matches in context.";
function normalizeForMatch(input) {
  return input.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function verifySentencesAgainstSource(sentences, sourceText) {
  const normalizedSource = normalizeForMatch(sourceText);
  if (!normalizedSource) {
    return { verified: [], droppedCount: sentences.length };
  }
  const verified = [];
  let droppedCount = 0;
  for (const item of sentences) {
    const candidate = normalizeForMatch(item.text);
    if (candidate.length < 10) {
      droppedCount++;
      continue;
    }
    if (normalizedSource.includes(candidate)) {
      verified.push(item);
      continue;
    }
    const tokens = candidate.split(" ").filter(Boolean);
    if (tokens.length >= 6) {
      const prefix = tokens.slice(0, Math.max(5, Math.floor(tokens.length * 0.75))).join(" ");
      if (normalizedSource.includes(prefix)) {
        verified.push(item);
        continue;
      }
    }
    droppedCount++;
  }
  return { verified, droppedCount };
}
function chunkTextForSearch(rawText, maxChunks = 4) {
  const cleaned = rawText.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const sentences = cleaned.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 10);
  if (sentences.length === 0) return [];
  const indices = [];
  if (sentences.length <= maxChunks) {
    for (let i = 0; i < sentences.length; i++) indices.push(i);
  } else {
    const step = (sentences.length - 1) / (maxChunks - 1);
    for (let i = 0; i < maxChunks; i++) {
      indices.push(Math.round(i * step));
    }
  }
  const chunks = [];
  const seen = /* @__PURE__ */ new Set();
  for (const idx of indices) {
    const words = sentences[idx].replace(/["“”]/g, "").split(/\s+/).filter(Boolean).slice(0, 15);
    if (words.length < 8) continue;
    const chunk = words.join(" ");
    const key = chunk.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      chunks.push(chunk);
    }
  }
  return chunks;
}
var STOP = /* @__PURE__ */ new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "are",
  "was",
  "were",
  "your",
  "our",
  "their",
  "have",
  "has",
  "had",
  "will",
  "would",
  "into",
  "about",
  "more",
  "than",
  "then",
  "when",
  "where",
  "what",
  "which",
  "also",
  "can",
  "not"
]);
function computeTokenSimilarityPct(chunk, snippet) {
  const tokenize = (s) => new Set(
    normalizeForMatch(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w))
  );
  const a = tokenize(chunk);
  const b = tokenize(snippet);
  if (a.size === 0 || b.size === 0) return 0;
  let overlap = 0;
  for (const token of a) {
    if (b.has(token)) overlap++;
  }
  const normalizedChunk = normalizeForMatch(chunk);
  const normalizedSnippet = normalizeForMatch(snippet);
  if (normalizedSnippet.includes(normalizedChunk.slice(0, 42))) {
    return 100;
  }
  const containment = overlap / a.size;
  return Math.min(100, Math.round(containment * 100));
}
function sameSiteHost(urlA, urlB) {
  if (!urlA || !urlB) return false;
  try {
    return new URL(urlA).hostname.replace(/^www\./, "") === new URL(urlB).hostname.replace(/^www\./, "");
  } catch {
    return false;
  }
}
async function searchWebForMatches(text, excludeUrl) {
  const apiKey = process.env.SEARCH_API_KEY?.trim();
  const cseId = process.env.SEARCH_ENGINE_ID?.trim();
  const preferred = (process.env.SEARCH_PROVIDER || "").trim().toLowerCase();
  if (!apiKey) {
    return { provider: "none", matches: [] };
  }
  let provider;
  if (preferred === "tavily" || !preferred && apiKey.startsWith("tvly-")) {
    provider = "tavily";
  } else if (preferred === "serper") {
    provider = "serper";
  } else if (preferred === "google" || preferred !== "brave" && Boolean(cseId)) {
    provider = cseId ? "google-cse" : "serper";
  } else {
    provider = "brave";
  }
  const safeText = redactSensitiveText(text);
  const chunks = chunkTextForSearch(safeText, 3);
  if (chunks.length === 0) {
    return { provider, matches: [] };
  }
  const seenUrls = /* @__PURE__ */ new Set();
  const matches = [];
  const chunkTimeoutMs = process.env.VERCEL === "1" ? 3500 : 7e3;
  const chunkResults = await Promise.allSettled(
    chunks.map(async (chunk) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), chunkTimeoutMs);
      try {
        let candidates = [];
        if (provider === "tavily") {
          const res = await fetch("https://api.tavily.com/search", {
            method: "POST",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              query: `"${chunk}"`,
              max_results: 3,
              search_depth: "basic"
            })
          });
          if (!res.ok) return { chunk, candidates };
          const json = await res.json();
          candidates = (json.results || []).filter((item) => Boolean(item.url)).map((item) => ({
            url: item.url || "",
            title: item.title || item.url || "",
            snippet: item.content || ""
          }));
        } else if (provider === "serper") {
          const res = await fetch("https://google.serper.dev/search", {
            method: "POST",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
              "X-API-KEY": apiKey
            },
            body: JSON.stringify({
              q: `"${chunk}"`,
              num: 3
            })
          });
          if (!res.ok) return { chunk, candidates };
          const json = await res.json();
          candidates = (json.organic || []).filter((item) => Boolean(item.link)).map((item) => ({
            url: item.link || "",
            title: item.title || item.link || "",
            snippet: item.snippet || ""
          }));
        } else if (provider === "google-cse" && cseId) {
          const endpoint = new URL("https://www.googleapis.com/customsearch/v1");
          endpoint.searchParams.set("key", apiKey);
          endpoint.searchParams.set("cx", cseId);
          endpoint.searchParams.set("q", `"${chunk}"`);
          endpoint.searchParams.set("num", "3");
          const res = await fetch(endpoint.toString(), { signal: controller.signal });
          if (!res.ok) return { chunk, candidates };
          const json = await res.json();
          candidates = (json.items || []).filter((item) => Boolean(item.link)).map((item) => ({
            url: item.link || "",
            title: item.title || item.link || "",
            snippet: item.snippet || ""
          }));
        } else {
          const endpoint = new URL("https://api.search.brave.com/res/v1/web/search");
          endpoint.searchParams.set("q", `"${chunk}"`);
          endpoint.searchParams.set("count", "3");
          const res = await fetch(endpoint.toString(), {
            signal: controller.signal,
            headers: {
              Accept: "application/json",
              "X-Subscription-Token": apiKey
            }
          });
          if (!res.ok) return { chunk, candidates };
          const json = await res.json();
          candidates = (json.web?.results || []).filter((item) => Boolean(item.url)).map((item) => ({
            url: item.url || "",
            title: item.title || item.url || "",
            snippet: item.description || ""
          }));
        }
        return { chunk, candidates };
      } catch {
        return { chunk, candidates: [] };
      } finally {
        clearTimeout(timer);
      }
    })
  );
  for (const res of chunkResults) {
    if (res.status !== "fulfilled") continue;
    const { chunk, candidates } = res.value;
    for (const item of candidates) {
      if (!item.url || seenUrls.has(item.url)) continue;
      if (sameSiteHost(item.url, excludeUrl)) continue;
      const similarityPct = computeTokenSimilarityPct(chunk, `${item.title} ${item.snippet}`);
      if (similarityPct < 30) continue;
      seenUrls.add(item.url);
      matches.push({
        query: chunk,
        matchedUrl: item.url,
        title: item.title.slice(0, 140),
        snippet: item.snippet.slice(0, 260),
        similarityPct
      });
    }
  }
  matches.sort((a, b) => b.similarityPct - a.similarityPct);
  return { provider, matches: matches.slice(0, 8) };
}

// server/tapTargets.ts
var TAP_TARGET_MIN_CSS_PX = 24;
var TAP_TARGET_APPROXIMATION_NOTE = "Automated approximation of WCAG 2.2 AA (SC 2.5.8, 24\xD724 CSS px with inline text & spacing exceptions) \u2014 not a full compliance result.";
function circleIntersectsRect(cx, cy, radius, rect) {
  const closestX = Math.max(rect.left, Math.min(cx, rect.right));
  const closestY = Math.max(rect.top, Math.min(cy, rect.bottom));
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < radius * radius - 1e-6;
}
function circlesIntersect(ax, ay, bx, by, diameter) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy < diameter * diameter - 1e-6;
}
function evaluateTapTargets(rawTargets, minSizePx = TAP_TARGET_MIN_CSS_PX) {
  const targets = rawTargets.filter(
    (t) => Number.isFinite(t.width) && Number.isFinite(t.height) && t.width > 0 && t.height > 0
  );
  const radius = minSizePx / 2;
  const centers = targets.map((t) => ({
    cx: Number.isFinite(t.left) && Number.isFinite(t.right) ? (t.left + t.right) / 2 : t.left + t.width / 2,
    cy: Number.isFinite(t.top) && Number.isFinite(t.bottom) ? (t.top + t.bottom) / 2 : t.top + t.height / 2,
    isUndersized: t.width < minSizePx || t.height < minSizePx,
    normalized: {
      ...t,
      right: Number.isFinite(t.right) ? t.right : t.left + t.width,
      bottom: Number.isFinite(t.bottom) ? t.bottom : t.top + t.height
    }
  }));
  let smallTapTargets = 0;
  let exemptInlineTapTargets = 0;
  let exemptSpacingTapTargets = 0;
  for (let i = 0; i < centers.length; i++) {
    const cur = centers[i];
    if (!cur.isUndersized) {
      continue;
    }
    if (cur.normalized.isInlineInText) {
      exemptInlineTapTargets += 1;
      continue;
    }
    let hasClearance = true;
    for (let j = 0; j < centers.length; j++) {
      if (i === j) continue;
      const other = centers[j];
      if (circleIntersectsRect(cur.cx, cur.cy, radius, other.normalized)) {
        hasClearance = false;
        break;
      }
      if (other.isUndersized && !other.normalized.isInlineInText && circlesIntersect(cur.cx, cur.cy, other.cx, other.cy, minSizePx)) {
        hasClearance = false;
        break;
      }
    }
    if (hasClearance) {
      exemptSpacingTapTargets += 1;
    } else {
      smallTapTargets += 1;
    }
  }
  return {
    totalTapTargets: centers.length,
    smallTapTargets,
    exemptInlineTapTargets,
    exemptSpacingTapTargets,
    passingTapTargets: Math.max(0, centers.length - smallTapTargets)
  };
}

// server/scoring.ts
function clamp2(n, min = 0, max = 100) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}
function ratioCheck(params) {
  const safeRatio = Number.isFinite(params.ratio) ? params.ratio : 0;
  const r = Math.max(0, Math.min(1, safeRatio));
  const pointsEarned = Number((r * params.weight).toFixed(2));
  const warnAt = params.warnThreshold ?? 0.6;
  const status = r >= 0.99 ? "pass" : r >= warnAt ? "warn" : "fail";
  return {
    id: params.id,
    label: params.label,
    weight: params.weight,
    passed: status === "pass",
    status,
    evidence: params.evidence,
    pointsEarned
  };
}
function notApplicableCheck(params) {
  return {
    id: params.id,
    label: params.label,
    weight: 0,
    passed: false,
    status: "not-applicable",
    evidence: params.evidence,
    pointsEarned: 0
  };
}
function finalizePillar(id, name, shortName, checks, source, extraNote) {
  const applicable = checks.filter((c) => c.status !== "not-applicable");
  const excluded = checks.filter((c) => c.status === "not-applicable");
  const totalWeight = applicable.reduce((sum, c) => sum + c.weight, 0);
  const earned = applicable.reduce((sum, c) => sum + c.pointsEarned, 0);
  const score = totalWeight > 0 ? clamp2(earned / totalWeight * 100) : null;
  const breakdown = applicable.map((c) => `${c.id}:${c.pointsEarned.toFixed(1)}/${c.weight}`).join(", ");
  const excludedNote = excluded.length ? ` Excluded N/A [${excluded.map((c) => c.id).join(", ")}].` : "";
  const calculationNote = score === null ? `v${SCORING_VERSION} weighted rubric (${source}): no applicable checks \u2014 pillar marked N/A.${excludedNote}${extraNote ? ` ${extraNote}` : ""}` : `v${SCORING_VERSION} weighted rubric (${source}): sum(${earned.toFixed(1)}) / ${totalWeight} \xD7 100 = ${score}. Checks [${breakdown}].${excludedNote}${extraNote ? ` ${extraNote}` : ""}`;
  return {
    id,
    name,
    shortName,
    score,
    grade: scoreToGrade(score),
    checks,
    calculationNote,
    source
  };
}
function scoreUiUx(m, rendered) {
  const checks = [];
  checks.push(
    ratioCheck({
      id: "viewport-meta",
      label: "Mobile viewport meta configured",
      weight: 20,
      ratio: m.hasViewport ? 1 : 0,
      evidence: m.hasViewport ? 'Found <meta name="viewport">.' : 'Missing <meta name="viewport"> tag.'
    })
  );
  if (m.headingCount === 0) {
    checks.push(
      notApplicableCheck({
        id: "single-h1",
        label: "Exactly one primary H1 heading",
        weight: 20,
        evidence: "No heading elements found on page (not applicable)."
      })
    );
  } else {
    const h1Ratio = m.h1Count === 1 ? 1 : m.h1Count > 1 ? 0.55 : 0;
    checks.push(
      ratioCheck({
        id: "single-h1",
        label: "Exactly one primary H1 heading",
        weight: 20,
        ratio: h1Ratio,
        evidence: `Detected ${m.h1Count} H1 tag(s) across ${m.headingCount} total headings.`
      })
    );
  }
  const navLandmarks = ["header", "nav", "main", "footer"].filter(
    (tag) => m.landmarks.includes(tag)
  );
  checks.push(
    ratioCheck({
      id: "semantic-landmarks",
      label: "Semantic page landmarks (header, nav, main, footer)",
      weight: 15,
      ratio: Math.min(1, navLandmarks.length / 3),
      evidence: navLandmarks.length ? `Present landmarks: ${navLandmarks.join(", ")}.` : "No header/nav/main/footer landmarks found."
    })
  );
  if (m.linkCount + m.buttonCount === 0) {
    checks.push(
      notApplicableCheck({
        id: "labeled-controls",
        label: "Links and buttons have clear labels",
        weight: 20,
        evidence: "No links or buttons detected on page (not applicable)."
      })
    );
  } else {
    const interactiveTotal = m.linkCount + m.buttonCount;
    const emptyRatio = m.emptyInteractiveCount / interactiveTotal;
    checks.push(
      ratioCheck({
        id: "labeled-controls",
        label: "Links and buttons have clear labels",
        weight: 20,
        ratio: Math.max(0, 1 - emptyRatio * 2),
        evidence: `${m.emptyInteractiveCount} unlabeled control(s) out of ${m.linkCount} links and ${m.buttonCount} buttons.`
      })
    );
  }
  const wordRatio = m.wordCount >= 120 ? 1 : m.wordCount >= 40 ? 0.7 : m.wordCount >= 15 ? 0.4 : 0;
  checks.push(
    ratioCheck({
      id: "content-density",
      label: "Substantive visible copy for user orientation",
      weight: 10,
      ratio: wordRatio,
      evidence: `${m.wordCount} visible word(s) extracted.`
    })
  );
  if (rendered) {
    const threshold = rendered.tapTargetThresholdPx ?? TAP_TARGET_MIN_CSS_PX;
    if (rendered.totalTapTargets === 0) {
      checks.push(
        notApplicableCheck({
          id: "tap-targets",
          label: `Interactive tap targets meet \u2265${threshold}\xD7${threshold} CSS px (automated approx.)`,
          weight: 15,
          evidence: `No visible interactive tap targets detected (not applicable). ${TAP_TARGET_APPROXIMATION_NOTE}`
        })
      );
    } else {
      const validTargets = Math.max(0, rendered.totalTapTargets - rendered.smallTapTargets);
      const inlineEx = rendered.exemptInlineTapTargets ?? 0;
      const spacingEx = rendered.exemptSpacingTapTargets ?? 0;
      const exemptParts = [];
      if (inlineEx > 0) exemptParts.push(`${inlineEx} inline text`);
      if (spacingEx > 0) exemptParts.push(`${spacingEx} spaced \u2265${threshold}px`);
      const exemptText = exemptParts.length ? ` (exempted under SC 2.5.8: ${exemptParts.join(", ")})` : "";
      checks.push(
        ratioCheck({
          id: "tap-targets",
          label: `Interactive tap targets meet \u2265${threshold}\xD7${threshold} CSS px (automated approx.)`,
          weight: 15,
          ratio: validTargets / rendered.totalTapTargets,
          evidence: `${rendered.smallTapTargets} of ${rendered.totalTapTargets} measured tap targets were under ${threshold}\xD7${threshold} CSS px without an inline/spacing exception${exemptText}. ${TAP_TARGET_APPROXIMATION_NOTE}`
        })
      );
    }
  } else if (m.linkCount + m.buttonCount === 0) {
    checks.push(
      notApplicableCheck({
        id: "skip-link",
        label: "Keyboard skip navigation link available",
        weight: 15,
        evidence: "No interactive links or buttons present to test skip navigation (not applicable)."
      })
    );
  } else {
    checks.push(
      ratioCheck({
        id: "skip-link",
        label: "Keyboard skip navigation link available",
        weight: 15,
        ratio: m.hasSkipLink ? 1 : m.landmarks.includes("main") ? 0.65 : 0.25,
        evidence: m.hasSkipLink ? "Skip-to-content link present." : "No skip link detected (extension/rendered scan also checks 24\xD724 CSS px tap targets)."
      })
    );
  }
  return finalizePillar(
    "uiux",
    "UI / UX Clarity",
    "UI/UX",
    checks,
    rendered ? "measured" : "mixed",
    rendered ? "Includes automated 24\xD724 CSS px tap-target approximation (WCAG 2.2 AA SC 2.5.8)." : "Estimated without rendered tap-target geometry."
  );
}
function scorePracticality(m) {
  const checks = [];
  const titleLen = m.title.trim().length;
  const titleRatio = titleLen >= 18 && titleLen <= 70 ? 1 : titleLen >= 8 && titleLen <= 90 ? 0.7 : titleLen > 0 ? 0.4 : 0;
  checks.push(
    ratioCheck({
      id: "page-title",
      label: "Descriptive <title> (18\u201370 characters)",
      weight: 20,
      ratio: titleRatio,
      evidence: `Title length is ${titleLen} character(s): "${m.title.slice(0, 60)}".`
    })
  );
  const descLen = m.metaDescription.trim().length;
  const descRatio = descLen >= 90 && descLen <= 170 ? 1 : descLen >= 40 && descLen <= 210 ? 0.7 : descLen > 0 ? 0.45 : 0;
  checks.push(
    ratioCheck({
      id: "meta-description",
      label: "Search meta description present (90\u2013170 chars)",
      weight: 25,
      ratio: descRatio,
      evidence: descLen > 0 ? `Meta description is ${descLen} characters.` : 'Missing <meta name="description">.'
    })
  );
  checks.push(
    ratioCheck({
      id: "canonical-url",
      label: "Canonical URL defined",
      weight: 15,
      ratio: m.hasCanonical ? 1 : 0,
      evidence: m.hasCanonical ? 'Found <link rel="canonical">.' : 'Missing <link rel="canonical"> tag.'
    })
  );
  checks.push(
    ratioCheck({
      id: "open-graph",
      label: "OpenGraph preview tags configured",
      weight: 15,
      ratio: m.hasOpenGraph ? 1 : 0,
      evidence: m.hasOpenGraph ? "Found og:title / og:description metadata." : "Missing OpenGraph social preview metadata."
    })
  );
  const actionCount = m.linkCount + m.buttonCount;
  checks.push(
    ratioCheck({
      id: "actionable-elements",
      label: "Clear navigation or action elements",
      weight: 15,
      ratio: actionCount >= 3 ? 1 : actionCount >= 1 ? 0.65 : 0,
      evidence: `Found ${m.buttonCount} button(s) and ${m.linkCount} link(s).`
    })
  );
  if (m.formInputs === 0) {
    checks.push(
      notApplicableCheck({
        id: "form-usability",
        label: "Form fields properly labeled for users",
        weight: 10,
        evidence: "No text/select form inputs present (not applicable)."
      })
    );
  } else {
    checks.push(
      ratioCheck({
        id: "form-usability",
        label: "Form fields properly labeled for users",
        weight: 10,
        ratio: Math.max(0, 1 - m.inputsMissingLabel / m.formInputs),
        evidence: `${m.formInputs - m.inputsMissingLabel}/${m.formInputs} form input(s) have labels.`
      })
    );
  }
  return finalizePillar("practicality", "Practicality", "Practicality", checks, "measured");
}
function scoreAesthetics(m, rendered) {
  const checks = [];
  if (m.headingCount === 0) {
    checks.push(
      notApplicableCheck({
        id: "heading-hierarchy",
        label: "Sequential heading hierarchy without level skips",
        weight: 20,
        evidence: "No heading elements found on page (not applicable)."
      })
    );
  } else {
    const skipRatio = m.headingSkips === 0 ? 1 : m.headingSkips === 1 ? 0.6 : Math.max(0, 1 - m.headingSkips * 0.3);
    checks.push(
      ratioCheck({
        id: "heading-hierarchy",
        label: "Sequential heading hierarchy without level skips",
        weight: 20,
        ratio: skipRatio,
        evidence: `${m.headingSkips} skipped heading level jump(s) across ${m.headingCount} headings.`
      })
    );
  }
  if (m.maxDomDepth <= 0) {
    checks.push(
      notApplicableCheck({
        id: "dom-nesting",
        label: "Restrained DOM nesting depth (\u226416 levels ideal)",
        weight: 15,
        evidence: "No DOM element hierarchy detected (not applicable)."
      })
    );
  } else {
    const depthRatio = m.maxDomDepth <= 16 ? 1 : m.maxDomDepth <= 24 ? 0.72 : m.maxDomDepth <= 34 ? 0.45 : 0.2;
    checks.push(
      ratioCheck({
        id: "dom-nesting",
        label: "Restrained DOM nesting depth (\u226416 levels ideal)",
        weight: 15,
        ratio: depthRatio,
        evidence: `Maximum DOM nesting depth is ${m.maxDomDepth} levels.`
      })
    );
  }
  if (rendered) {
    const fontCount = rendered.fontFamilies.length;
    if (fontCount === 0) {
      checks.push(
        notApplicableCheck({
          id: "font-discipline",
          label: "Restrained font pairing (1\u20133 families)",
          weight: 20,
          evidence: "No computed font families sampled (not applicable)."
        })
      );
    } else {
      const fontRatio = fontCount >= 1 && fontCount <= 3 ? 1 : fontCount === 4 ? 0.65 : 0.3;
      checks.push(
        ratioCheck({
          id: "font-discipline",
          label: "Restrained font pairing (1\u20133 families)",
          weight: 20,
          ratio: fontRatio,
          evidence: `${fontCount} computed font family/families detected: ${rendered.fontFamilies.slice(0, 4).join(", ")}.`
        })
      );
    }
    if (rendered.paletteHexCount === 0) {
      checks.push(
        notApplicableCheck({
          id: "color-palette",
          label: "Cohesive colour palette count (\u226410 distinct tones)",
          weight: 15,
          evidence: "No visible colour palette values sampled (not applicable)."
        })
      );
    } else {
      const paletteRatio = rendered.paletteHexCount >= 2 && rendered.paletteHexCount <= 10 ? 1 : rendered.paletteHexCount <= 14 ? 0.7 : 0.35;
      checks.push(
        ratioCheck({
          id: "color-palette",
          label: "Cohesive colour palette count (\u226410 distinct tones)",
          weight: 15,
          ratio: paletteRatio,
          evidence: `${rendered.paletteHexCount} distinct colour values sampled from rendered elements.`
        })
      );
    }
    if (rendered.spacingValuesPx.length === 0 && typeof rendered.spacingOnGridRatio !== "number") {
      checks.push(
        notApplicableCheck({
          id: "spacing-consistency",
          label: "Consistent 4px/8px spacing rhythm",
          weight: 15,
          evidence: "No computed element spacing values sampled (not applicable)."
        })
      );
    } else {
      const gridRatio = rendered.spacingOnGridRatio ?? 0.65;
      checks.push(
        ratioCheck({
          id: "spacing-consistency",
          label: "Consistent 4px/8px spacing rhythm",
          weight: 15,
          ratio: gridRatio,
          evidence: `${Math.round(gridRatio * 100)}% of sampled spacing values align to a 4px rhythm.`
        })
      );
    }
    if (rendered.bodyFontSizePx == null && rendered.fontFamilies.length === 0 && rendered.lowContrastNodes === 0) {
      checks.push(
        notApplicableCheck({
          id: "type-legibility-contrast",
          label: "Readable body font size & computed text contrast",
          weight: 15,
          evidence: "No rendered body text nodes sampled (not applicable)."
        })
      );
    } else {
      const bodySize = rendered.bodyFontSizePx ?? 16;
      const sizeOk = bodySize >= 14 && bodySize <= 20 ? 1 : bodySize >= 12 ? 0.65 : 0.3;
      const contrastPenalty = Math.min(0.7, rendered.lowContrastNodes * 0.1);
      checks.push(
        ratioCheck({
          id: "type-legibility-contrast",
          label: "Readable body font size & computed text contrast",
          weight: 15,
          ratio: Math.max(0, sizeOk - contrastPenalty),
          evidence: `Body size ${bodySize}px; ${rendered.lowContrastNodes} low-contrast text node(s) detected${rendered.minContrastRatio ? ` (min ${rendered.minContrastRatio}:1)` : ""}.`
        })
      );
    }
    return finalizePillar(
      "aesthetics",
      "Aesthetics",
      "Aesthetics",
      checks,
      "measured",
      "Computed directly from rendered CSS styles captured by the extension."
    );
  }
  checks.push(
    ratioCheck({
      id: "stylesheet-structure",
      label: "External stylesheets instead of excessive inline <style> blocks",
      weight: 25,
      ratio: m.inlineStyleBlocks <= 2 ? 1 : m.inlineStyleBlocks <= 5 ? 0.65 : 0.35,
      evidence: `${m.stylesheetCount} external stylesheet(s) and ${m.inlineStyleBlocks} inline <style> block(s). (Use extension for computed fonts, palette & spacing.)`
    })
  );
  checks.push(
    ratioCheck({
      id: "visual-media",
      label: "Media usage balanced with copy",
      weight: 20,
      ratio: m.imageCount > 0 || m.wordCount >= 80 ? 0.85 : 0.45,
      evidence: `${m.imageCount} image element(s) and ${m.wordCount} word(s).`
    })
  );
  if (m.wordCount < 30) {
    checks.push(
      notApplicableCheck({
        id: "template-cliche-check",
        label: "Copy avoids repetitive stock phrase density",
        weight: 20,
        evidence: `Only ${m.wordCount} visible word(s) present (under 30 words \u2014 not applicable).`
      })
    );
  } else {
    checks.push(
      ratioCheck({
        id: "template-cliche-check",
        label: "Copy avoids repetitive stock phrase density",
        weight: 20,
        ratio: m.clicheHits.length === 0 ? 1 : m.clicheHits.length <= 2 ? 0.65 : 0.25,
        evidence: m.clicheHits.length ? `${m.clicheHits.length} stock phrase(s): ${m.clicheHits.slice(0, 4).join(", ")}.` : "No stock template phrases matched."
      })
    );
  }
  return finalizePillar(
    "aesthetics",
    "Aesthetics",
    "Aesthetics",
    checks,
    "estimated",
    "Estimated from HTML structure only \u2014 run via the Chrome extension for computed styles, palette, spacing, and screenshot analysis."
  );
}
function scorePerformance(m, pageSpeed) {
  const checks = [];
  if (pageSpeed && pageSpeed.source === "pagespeed" && (pageSpeed.mobile || pageSpeed.desktop)) {
    const mobile = pageSpeed.mobile;
    const desktop = pageSpeed.desktop;
    if (mobile) {
      checks.push(
        ratioCheck({
          id: "psi-mobile-score",
          label: "Lighthouse Mobile Performance score",
          weight: 35,
          ratio: mobile.performanceScore / 100,
          evidence: `PageSpeed mobile score: ${mobile.performanceScore}/100.`
        })
      );
      checks.push(
        ratioCheck({
          id: "cwv-lcp-mobile",
          label: "Largest Contentful Paint (LCP \u2264 2.5s ideal)",
          weight: 25,
          ratio: mobile.lcpMs <= 2500 ? 1 : mobile.lcpMs <= 4e3 ? 0.6 : Math.max(0.1, 1 - (mobile.lcpMs - 2500) / 5e3),
          evidence: `Mobile LCP: ${(mobile.lcpMs / 1e3).toFixed(2)}s.`
        })
      );
      checks.push(
        ratioCheck({
          id: "cwv-cls-mobile",
          label: "Cumulative Layout Shift (CLS \u2264 0.1 ideal)",
          weight: 15,
          ratio: mobile.cls <= 0.1 ? 1 : mobile.cls <= 0.25 ? 0.6 : 0.2,
          evidence: `Mobile CLS: ${mobile.cls.toFixed(3)}.`
        })
      );
      checks.push(
        ratioCheck({
          id: "cwv-inp-tbt-mobile",
          label: `${mobile.metricType} responsiveness`,
          weight: 10,
          ratio: mobile.metricType === "INP" ? mobile.inpOrTbtMs <= 200 ? 1 : mobile.inpOrTbtMs <= 500 ? 0.6 : 0.2 : mobile.inpOrTbtMs <= 200 ? 1 : mobile.inpOrTbtMs <= 600 ? 0.6 : 0.2,
          evidence: `Mobile ${mobile.metricType}: ${Math.round(mobile.inpOrTbtMs)}ms (FCP ${(mobile.fcpMs / 1e3).toFixed(2)}s).`
        })
      );
    }
    if (desktop) {
      checks.push(
        ratioCheck({
          id: "psi-desktop-score",
          label: "Lighthouse Desktop Performance score",
          weight: mobile ? 15 : 100,
          ratio: desktop.performanceScore / 100,
          evidence: `PageSpeed desktop score: ${desktop.performanceScore}/100 (LCP ${(desktop.lcpMs / 1e3).toFixed(2)}s, CLS ${desktop.cls.toFixed(3)}).`
        })
      );
    }
    return finalizePillar(
      "performance",
      "Performance",
      "Performance",
      checks,
      "measured",
      "Powered by live Google PageSpeed Insights (Lighthouse) metrics."
    );
  }
  const kb = m.htmlBytes / 1024;
  checks.push(
    ratioCheck({
      id: "est-html-weight",
      label: "HTML document weight (estimated, \u226460 KB ideal)",
      weight: 25,
      ratio: kb <= 60 ? 1 : kb <= 140 ? 0.72 : kb <= 260 ? 0.45 : 0.2,
      evidence: `HTML payload is ${kb.toFixed(1)} KB (estimated fallback \u2014 PageSpeed API unavailable).`
    })
  );
  checks.push(
    ratioCheck({
      id: "est-dom-size",
      label: "DOM node count (estimated, \u2264800 ideal)",
      weight: 25,
      ratio: m.domNodes <= 800 ? 1 : m.domNodes <= 1500 ? 0.7 : m.domNodes <= 2500 ? 0.45 : 0.2,
      evidence: `${m.domNodes} DOM nodes detected.`
    })
  );
  checks.push(
    ratioCheck({
      id: "est-external-scripts",
      label: "External script count (estimated, \u22645 ideal)",
      weight: 25,
      ratio: m.externalScripts <= 5 ? 1 : m.externalScripts <= 10 ? 0.65 : m.externalScripts <= 18 ? 0.35 : 0.15,
      evidence: `${m.externalScripts} external script(s) (${m.scriptCount} total <script> tags).`
    })
  );
  if (m.imageCount === 0) {
    checks.push(
      notApplicableCheck({
        id: "est-lazy-images",
        label: "Image lazy-loading coverage (estimated)",
        weight: 15,
        evidence: "No <img> elements found (not applicable)."
      })
    );
  } else {
    checks.push(
      ratioCheck({
        id: "est-lazy-images",
        label: "Image lazy-loading coverage (estimated)",
        weight: 15,
        ratio: m.imageCount <= 2 ? 1 : Math.min(1, m.imagesLazyLoaded / Math.max(1, m.imageCount - 1)),
        evidence: m.imageCount <= 2 ? `${m.imageCount} image tag(s) present (hero images should load eagerly).` : `${m.imagesLazyLoaded}/${m.imageCount} images use loading="lazy" (first image kept eager for LCP).`
      })
    );
  }
  checks.push(
    ratioCheck({
      id: "est-ttfb",
      label: "Initial HTML fetch response time (estimated)",
      weight: 10,
      ratio: m.fetchTimeMs === 0 ? 0.8 : m.fetchTimeMs <= 400 ? 1 : m.fetchTimeMs <= 1e3 ? 0.7 : m.fetchTimeMs <= 2500 ? 0.45 : 0.2,
      evidence: m.fetchTimeMs > 0 ? `Server fetched HTML in ${m.fetchTimeMs}ms.` : "Local snapshot (no network fetch timing)."
    })
  );
  return finalizePillar(
    "performance",
    "Performance",
    "Performance",
    checks,
    "estimated",
    pageSpeed?.note || "Estimated from HTML size and script counts because PageSpeed Insights data was unavailable."
  );
}
function scoreAccessibility(m, axeViolations, rendered) {
  const checks = [];
  checks.push(
    ratioCheck({
      id: "html-lang",
      label: "Document <html lang> attribute set",
      weight: 15,
      ratio: m.lang ? 1 : 0,
      evidence: m.lang ? `html lang="${m.lang}".` : "Missing lang attribute on <html>."
    })
  );
  if (m.imageCount === 0) {
    checks.push(
      notApplicableCheck({
        id: "image-alt",
        label: "Images provide alt attributes",
        weight: 20,
        evidence: "No <img> elements found (not applicable)."
      })
    );
  } else {
    checks.push(
      ratioCheck({
        id: "image-alt",
        label: "Images provide alt attributes",
        weight: 20,
        ratio: Math.max(0, 1 - m.imagesMissingAlt / m.imageCount),
        evidence: `${m.imageCount - m.imagesMissingAlt}/${m.imageCount} images include an alt attribute.`
      })
    );
  }
  if (m.formInputs === 0) {
    checks.push(
      notApplicableCheck({
        id: "input-labels",
        label: "Form controls have associated labels",
        weight: 15,
        evidence: "No form controls detected (not applicable)."
      })
    );
  } else {
    checks.push(
      ratioCheck({
        id: "input-labels",
        label: "Form controls have associated labels",
        weight: 15,
        ratio: Math.max(0, 1 - m.inputsMissingLabel / m.formInputs),
        evidence: `${m.formInputs - m.inputsMissingLabel}/${m.formInputs} form controls labeled.`
      })
    );
  }
  const hasAxe = Array.isArray(axeViolations);
  if (hasAxe) {
    const impactPenalty = {
      critical: 12,
      serious: 8,
      moderate: 4,
      minor: 2
    };
    const totalPenalty = axeViolations.reduce(
      (sum, v) => sum + (impactPenalty[v.impact] ?? 4),
      0
    );
    const axeRatio = Math.max(0, 1 - totalPenalty / 35);
    checks.push(
      ratioCheck({
        id: "axe-core-violations",
        label: "axe-core WCAG rule audit (incl. contrast where rendered)",
        weight: 35,
        ratio: axeRatio,
        evidence: axeViolations.length === 0 ? "0 axe-core violations detected." : `${axeViolations.length} axe-core rule violation(s): ${axeViolations.slice(0, 4).map((v) => `${v.id} (${v.impact})`).join(", ")}.`
      })
    );
  } else {
    if (m.headingCount === 0) {
      checks.push(
        notApplicableCheck({
          id: "a11y-heading-order",
          label: "Sequential heading order",
          weight: 20,
          evidence: "No headings detected (not applicable)."
        })
      );
    } else {
      const skipRatio = m.headingSkips === 0 ? 1 : Math.max(0, 1 - m.headingSkips * 0.35);
      checks.push(
        ratioCheck({
          id: "a11y-heading-order",
          label: "Sequential heading order",
          weight: 20,
          ratio: skipRatio,
          evidence: `${m.headingSkips} heading level skip(s).`
        })
      );
    }
    checks.push(
      ratioCheck({
        id: "a11y-aria-landmarks",
        label: "Semantic landmarks / ARIA roles present",
        weight: 15,
        ratio: m.landmarks.length >= 2 || m.ariaAttributeCount >= 3 ? 1 : m.landmarks.length === 1 ? 0.6 : 0.2,
        evidence: `${m.landmarks.length} landmark(s) and ${m.ariaAttributeCount} ARIA/role attribute(s).`
      })
    );
  }
  if (rendered) {
    const ratio = Math.max(0, 1 - rendered.lowContrastNodes * 0.2);
    checks.push(
      ratioCheck({
        id: "color-contrast",
        label: "Rendered text colour contrast check",
        weight: 15,
        ratio,
        evidence: `${rendered.lowContrastNodes} element(s) fell below WCAG contrast guidance${rendered.minContrastRatio ? ` (lowest ${rendered.minContrastRatio}:1)` : ""}.`
      })
    );
  } else if (m.linkCount + m.buttonCount === 0) {
    checks.push(
      notApplicableCheck({
        id: "interactive-names",
        label: "Interactive elements expose accessible names",
        weight: 15,
        evidence: "No links or buttons detected on page (not applicable)."
      })
    );
  } else {
    const interactiveTotal = m.linkCount + m.buttonCount;
    const labelOkRatio = Math.max(0, 1 - m.emptyInteractiveCount / interactiveTotal * 2.5);
    checks.push(
      ratioCheck({
        id: "interactive-names",
        label: "Interactive elements expose accessible names",
        weight: 15,
        ratio: labelOkRatio,
        evidence: `${m.emptyInteractiveCount} empty link/button element(s) without accessible names.`
      })
    );
  }
  return finalizePillar(
    "accessibility",
    "Accessibility",
    "Accessibility",
    checks,
    hasAxe ? "measured" : "mixed",
    hasAxe ? "Scored with axe-core WCAG violation checks." : "Use the Chrome extension for full rendered colour-contrast checks."
  );
}
function computeDeterministicOriginalityScore(params) {
  const {
    wordCount,
    burstinessRatio,
    mattrLexicalDiversity,
    clicheCount,
    repeatedPhraseCount,
    maxWebSimilarityPct = 0
  } = params;
  if (wordCount < 30) {
    return { originalityScore: null };
  }
  let score = 88;
  if (burstinessRatio < 30) score -= 18;
  else if (burstinessRatio < 45) score -= 10;
  else if (burstinessRatio >= 62) score += 5;
  if (mattrLexicalDiversity < 45) score -= 16;
  else if (mattrLexicalDiversity < 55) score -= 8;
  else if (mattrLexicalDiversity >= 68) score += 4;
  score -= Math.min(32, clicheCount * 8);
  score -= Math.min(18, repeatedPhraseCount * 4);
  if (maxWebSimilarityPct >= 70) score -= 35;
  else if (maxWebSimilarityPct >= 45) score -= 22;
  else if (maxWebSimilarityPct >= 25) score -= 10;
  const originalityScore = clamp2(score, 5, 99);
  return { originalityScore };
}
function computeAllDeterministicScores(params) {
  const { metrics, pageSpeed, axeViolations, renderedMetrics, maxWebSimilarityPct } = params;
  const uiux = scoreUiUx(metrics, renderedMetrics);
  const practicality = scorePracticality(metrics);
  const aesthetics = scoreAesthetics(metrics, renderedMetrics);
  const performance = scorePerformance(metrics, pageSpeed);
  const accessibility = scoreAccessibility(metrics, axeViolations, renderedMetrics);
  const applicablePillars = [uiux, practicality, aesthetics, performance, accessibility].filter(
    (p) => typeof p.score === "number"
  );
  const overallScore = applicablePillars.length > 0 ? clamp2(
    applicablePillars.reduce((sum, p) => sum + p.score, 0) / applicablePillars.length
  ) : null;
  const { originalityScore } = computeDeterministicOriginalityScore({
    wordCount: metrics.wordCount,
    burstinessRatio: metrics.burstinessRatio,
    mattrLexicalDiversity: metrics.lexicalDiversity,
    clicheCount: metrics.clicheHits.length,
    repeatedPhraseCount: metrics.repeatedPhrases.length,
    maxWebSimilarityPct
  });
  return {
    scoringVersion: SCORING_VERSION,
    overallScore,
    overallGrade: scoreToGrade(overallScore),
    pillars: {
      uiux,
      practicality,
      aesthetics,
      performance,
      accessibility
    },
    originalityScore
  };
}

// server/gemini.ts
var cachedClient = null;
var DETERMINISTIC_SEED = 42;
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw badGateway(
      "GEMINI_API_KEY is not configured. Check your Settings > Secrets panel and try again.",
      "GEMINI_MISSING_KEY"
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return cachedClient;
}
function parseJsonSafely(raw) {
  const trimmed = raw.trim();
  const unfenced = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    return JSON.parse(unfenced);
  } catch {
    const start = unfenced.indexOf("{");
    const end = unfenced.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(unfenced.slice(start, end + 1));
    }
    throw badGateway("The AI commentary response was not valid JSON.", "GEMINI_INVALID_JSON");
  }
}
async function createJsonInteraction(opts) {
  const ai = getGeminiClient();
  let lastError;
  const startedAt = Date.now();
  const defaultTimeout = process.env.VERCEL === "1" ? 1e4 : 12e3;
  const timeoutMs = Math.max(4e3, Math.min(18e3, opts.timeoutMs ?? defaultTimeout));
  for (let attempt = 0; attempt < 2; attempt++) {
    let timer;
    try {
      const interactionPromise = ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        system_instruction: opts.systemInstruction,
        input: opts.input,
        store: false,
        generation_config: {
          seed: DETERMINISTIC_SEED,
          thinking_level: opts.thinkingLevel ?? "minimal"
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: opts.schema
        }
      });
      const attemptBudget = attempt === 0 ? timeoutMs : Math.max(3500, timeoutMs - (Date.now() - startedAt));
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("GEMINI_TIMEOUT")), attemptBudget);
      });
      const interaction = await Promise.race([interactionPromise, timeoutPromise]);
      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw badGateway("The AI commentary service returned an empty response.", "GEMINI_EMPTY");
      }
      return parseJsonSafely(raw);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes("503") || msg.includes("500") || msg.includes("ECONNRESET") || msg.includes("fetch failed");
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
function formatGeminiError(err) {
  if (err instanceof Error && err.name === "AppHttpError") {
    return err;
  }
  const raw = err instanceof Error ? err.message : "Unexpected upstream AI error.";
  if (raw.includes("PERMISSION_DENIED") || raw.includes("API_KEY_INVALID") || raw.includes("403")) {
    return badGateway(
      "The Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.",
      "GEMINI_AUTH_ERROR"
    );
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return badGateway(
      "Rate limit reached on the upstream AI commentary service. Wait a moment and try again.",
      "GEMINI_RATE_LIMITED"
    );
  }
  if (raw === "GEMINI_TIMEOUT") {
    return badGateway("Upstream AI commentary request timed out.", "GEMINI_TIMEOUT");
  }
  return badGateway(
    `Upstream AI commentary service failed: ${scrubSensitiveErrorText(raw)}`,
    "GEMINI_FAILURE"
  );
}
function extractFallbackSentences(sourceText, clicheHits, maxCount = 6, preferredSentences) {
  const cleaned = sourceText.replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length < 18) {
    return [];
  }
  const fromStats = (preferredSentences && preferredSentences.length > 0 ? preferredSentences : analyzeTextSignals(cleaned).sentences).map((s) => s.trim()).filter((s) => s.length >= 18);
  const rawSamples = [];
  for (const s of fromStats) {
    if (s.length <= 240) {
      rawSamples.push(s);
    } else {
      const words = s.split(/\s+/).filter(Boolean).slice(0, 24).join(" ");
      if (words.length >= 18) rawSamples.push(words);
    }
    if (rawSamples.length >= maxCount) break;
  }
  if (rawSamples.length === 0) {
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length >= 4) {
      const chunkSize = Math.min(14, Math.max(6, Math.ceil(words.length / Math.min(maxCount, 4))));
      for (let i = 0; i < words.length && rawSamples.length < maxCount; i += chunkSize) {
        const chunk = words.slice(i, i + chunkSize).join(" ");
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
      flag: matchedCliche ? "ai-pattern" : isShortUi ? "generic" : "original",
      certainty: matchedCliche ? "medium" : "low",
      reason: matchedCliche ? `Contains stock phrase "${matchedCliche}".` : isShortUi ? "Short headline or navigation excerpt sampled verbatim from page copy." : "Sentence rhythm and phrasing sampled verbatim from page copy.",
      rewrite: matchedCliche ? "Replace stock phrasing with specific, concrete product or domain details." : "Keep concrete domain details clear and specific to the subject."
    };
  });
}
function buildWritingStyleSignals(params) {
  const {
    wordCount,
    burstinessRatio,
    lexicalDiversity,
    clicheHits,
    repeatedPhrases,
    webMatches,
    searchProvider = "none"
  } = params;
  const maxWebSimilarityPct = webMatches.reduce((max, m) => Math.max(max, m.similarityPct), 0);
  const shortNote = wordCount < 30;
  return [
    {
      label: "Sentence variety",
      value: shortNote ? "Insufficient text" : `${burstinessRatio}/100`,
      interpretation: shortNote ? `Only ${wordCount} words provided; at least 30 words are needed for cadence measurement.` : burstinessRatio >= 55 ? "Varied sentence lengths and cadence across passages." : "More uniform sentence lengths across passages."
    },
    {
      label: "Vocabulary variety",
      value: shortNote ? "Insufficient text" : `${lexicalDiversity}% (MATTR-100)`,
      interpretation: shortNote ? "Vocabulary diversity requires at least 30 words to sample." : lexicalDiversity >= 58 ? "Healthy vocabulary variety across 100-word sliding windows." : "Higher word repetition across sliding windows."
    },
    {
      label: "Stock phrases",
      value: `${clicheHits.length}`,
      interpretation: clicheHits.length === 0 ? "No overused stock phrases matched." : `Matched stock phrasing: ${clicheHits.slice(0, 3).join(", ")}.`
    },
    {
      label: "Repeated phrases",
      value: `${repeatedPhrases.length}`,
      interpretation: repeatedPhrases.length === 0 ? "No recurring 3-word phrases detected." : `Repeated 3-grams: ${repeatedPhrases.slice(0, 3).join(", ")}.`
    },
    {
      label: "Web overlap",
      value: searchProvider === "none" ? webMatches.length ? `${maxWebSimilarityPct}% max` : "Unchecked" : webMatches.length ? `${maxWebSimilarityPct}% max` : "0 matches",
      interpretation: searchProvider === "none" && webMatches.length === 0 ? "Configure SEARCH_API_KEY to enable live web overlap checks." : webMatches.length ? `${webMatches.length} external page(s) shared overlapping wording.` : "No high-overlap external web pages found for sampled passages."
    }
  ];
}
function buildDeterministicFallbackAuditCommentary(scoreBundle, metrics) {
  const pillarIds = [
    "uiux",
    "practicality",
    "aesthetics",
    "performance",
    "accessibility"
  ];
  const pillars = {};
  const quickWins = [];
  for (const id of pillarIds) {
    const det = scoreBundle.pillars[id];
    const applicableCount = det.checks.filter((c) => c.status !== "not-applicable").length;
    const findings = det.checks.slice(0, 5).map((c) => {
      const fix = c.status === "not-applicable" ? "No action needed \u2014 no matching elements on this page." : c.status === "pass" ? "Keep this check in place as the page evolves." : `Improve ${c.label.toLowerCase()} based on the measured evidence.`;
      if ((c.status === "warn" || c.status === "fail") && quickWins.length < 5) {
        quickWins.push(`${det.shortName}: ${c.label} (${c.evidence})`);
      }
      return {
        title: c.label,
        status: c.status,
        detail: c.evidence,
        fix
      };
    });
    pillars[id] = {
      summary: det.score === null ? `${det.name} is marked N/A because no checks in this pillar applied to this page.` : `${det.name} scored ${det.score}/100 (${det.grade}) based on ${applicableCount} applicable rubric check(s).`,
      findings
    };
  }
  if (quickWins.length === 0) {
    quickWins.push("All applicable deterministic checks passed \u2014 maintain performance budgets over time.");
  }
  const fallbackSentences = extractFallbackSentences(
    metrics.extractedText,
    metrics.clicheHits,
    6
  );
  return {
    verdictTitle: scoreBundle.overallScore === null ? "No applicable rubric checks could be scored" : scoreBundle.overallScore >= 85 ? "Strong technical baseline across core checks" : scoreBundle.overallScore >= 65 ? "Solid foundation with targeted fixes available" : "High-impact technical & UX fixes recommended",
    executiveSummary: scoreBundle.overallScore === null ? `All core rubric checks were marked Not Applicable (N/A) for this page (${metrics.wordCount} words, ${metrics.domNodes} DOM nodes).` : `Overall deterministic score is ${scoreBundle.overallScore}/100 (${scoreBundle.overallGrade}) across ${metrics.wordCount} words and ${metrics.domNodes} DOM nodes.`,
    quickWins,
    pillars,
    originality: {
      summary: scoreBundle.originalityScore === null ? `Too little visible text (${metrics.wordCount} words; minimum 30 words needed) to compute writing style signals.` : "Writing style signals computed deterministically from sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap.",
      sentences: fallbackSentences
    }
  };
}
function buildDeterministicFallbackPlagiarismCommentary(params) {
  const { originalityScore, verdict, stats, webMatches, sourceText, searchProvider } = params;
  const sentences = extractFallbackSentences(
    sourceText || stats.sentences.join(" "),
    stats.clicheHits,
    6,
    stats.sentences
  );
  return {
    summary: originalityScore === null ? `Text has ${stats.wordCount} words (minimum 30 required for a writing style score). ${WRITING_STYLE_NOTE}` : `Writing style signals scored ${originalityScore}/100 (${verdict}) across ${stats.wordCount} words. ${WRITING_STYLE_NOTE}`,
    signals: buildWritingStyleSignals({
      wordCount: stats.wordCount,
      burstinessRatio: stats.burstinessRatio,
      lexicalDiversity: stats.lexicalDiversity,
      clicheHits: stats.clicheHits,
      repeatedPhrases: stats.repeatedPhrases,
      webMatches,
      searchProvider
    }),
    sentences
  };
}
function certaintyToDeterministicConfidence(value) {
  if (value === "high") return 85;
  if (value === "low") return 35;
  return 65;
}
function verdictFromOriginalityScore(score, clicheCount) {
  if (score === null) return "Insufficient Text";
  if (clicheCount >= 4 && score < 65) return "Formulaic or Overlapping Style";
  if (score >= 82) return "Distinctive & Low Overlap";
  if (score >= 66) return "Varied Writing Style";
  if (score >= 46) return "Mixed Style Signals";
  return "Formulaic or Overlapping Style";
}
var PILLAR_FINDING_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    status: { type: "string", enum: ["pass", "warn", "fail"] },
    detail: { type: "string" },
    fix: { type: "string" }
  },
  required: ["title", "status", "detail", "fix"]
};
var PILLAR_COMMENTARY_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    findings: {
      type: "array",
      items: PILLAR_FINDING_SCHEMA
    }
  },
  required: ["summary", "findings"]
};
var WEBSITE_AUDIT_SCHEMA = {
  type: "object",
  properties: {
    verdictTitle: { type: "string" },
    executiveSummary: { type: "string" },
    quickWins: { type: "array", items: { type: "string" } },
    pillars: {
      type: "object",
      properties: {
        uiux: PILLAR_COMMENTARY_SCHEMA,
        practicality: PILLAR_COMMENTARY_SCHEMA,
        aesthetics: PILLAR_COMMENTARY_SCHEMA,
        performance: PILLAR_COMMENTARY_SCHEMA,
        accessibility: PILLAR_COMMENTARY_SCHEMA
      },
      required: ["uiux", "practicality", "aesthetics", "performance", "accessibility"]
    },
    originality: {
      type: "object",
      properties: {
        summary: { type: "string" },
        sentences: {
          type: "array",
          items: {
            type: "object",
            properties: {
              text: { type: "string" },
              flag: {
                type: "string",
                enum: ["original", "generic", "ai-pattern", "boilerplate"]
              },
              certainty: {
                type: "string",
                enum: ["low", "medium", "high"]
              },
              reason: { type: "string" },
              rewrite: { type: "string" }
            },
            required: ["text", "flag", "certainty", "reason", "rewrite"]
          }
        }
      },
      required: ["summary", "sentences"]
    }
  },
  required: ["verdictTitle", "executiveSummary", "quickWins", "pillars", "originality"]
};
var PLAGIARISM_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    signals: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          value: { type: "string" },
          interpretation: { type: "string" }
        },
        required: ["label", "value", "interpretation"]
      }
    },
    sentences: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          flag: {
            type: "string",
            enum: ["original", "generic", "ai-pattern", "boilerplate"]
          },
          certainty: {
            type: "string",
            enum: ["low", "medium", "high"]
          },
          reason: { type: "string" },
          rewrite: { type: "string" }
        },
        required: ["text", "flag", "certainty", "reason", "rewrite"]
      }
    }
  },
  required: ["summary", "signals", "sentences"]
};
function buildPillarMetricsMap(metrics, pageSpeed, axeViolations, rendered) {
  const kb = (metrics.htmlBytes / 1024).toFixed(1);
  const mobilePsi = pageSpeed?.mobile;
  const desktopPsi = pageSpeed?.desktop;
  return {
    uiux: [
      { label: "Headings", value: `${metrics.headingCount} total`, hint: `${metrics.h1Count} H1` },
      { label: "Controls", value: `${metrics.buttonCount} btn / ${metrics.linkCount} links` },
      {
        label: `Tap Targets (\u2265${rendered?.tapTargetThresholdPx ?? TAP_TARGET_MIN_CSS_PX}px approx.)`,
        value: rendered ? rendered.totalTapTargets === 0 ? "N/A" : `${rendered.totalTapTargets - rendered.smallTapTargets}/${rendered.totalTapTargets} OK` : metrics.hasViewport ? "Viewport OK" : "No viewport"
      },
      { label: "Copy Density", value: `${metrics.wordCount} words` }
    ],
    practicality: [
      { label: "Meta Summary", value: metrics.metaDescription ? "Present" : "Missing" },
      { label: "Form Inputs", value: `${metrics.formInputs} fields` },
      { label: "Canonical URL", value: metrics.hasCanonical ? "Set" : "Not set" },
      { label: "Social Preview", value: metrics.hasOpenGraph ? "Configured" : "Missing" }
    ],
    aesthetics: rendered ? [
      { label: "Font Families", value: `${rendered.fontFamilies.length}`, hint: rendered.fontFamilies.slice(0, 2).join(", ") },
      { label: "Palette Colors", value: `${rendered.paletteHexCount}` },
      {
        label: "4px Grid Ratio",
        value: typeof rendered.spacingOnGridRatio === "number" ? `${Math.round(rendered.spacingOnGridRatio * 100)}%` : "N/A"
      },
      { label: "Low Contrast", value: `${rendered.lowContrastNodes} nodes` }
    ] : [
      { label: "Heading Skips", value: `${metrics.headingSkips}` },
      { label: "DOM Depth", value: `${metrics.maxDomDepth} levels` },
      { label: "Images", value: `${metrics.imageCount} tags` },
      { label: "Stylesheets", value: `${metrics.stylesheetCount} ext / ${metrics.inlineStyleBlocks} inline` }
    ],
    performance: mobilePsi ? [
      { label: "Lighthouse Mobile", value: `${mobilePsi.performanceScore}/100` },
      { label: "Mobile LCP", value: `${(mobilePsi.lcpMs / 1e3).toFixed(2)}s` },
      { label: "Mobile CLS", value: mobilePsi.cls.toFixed(3) },
      {
        label: desktopPsi ? "Desktop Score" : mobilePsi.metricType,
        value: desktopPsi ? `${desktopPsi.performanceScore}/100` : `${mobilePsi.inpOrTbtMs}ms`
      }
    ] : [
      { label: "HTML Size (est.)", value: `${kb} KB` },
      { label: "DOM Nodes", value: `${metrics.domNodes}` },
      { label: "Scripts", value: `${metrics.externalScripts} ext / ${metrics.scriptCount} total` },
      {
        label: "Lazy Images",
        value: metrics.imageCount > 0 ? `${metrics.imagesLazyLoaded}/${metrics.imageCount}` : "N/A"
      }
    ],
    accessibility: [
      { label: "HTML Lang", value: metrics.lang || "Missing" },
      {
        label: "axe Violations",
        value: Array.isArray(axeViolations) ? `${axeViolations.length}` : "Pending"
      },
      {
        label: "Missing Alt",
        value: metrics.imageCount > 0 ? `${metrics.imagesMissingAlt}/${metrics.imageCount}` : "0"
      },
      {
        label: "Unlabeled Inputs",
        value: metrics.formInputs > 0 ? `${metrics.inputsMissingLabel}` : "0"
      }
    ]
  };
}
async function runWebsiteAuditWithGemini(params) {
  const {
    inputMode,
    targetUrl,
    metrics,
    htmlSnippet,
    pageSpeed,
    axeViolations,
    renderedMetrics,
    webMatches = [],
    searchProvider = "none",
    source = "web",
    geminiTimeoutMs
  } = params;
  const maxWebSimilarityPct = webMatches.reduce(
    (max, match) => Math.max(max, match.similarityPct),
    0
  );
  const scoreBundle = computeAllDeterministicScores({
    metrics,
    pageSpeed,
    axeViolations,
    renderedMetrics,
    maxWebSimilarityPct
  });
  const systemInstruction = `You are PageLens, a candid senior product designer, web performance engineer, accessibility auditor, and editorial writing-style reviewer.
IMPORTANT: All numeric scores have already been computed deterministically by code. Do NOT invent or output numeric scores. Keep commentary crisp and concise.
Your role is strictly to write:
1. A crisp verdictTitle and 1-2 sentence executiveSummary grounded in the supplied measured data.
2. 3-5 actionable quickWins strings.
3. For each pillar (uiux, practicality, aesthetics, performance, accessibility): a 1-sentence summary and 2-3 findings (status: pass/warn/fail) citing ONLY real facts provided below. If a pillar is marked N/A, briefly note that its checks were not applicable.
4. For writing style signals (originality): a concise summary describing sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap. Never claim who or what wrote the text. Include 3-5 representative sentences copied VERBATIM from VISIBLE TEXT EXCERPT. Never paraphrase or invent sentences \u2014 any quote not found verbatim in the source text will be automatically dropped.`;
  const axeSummary = axeViolations?.length ? axeViolations.slice(0, 6).map(
    (v) => `- [${v.impact}] ${v.id} (${v.wcagTags.join(", ")}): ${v.help} | selector: ${v.selectors[0] || "n/a"}`
  ).join("\n") : "none detected";
  const psiSummary = pageSpeed?.source === "pagespeed" ? `Source: Google PageSpeed Insights
Mobile: score=${pageSpeed.mobile?.performanceScore ?? "n/a"}, LCP=${pageSpeed.mobile?.lcpMs ?? "n/a"}ms, CLS=${pageSpeed.mobile?.cls ?? "n/a"}, ${pageSpeed.mobile?.metricType ?? "TBT"}=${pageSpeed.mobile?.inpOrTbtMs ?? "n/a"}ms, FCP=${pageSpeed.mobile?.fcpMs ?? "n/a"}ms
Desktop: score=${pageSpeed.desktop?.performanceScore ?? "n/a"}, LCP=${pageSpeed.desktop?.lcpMs ?? "n/a"}ms, CLS=${pageSpeed.desktop?.cls ?? "n/a"}` : `Source: estimated fallback (${pageSpeed?.note || "PageSpeed unavailable"})`;
  const tapThreshold = renderedMetrics?.tapTargetThresholdPx ?? TAP_TARGET_MIN_CSS_PX;
  const renderedSummary = renderedMetrics ? `Fonts (${renderedMetrics.fontFamilies.length}): ${renderedMetrics.fontFamilies.slice(0, 5).join(", ")}
Palette colors sampled: ${renderedMetrics.paletteHexCount}
4px spacing grid ratio: ${renderedMetrics.spacingOnGridRatio ?? "n/a"}
Tap targets under ${tapThreshold}x${tapThreshold}px (${TAP_TARGET_APPROXIMATION_NOTE}): ${renderedMetrics.smallTapTargets}/${renderedMetrics.totalTapTargets}
Low contrast nodes: ${renderedMetrics.lowContrastNodes}` : "Not captured (standard HTML fetch)";
  const webMatchesSummary = webMatches.length ? webMatches.slice(0, 4).map((m) => `- ${m.similarityPct}% overlap with ${m.matchedUrl}: "${m.snippet.slice(0, 120)}"`).join("\n") : searchProvider === "none" ? "Web search not configured" : "No high-overlap external web matches found";
  const formatScoreLine = (s) => s === null ? "N/A" : `${s}/100`;
  const userPayload = `AUDIT MODE: ${inputMode}
TARGET: ${targetUrl || params.title || metrics.title}
SCORING VERSION: ${SCORING_VERSION}

DETERMINISTIC RUBRIC RESULTS (DO NOT OVERRIDE):
- Overall: ${scoreBundle.overallScore === null ? "N/A" : `${scoreBundle.overallScore}/100`} (${scoreBundle.overallGrade})
- UI/UX: ${formatScoreLine(scoreBundle.pillars.uiux.score)} [${scoreBundle.pillars.uiux.source}]
- Practicality: ${formatScoreLine(scoreBundle.pillars.practicality.score)} [${scoreBundle.pillars.practicality.source}]
- Aesthetics: ${formatScoreLine(scoreBundle.pillars.aesthetics.score)} [${scoreBundle.pillars.aesthetics.source}]
- Performance: ${formatScoreLine(scoreBundle.pillars.performance.score)} [${scoreBundle.pillars.performance.source}]
- Accessibility: ${formatScoreLine(scoreBundle.pillars.accessibility.score)} [${scoreBundle.pillars.accessibility.source}]
- Writing Style Signal Score: ${scoreBundle.originalityScore === null ? "Insufficient text (<30 words)" : `${scoreBundle.originalityScore}/100`}

MEASURED DOM METRICS:
- Title: ${metrics.title}
- Meta Description: ${metrics.metaDescription || "(missing)"}
- HTML Lang: ${metrics.lang || "(missing)"}
- Viewport Meta: ${metrics.hasViewport}
- Canonical: ${metrics.hasCanonical}
- OpenGraph Tags: ${metrics.hasOpenGraph}
- HTML Size: ${metrics.htmlBytes} bytes (${(metrics.htmlBytes / 1024).toFixed(1)} KB)
- DOM Nodes: ${metrics.domNodes}, Max Depth: ${metrics.maxDomDepth}
- Scripts: ${metrics.scriptCount} total (${metrics.externalScripts} external)
- Stylesheets: ${metrics.stylesheetCount} external, ${metrics.inlineStyleBlocks} inline <style> blocks
- Images: ${metrics.imageCount} total, ${metrics.imagesMissingAlt} missing alt, ${metrics.imagesLazyLoaded} lazy-loaded
- Headings: ${metrics.headingCount} total, ${metrics.h1Count} H1 tags, ${metrics.headingSkips} hierarchy skips
- Semantic Landmarks: ${metrics.landmarks.length ? metrics.landmarks.join(", ") : "none"}
- Form Inputs: ${metrics.formInputs} total, ${metrics.inputsMissingLabel} missing labels
- Empty Links/Buttons: ${metrics.emptyInteractiveCount}
- Skip Link Present: ${metrics.hasSkipLink}
- ARIA/Role Attributes: ${metrics.ariaAttributeCount}
- Word Count: ${metrics.wordCount}
- Avg Sentence Length: ${metrics.avgSentenceLength} words
- Sentence Variety (Burstiness): ${metrics.burstinessRatio}/100
- Vocabulary Variety (MATTR-100): ${metrics.lexicalDiversity}%
- Stock Phrases Matched: ${metrics.clicheHits.length ? metrics.clicheHits.join(", ") : "none"}
- Repeated Phrases (3-grams): ${metrics.repeatedPhrases.length ? metrics.repeatedPhrases.join(", ") : "none"}

PAGESPEED / CWV:
${psiSummary}

RENDERED EXTENSION METRICS:
${renderedSummary}

AXE-CORE VIOLATIONS:
${axeSummary}

WEB PASSAGE MATCHES:
${webMatchesSummary}

HEADINGS SAMPLE:
${metrics.headingsSample.length ? metrics.headingsSample.slice(0, 8).join("\n") : "(no headings found)"}

VISIBLE TEXT EXCERPT (up to 4,500 chars):
${redactSensitiveText(metrics.extractedText).slice(0, 4500) || "(little or no visible text)"}

HTML STRUCTURE EXCERPT (up to 3,500 chars):
${redactSensitiveHtml(htmlSnippet).slice(0, 3500)}`;
  const fallbackCommentary = buildDeterministicFallbackAuditCommentary(scoreBundle, metrics);
  let aiResult;
  let commentarySource = "gemini";
  try {
    aiResult = await createJsonInteraction({
      systemInstruction,
      input: userPayload,
      schema: WEBSITE_AUDIT_SCHEMA,
      thinkingLevel: "minimal",
      timeoutMs: geminiTimeoutMs
    });
  } catch (err) {
    console.warn(
      "[gemini] Falling back to deterministic audit commentary:",
      err instanceof Error ? scrubSensitiveErrorText(err.message) : "upstream failure"
    );
    aiResult = fallbackCommentary;
    commentarySource = "fallback";
  }
  const metricMap = buildPillarMetricsMap(metrics, pageSpeed, axeViolations, renderedMetrics);
  const pillarIds = [
    "uiux",
    "practicality",
    "aesthetics",
    "performance",
    "accessibility"
  ];
  const pillars = {};
  for (const id of pillarIds) {
    const det = scoreBundle.pillars[id];
    const commentary = det.score === null ? fallbackCommentary.pillars[id] : aiResult.pillars?.[id] ?? fallbackCommentary.pillars[id];
    const rawFindings = Array.isArray(commentary?.findings) && commentary.findings.length > 0 ? commentary.findings : fallbackCommentary.pillars[id].findings;
    const normalizedBaseFindings = rawFindings.filter((f) => Boolean(f && typeof f === "object")).slice(0, 5).map((f, idx) => ({
      id: `${id}-${idx}`,
      title: typeof f.title === "string" && f.title.trim() ? f.title.trim() : det.name,
      status: f.status === "pass" || f.status === "warn" || f.status === "fail" || f.status === "not-applicable" ? f.status : "warn",
      detail: typeof f.detail === "string" && f.detail.trim() ? f.detail.trim() : det.calculationNote,
      fix: typeof f.fix === "string" && f.fix.trim() ? f.fix.trim() : "Review pillar checks for remediation details."
    }));
    const baseFindings = normalizedBaseFindings.length > 0 ? normalizedBaseFindings : fallbackCommentary.pillars[id].findings.map((f, idx) => ({
      id: `${id}-fb-${idx}`,
      title: f.title,
      status: f.status,
      detail: f.detail,
      fix: f.fix
    }));
    const axeFindings = id === "accessibility" && axeViolations?.length ? axeViolations.slice(0, 8).map((v) => ({
      id: `axe-${v.id}`,
      ruleId: v.id,
      wcagTags: v.wcagTags,
      selector: v.selectors[0],
      title: `${v.help} (${v.id})`,
      status: v.impact === "critical" || v.impact === "serious" ? "fail" : "warn",
      detail: `${v.description} [${v.wcagTags.join(", ")}]${v.selectors.length ? ` \u2014 ${v.selectors.slice(0, 2).join(", ")}` : ""}`,
      fix: v.fix
    })) : [];
    pillars[id] = {
      id,
      name: det.name,
      shortName: det.shortName,
      score: det.score,
      grade: det.grade,
      summary: typeof commentary?.summary === "string" && commentary.summary.trim() ? commentary.summary.trim() : fallbackCommentary.pillars[id].summary,
      checks: det.checks,
      calculationNote: det.calculationNote,
      source: det.source,
      metrics: metricMap[id],
      findings: [...axeFindings, ...baseFindings].slice(0, 10)
    };
  }
  const rawSentences = Array.isArray(aiResult.originality?.sentences) && aiResult.originality.sentences.length > 0 ? aiResult.originality.sentences : fallbackCommentary.originality.sentences;
  const toCandidateSentences = (items, prefix) => items.filter((s) => Boolean(s && typeof s === "object" && typeof s.text === "string")).slice(0, 12).map((s, idx) => ({
    id: `${prefix}-${idx}`,
    text: s.text,
    flag: s.flag === "original" || s.flag === "generic" || s.flag === "ai-pattern" || s.flag === "boilerplate" ? s.flag : "generic",
    confidence: certaintyToDeterministicConfidence(s.certainty),
    reason: typeof s.reason === "string" ? s.reason : "",
    rewrite: typeof s.rewrite === "string" ? s.rewrite : ""
  }));
  const primaryVerification = verifySentencesAgainstSource(
    toCandidateSentences(rawSentences, "orig-s"),
    metrics.extractedText
  );
  let verifiedSentences = primaryVerification.verified;
  const droppedCount = primaryVerification.droppedCount;
  if (verifiedSentences.length === 0 && fallbackCommentary.originality.sentences.length > 0) {
    verifiedSentences = verifySentencesAgainstSource(
      toCandidateSentences(fallbackCommentary.originality.sentences, "orig-fb"),
      metrics.extractedText
    ).verified;
  }
  const createdAt = (/* @__PURE__ */ new Date()).toISOString();
  const auditId = crypto2.randomUUID();
  const verdict = verdictFromOriginalityScore(
    scoreBundle.originalityScore,
    metrics.clicheHits.length
  );
  const originality = {
    id: crypto2.randomUUID(),
    createdAt,
    sourceLabel: params.title || metrics.title || targetUrl || "Scanned Page",
    sourceUrl: targetUrl,
    wordCount: metrics.wordCount,
    originalityScore: scoreBundle.originalityScore,
    verdict,
    summary: aiResult.originality?.summary || fallbackCommentary.originality.summary,
    writingStyleNote: WRITING_STYLE_NOTE,
    burstinessScore: metrics.burstinessRatio,
    lexicalDiversity: metrics.lexicalDiversity,
    lexicalDiversityMethod: "MATTR-100",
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
      searchProvider
    }),
    sentences: verifiedSentences,
    rawTextPreview: metrics.extractedText.slice(0, 1400)
  };
  const { extractedText: _omit, ...pageMetrics } = metrics;
  void _omit;
  const aiQuickWins = Array.isArray(aiResult.quickWins) ? aiResult.quickWins.filter((q) => typeof q === "string" && Boolean(q.trim())).map((q) => q.trim()).slice(0, 5) : [];
  const quickWins = aiQuickWins.length > 0 ? aiQuickWins : fallbackCommentary.quickWins;
  return {
    id: auditId,
    type: "full",
    status: "complete",
    scoringVersion: SCORING_VERSION,
    commentarySource,
    createdAt,
    inputMode,
    targetUrl,
    title: params.title || metrics.title || targetUrl || "Untitled Page",
    overallScore: scoreBundle.overallScore,
    overallGrade: scoreBundle.overallGrade,
    verdictTitle: typeof aiResult.verdictTitle === "string" && aiResult.verdictTitle.trim() ? aiResult.verdictTitle.trim() : fallbackCommentary.verdictTitle,
    executiveSummary: typeof aiResult.executiveSummary === "string" && aiResult.executiveSummary.trim() ? aiResult.executiveSummary.trim() : fallbackCommentary.executiveSummary,
    quickWins,
    pillars,
    originality,
    pageMetrics,
    pageSpeed,
    axeViolations,
    renderedMetrics,
    source
  };
}
async function runPlagiarismAuditWithGemini(params) {
  const { text, stats, webMatches = [], searchProvider = "none", geminiTimeoutMs } = params;
  const maxWebSimilarityPct = webMatches.reduce(
    (max, match) => Math.max(max, match.similarityPct),
    0
  );
  const { originalityScore } = computeDeterministicOriginalityScore({
    wordCount: stats.wordCount,
    burstinessRatio: stats.burstinessRatio,
    mattrLexicalDiversity: stats.lexicalDiversity,
    clicheCount: stats.clicheHits.length,
    repeatedPhraseCount: stats.repeatedPhrases.length,
    maxWebSimilarityPct
  });
  const verdict = verdictFromOriginalityScore(originalityScore, stats.clicheHits.length);
  const systemInstruction = `You are PageLens Writing Style Reviewer, a careful editorial analyst.
IMPORTANT: The writing style score has already been computed deterministically in code. Do NOT output numeric scores or verdicts.
Rules:
- Describe writing style signals only: sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap.
- NEVER state or imply who or what wrote the text (these describe writing style and cannot tell authorship).
- Quote 4-10 sentences VERBATIM from TEXT TO INSPECT. Any sentence not found verbatim in the source text will be automatically dropped.
- For each sentence, assign flag ('original', 'generic', 'ai-pattern', or 'boilerplate'), certainty ('low', 'medium', or 'high' \u2014 never a number), a short evidence-based reason, and a clearer, specific rewrite suggestion.
- Provide 4-5 concise signal observations covering sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap.`;
  const userPayload = `SOURCE: ${params.sourceLabel || "Pasted Copy"}
DETERMINISTIC WRITING STYLE SCORE: ${originalityScore === null ? "Insufficient text (<30 words)" : `${originalityScore}/100`} (label: ${verdict})
MEASURED WRITING STYLE SIGNALS:
- Word count: ${stats.wordCount}
- Average sentence length: ${stats.avgSentenceLength} words
- Sentence variety (burstiness): ${stats.burstinessRatio}/100
- Vocabulary variety (MATTR-100): ${stats.lexicalDiversity}%
- Stock phrases matched: ${stats.clicheHits.length ? stats.clicheHits.join(", ") : "none"}
- Repeated phrases (3-grams): ${stats.repeatedPhrases.length ? stats.repeatedPhrases.join(", ") : "none"}
- Web overlap: ${webMatches.length ? webMatches.map((m) => `${m.similarityPct}% (${m.matchedUrl})`).join(", ") : searchProvider === "none" ? "web search not configured" : "none"}

TEXT TO INSPECT:
${redactSensitiveText(text).slice(0, 6e3)}`;
  const fallbackPlag = buildDeterministicFallbackPlagiarismCommentary({
    originalityScore,
    verdict,
    sourceText: text,
    stats,
    webMatches,
    searchProvider
  });
  let aiResult;
  let commentarySource = "gemini";
  try {
    aiResult = await createJsonInteraction({
      systemInstruction,
      input: userPayload,
      schema: PLAGIARISM_SCHEMA,
      thinkingLevel: "minimal",
      timeoutMs: geminiTimeoutMs
    });
  } catch (err) {
    console.warn(
      "[gemini] Falling back to deterministic writing style commentary:",
      err instanceof Error ? scrubSensitiveErrorText(err.message) : "upstream failure"
    );
    aiResult = fallbackPlag;
    commentarySource = "fallback";
  }
  const rawSentences = Array.isArray(aiResult.sentences) && aiResult.sentences.length > 0 ? aiResult.sentences : fallbackPlag.sentences;
  const toCandidates = (items, prefix) => items.filter((s) => Boolean(s && typeof s === "object" && typeof s.text === "string")).slice(0, 16).map((s, idx) => ({
    id: `${prefix}-${idx}`,
    text: s.text,
    flag: s.flag === "original" || s.flag === "generic" || s.flag === "ai-pattern" || s.flag === "boilerplate" ? s.flag : "generic",
    confidence: certaintyToDeterministicConfidence(s.certainty),
    reason: typeof s.reason === "string" ? s.reason : "",
    rewrite: typeof s.rewrite === "string" ? s.rewrite : ""
  }));
  const primaryVerification = verifySentencesAgainstSource(
    toCandidates(rawSentences, "plag-s"),
    text
  );
  let verifiedSentences = primaryVerification.verified;
  const droppedCount = primaryVerification.droppedCount;
  if (verifiedSentences.length === 0 && fallbackPlag.sentences.length > 0) {
    verifiedSentences = verifySentencesAgainstSource(
      toCandidates(fallbackPlag.sentences, "plag-fb"),
      text
    ).verified;
  }
  const aiSignals = Array.isArray(aiResult.signals) ? aiResult.signals.filter((sig) => Boolean(sig && typeof sig === "object")).slice(0, 5).map((sig) => ({
    label: typeof sig.label === "string" && sig.label.trim() ? sig.label.trim() : "Signal",
    value: typeof sig.value === "string" && sig.value.trim() ? sig.value.trim() : "\u2014",
    interpretation: typeof sig.interpretation === "string" ? sig.interpretation : ""
  })) : [];
  const safeSignals = commentarySource === "gemini" && aiSignals.length >= 4 ? aiSignals : fallbackPlag.signals;
  return {
    id: crypto2.randomUUID(),
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    sourceLabel: params.sourceLabel?.trim() || "Pasted Copy",
    sourceUrl: params.sourceUrl,
    wordCount: stats.wordCount,
    originalityScore,
    verdict,
    summary: typeof aiResult.summary === "string" && aiResult.summary.trim() ? aiResult.summary.trim() : fallbackPlag.summary,
    writingStyleNote: WRITING_STYLE_NOTE,
    burstinessScore: stats.burstinessRatio,
    lexicalDiversity: stats.lexicalDiversity,
    lexicalDiversityMethod: "MATTR-100",
    repeatedPhraseCount: stats.repeatedPhrases.length,
    clicheHits: stats.clicheHits,
    webMatches,
    searchProvider,
    droppedUnverifiedSentences: droppedCount,
    disclaimer: ORIGINALITY_DISCLAIMER,
    commentarySource,
    signals: safeSignals,
    sentences: verifiedSentences,
    rawTextPreview: text.slice(0, 1800)
  };
}

// server/pagespeed.ts
function finiteNonNeg(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : void 0;
}
function parsePsiVitals(data) {
  const lh = data.lighthouseResult;
  const rawScore = finiteNonNeg(lh?.categories?.performance?.score);
  if (rawScore === void 0) {
    return void 0;
  }
  const performanceScore = Math.max(0, Math.min(100, Math.round(rawScore * 100)));
  const audits = lh?.audits ?? {};
  const field = data.loadingExperience?.metrics;
  const fallbackLcpMs = performanceScore >= 90 ? 1800 : performanceScore >= 50 ? 3200 : 4800;
  const fallbackFcpMs = performanceScore >= 90 ? 1100 : performanceScore >= 50 ? 2200 : 3500;
  const fallbackCls = performanceScore >= 90 ? 0.05 : performanceScore >= 50 ? 0.14 : 0.28;
  const fallbackTbtMs = performanceScore >= 90 ? 90 : performanceScore >= 50 ? 280 : 650;
  const lcpMs = Math.round(
    finiteNonNeg(field?.LARGEST_CONTENTFUL_PAINT_MS?.percentile) ?? finiteNonNeg(audits["largest-contentful-paint"]?.numericValue) ?? fallbackLcpMs
  );
  const rawFieldCls = finiteNonNeg(field?.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile);
  const rawAuditCls = finiteNonNeg(audits["cumulative-layout-shift"]?.numericValue);
  const cls = Number(
    ((rawFieldCls !== void 0 ? rawFieldCls / 100 : void 0) ?? rawAuditCls ?? fallbackCls).toFixed(3)
  );
  const fieldInp = finiteNonNeg(field?.INTERACTION_TO_NEXT_PAINT?.percentile);
  const hasFieldInp = fieldInp !== void 0;
  const inpOrTbtMs = Math.round(
    fieldInp ?? finiteNonNeg(audits["total-blocking-time"]?.numericValue) ?? fallbackTbtMs
  );
  const fcpMs = Math.round(
    finiteNonNeg(field?.FIRST_CONTENTFUL_PAINT_MS?.percentile) ?? finiteNonNeg(audits["first-contentful-paint"]?.numericValue) ?? fallbackFcpMs
  );
  const speedIndexRaw = finiteNonNeg(audits["speed-index"]?.numericValue);
  const ttfbRaw = finiteNonNeg(audits["server-response-time"]?.numericValue);
  const byteWeightRaw = finiteNonNeg(audits["total-byte-weight"]?.numericValue);
  return {
    performanceScore,
    lcpMs,
    cls,
    inpOrTbtMs,
    fcpMs,
    speedIndexMs: speedIndexRaw !== void 0 ? Math.round(speedIndexRaw) : void 0,
    ttfbMs: ttfbRaw !== void 0 ? Math.round(ttfbRaw) : void 0,
    totalByteWeightKb: byteWeightRaw !== void 0 ? Math.round(byteWeightRaw / 1024) : void 0,
    metricType: hasFieldInp ? "INP" : "TBT",
    fetchedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function fetchStrategy(targetUrl, strategy, apiKey, timeoutMs = 15e3) {
  const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  endpoint.searchParams.set("url", targetUrl);
  endpoint.searchParams.set("strategy", strategy);
  endpoint.searchParams.set("category", "performance");
  endpoint.searchParams.set("key", apiKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint.toString(), {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      throw badGateway(
        `PageSpeed Insights (${strategy}) returned HTTP ${response.status}.`,
        "PAGESPEED_FAILURE"
      );
    }
    const payload = await response.json();
    const vitals = parsePsiVitals(payload);
    if (!vitals) {
      throw badGateway(
        `PageSpeed Insights (${strategy}) did not include a Lighthouse performance score.`,
        "PAGESPEED_FAILURE"
      );
    }
    return vitals;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw badGateway(
        `PageSpeed Insights (${strategy}) timed out after ${timeoutMs}ms.`,
        "PAGESPEED_TIMEOUT"
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
async function fetchPageSpeedMetrics(targetUrl, opts = {}) {
  const apiKey = process.env.PAGESPEED_API_KEY?.trim();
  if (!apiKey) {
    if (opts.strict) {
      throw badGateway(
        "PAGESPEED_API_KEY is not configured on the server.",
        "PAGESPEED_MISSING_KEY"
      );
    }
    return {
      source: "estimated",
      note: "Estimated from HTML size and script counts because PAGESPEED_API_KEY is not configured."
    };
  }
  const defaultTimeoutMs = process.env.VERCEL === "1" ? 5500 : 7500;
  try {
    const [mobileResult, desktopResult] = await Promise.allSettled([
      fetchStrategy(targetUrl, "mobile", apiKey, opts.timeoutMs ?? defaultTimeoutMs),
      fetchStrategy(targetUrl, "desktop", apiKey, opts.timeoutMs ?? defaultTimeoutMs)
    ]);
    const mobile = mobileResult.status === "fulfilled" ? mobileResult.value : void 0;
    const desktop = desktopResult.status === "fulfilled" ? desktopResult.value : void 0;
    if (!mobile && !desktop) {
      const reason = mobileResult.status === "rejected" ? mobileResult.reason instanceof Error ? mobileResult.reason.message : "Unknown error" : "No data returned";
      if (opts.strict) {
        throw badGateway(
          `PageSpeed Insights failed for both mobile and desktop: ${reason}`,
          "PAGESPEED_FAILURE"
        );
      }
      return {
        source: "estimated",
        note: `Estimated from HTML metrics because PageSpeed Insights failed (${reason}).`
      };
    }
    const partialNote = !mobile || !desktop ? `Partial PageSpeed response (${mobile ? "mobile" : "desktop"} only).` : void 0;
    return {
      source: "pagespeed",
      mobile,
      desktop,
      note: partialNote
    };
  } catch (err) {
    if (opts.strict) throw err;
    const reason = err instanceof Error ? err.message : "Upstream error";
    return {
      source: "estimated",
      note: `Estimated from HTML metrics because PageSpeed Insights failed (${reason}).`
    };
  }
}

// server/security.ts
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
var BLOCKED_HOSTNAMES = /* @__PURE__ */ new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata.goog",
  "metadata"
]);
function isPrivateIpv4(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true;
  return false;
}
function isPrivateIpv6(ip) {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;
  if (normalized.startsWith("fe80:") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
    return true;
  }
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("ff")) return true;
  if (normalized.startsWith("::ffff:")) {
    const tail = normalized.slice("::ffff:".length);
    if (net.isIPv4(tail)) return isPrivateIpv4(tail);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (hexMatch) {
      const high = parseInt(hexMatch[1], 16);
      const low = parseInt(hexMatch[2], 16);
      const dotted = `${high >> 8 & 255}.${high & 255}.${low >> 8 & 255}.${low & 255}`;
      return isPrivateIpv4(dotted);
    }
  }
  return false;
}
function isBlockedIp(address) {
  const family = net.isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return true;
}
async function assertSafeExternalUrl(rawUrl) {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    throw new Error("Please enter a valid web address (for example, https://example.com).");
  }
  const schemeMatch = /^([a-z][a-z0-9+.-]*):(\/\/|[^0-9])/i.exec(
    trimmed.replace(/^[\s"'`“”‘’<(\[]+/, "")
  );
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      throw new Error("Only HTTP and HTTPS websites can be scanned.");
    }
  }
  const parsedResult = parseNormalizedUrl(trimmed, {
    stripHash: true,
    allowLocalhost: true
  });
  if (!parsedResult) {
    throw new Error("Please enter a valid web address (for example, https://example.com).");
  }
  const { url: parsed, explicitScheme } = parsedResult;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS websites can be scanned.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Addresses containing embedded credentials are not allowed.");
  }
  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      throw new Error("The URL contains an invalid port number.");
    }
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".localhost") || hostname.endsWith(".arpa")) {
    throw new Error("Local or private network addresses cannot be scanned from the server.");
  }
  const ipFamily = net.isIP(hostname);
  if (ipFamily === 4 || ipFamily === 6) {
    if (isBlockedIp(hostname)) {
      throw new Error("Private or reserved IP addresses cannot be scanned.");
    }
    return {
      url: parsed,
      pinnedAddress: hostname,
      family: ipFamily,
      addresses: [{ address: hostname, family: ipFamily }],
      explicitScheme
    };
  }
  let records;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve domain "${hostname}". Check the URL or try pasting the page HTML.`);
  }
  if (!records.length) {
    throw new Error(`No network records found for "${hostname}".`);
  }
  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new Error("This domain resolves to a private network address and cannot be scanned.");
    }
  }
  const seen = /* @__PURE__ */ new Set();
  const normalizedRecords = [];
  for (const record of records) {
    const fam = record.family === 6 ? 6 : 4;
    if (!seen.has(record.address)) {
      seen.add(record.address);
      normalizedRecords.push({ address: record.address, family: fam });
    }
  }
  normalizedRecords.sort((a, b) => a.family - b.family);
  const preferred = normalizedRecords[0];
  return {
    url: parsed,
    pinnedAddress: preferred.address,
    family: preferred.family,
    addresses: normalizedRecords,
    explicitScheme
  };
}
function extractNodeHeaders(rawHeaders) {
  const responseHeaders = {};
  let setCookies = [];
  for (const [key, value] of Object.entries(rawHeaders)) {
    const lk = key.toLowerCase();
    if (lk === "set-cookie") {
      if (Array.isArray(value)) {
        setCookies = value.slice(0, 20);
      } else if (typeof value === "string") {
        setCookies = [value];
      }
      continue;
    }
    if (typeof value === "string") {
      responseHeaders[lk] = value.slice(0, 1e3);
    } else if (Array.isArray(value)) {
      responseHeaders[lk] = value.join(", ").slice(0, 1e3);
    }
  }
  const rawLocation = rawHeaders["location"];
  const location = typeof rawLocation === "string" ? rawLocation.trim() : Array.isArray(rawLocation) && typeof rawLocation[0] === "string" ? rawLocation[0].trim() : void 0;
  const contentType = (typeof rawHeaders["content-type"] === "string" ? rawHeaders["content-type"] : "").toLowerCase();
  const contentEncoding = (typeof rawHeaders["content-encoding"] === "string" ? rawHeaders["content-encoding"] : "").toLowerCase();
  return { responseHeaders, setCookies, location, contentType, contentEncoding };
}
function sanitizeRequestPath(url) {
  const raw = `${url.pathname || "/"}${url.search || ""}`;
  const cleaned = raw.replace(/[\r\n\0-\x1F\x7F]+/g, "").replace(/ /g, "%20");
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}
function decodeResponseBody(body, contentEncoding, contentType, maxBytes) {
  const maxOutputLength = Math.max(maxBytes * 4, 8e6);
  let decodedBuffer = body;
  const encodings = contentEncoding.split(",").map((e) => e.trim().toLowerCase()).filter((e) => e && e !== "identity");
  if (encodings.length > 0) {
    for (const enc of [...encodings].reverse()) {
      try {
        if (enc === "gzip" || enc === "x-gzip") {
          decodedBuffer = zlib.gunzipSync(decodedBuffer, { maxOutputLength });
        } else if (enc === "br") {
          decodedBuffer = zlib.brotliDecompressSync(decodedBuffer, { maxOutputLength });
        } else if (enc === "deflate") {
          try {
            decodedBuffer = zlib.inflateSync(decodedBuffer, { maxOutputLength });
          } catch {
            decodedBuffer = zlib.inflateRawSync(decodedBuffer, { maxOutputLength });
          }
        }
      } catch {
        break;
      }
    }
  } else if (decodedBuffer.length >= 2 && decodedBuffer[0] === 31 && decodedBuffer[1] === 139) {
    try {
      decodedBuffer = zlib.gunzipSync(decodedBuffer, { maxOutputLength });
    } catch {
    }
  }
  const charsetMatch = /charset\s*=\s*["']?([a-zA-Z0-9._-]+)["']?/i.exec(contentType);
  const charset = charsetMatch?.[1]?.toLowerCase() || "utf-8";
  try {
    return new TextDecoder(charset, { fatal: false }).decode(decodedBuffer);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(decodedBuffer);
  }
}
function requestSinglePinnedAddress(target, addressRecord, opts) {
  return new Promise((resolve, reject) => {
    const isHttps = target.url.protocol === "https:";
    const transport = isHttps ? https : http;
    const hostname = target.url.hostname.replace(/^\[|\]$/g, "");
    const port = target.url.port ? Number(target.url.port) : isHttps ? 443 : 80;
    const path = sanitizeRequestPath(target.url);
    let settled = false;
    const done = (fn) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const pinnedLookup = (_host, options, callback) => {
      const wantsAll = typeof options === "object" && options !== null && options.all === true;
      if (wantsAll) {
        callback(null, [{ address: addressRecord.address, family: addressRecord.family }]);
      } else {
        callback(null, addressRecord.address, addressRecord.family);
      }
    };
    const headers = opts.minimalHeaders ? {
      Host: target.url.host,
      "User-Agent": "Mozilla/5.0 (compatible; PageLensBot/2.2; +https://pagelens.app)",
      Accept: opts.accept,
      "Accept-Encoding": "gzip, deflate, br",
      Connection: "close"
    } : {
      Host: target.url.host,
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: opts.accept,
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      "Cache-Control": "no-cache",
      "Upgrade-Insecure-Requests": "1",
      Connection: "close"
    };
    if (opts.cookieHeader) {
      headers.Cookie = opts.cookieHeader;
    }
    const req = transport.request(
      {
        protocol: target.url.protocol,
        hostname,
        port,
        path,
        method: "GET",
        lookup: pinnedLookup,
        servername: isHttps && net.isIP(hostname) === 0 ? hostname : void 0,
        headers
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;
        if (statusCode >= 300 && statusCode < 400) {
          res.resume();
          done(() => resolve({ statusCode, headers: res.headers, body: Buffer.alloc(0) }));
          return;
        }
        const chunks = [];
        let received = 0;
        res.on("data", (chunk) => {
          if (received >= opts.maxBytes) {
            res.destroy();
            return;
          }
          const remaining = opts.maxBytes - received;
          const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
          chunks.push(slice);
          received += slice.length;
          if (received >= opts.maxBytes) {
            res.destroy();
            done(
              () => resolve({
                statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks)
              })
            );
          }
        });
        res.on("end", () => {
          done(
            () => resolve({
              statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks)
            })
          );
        });
        res.on("close", () => {
          done(
            () => resolve({
              statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks)
            })
          );
        });
        res.on("error", (err) => {
          done(() => reject(err));
        });
      }
    );
    const timer = setTimeout(() => {
      req.destroy(new Error("TIMEOUT"));
    }, opts.timeoutMs);
    req.on("error", (err) => {
      done(() => reject(err));
    });
    req.end();
  });
}
function isRetryableNetworkError(err) {
  if (!(err instanceof Error)) return false;
  if (err.message === "TIMEOUT") return true;
  const code = err.code;
  return code === "ECONNREFUSED" || code === "EHOSTUNREACH" || code === "ENETUNREACH" || code === "ETIMEDOUT" || code === "ECONNRESET" || code === "EPIPE" || code === "EAI_AGAIN";
}
async function requestPinned(target, opts) {
  const candidates = target.addresses.slice(0, 3);
  let lastError;
  for (let i = 0; i < candidates.length; i++) {
    const addr = candidates[i];
    try {
      const res = await requestSinglePinnedAddress(target, addr, opts);
      if ((res.statusCode === 400 || res.statusCode === 403 || res.statusCode === 505) && i === 0) {
        try {
          const fallbackRes = await requestSinglePinnedAddress(target, addr, {
            ...opts,
            minimalHeaders: true
          });
          if (fallbackRes.statusCode >= 200 && fallbackRes.statusCode < 400) {
            return fallbackRes;
          }
          return res.statusCode === 403 ? fallbackRes : res;
        } catch {
          return res;
        }
      }
      return res;
    } catch (err) {
      lastError = err;
      if (!isRetryableNetworkError(err) || i === candidates.length - 1) {
        throw err;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Could not reach the target website.");
}
function mergeRedirectCookies(jar, setCookies) {
  for (const raw of setCookies) {
    const firstPart = raw.split(";")[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx <= 0) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const val = firstPart.slice(eqIdx + 1).trim();
    if (name) {
      jar.set(name, val);
    }
  }
}
function formatCookieHeader(jar) {
  if (jar.size === 0) return void 0;
  return Array.from(jar.entries()).slice(0, 12).map(([k, v]) => `${k}=${v}`).join("; ");
}
function buildHttpErrorMessage(statusCode, responseHeaders = {}, bodyPreview = "") {
  if (statusCode === 400) {
    return "The target site returned HTTP 400 (Bad Request). Check that the URL path and query are valid, or paste the page HTML directly.";
  }
  if (statusCode === 401 || statusCode === 403) {
    return `The site blocked automated access (HTTP ${statusCode}). Paste the page HTML instead to inspect it immediately.`;
  }
  if (statusCode === 404 || statusCode === 410) {
    const vercelErr = responseHeaders["x-vercel-error"] || "";
    if (vercelErr.toUpperCase() === "DEPLOYMENT_NOT_FOUND" || /DEPLOYMENT_NOT_FOUND|deployment could not be found/i.test(bodyPreview)) {
      return `The target URL returned Vercel HTTP ${statusCode} (DEPLOYMENT_NOT_FOUND) \u2014 this Vercel deployment is inactive or does not exist. Check the live domain or paste the page HTML directly.`;
    }
    return `The requested page was not found on the site (HTTP ${statusCode}). Check the URL path or scan the site homepage.`;
  }
  if (statusCode === 429) {
    return "The target website is rate-limiting requests (HTTP 429). Wait a moment or paste the page HTML directly.";
  }
  if (statusCode === 505) {
    return "The target server returned HTTP 505 (HTTP Version Not Supported). Try pasting the page HTML instead.";
  }
  if (statusCode >= 500) {
    return `The target website returned a server error (HTTP ${statusCode}). Try again shortly or paste the page HTML directly.`;
  }
  return `The site responded with HTTP ${statusCode}. Try pasting the page HTML or uploading the file directly.`;
}
async function safeFetchHtml(rawUrl, maxBytes = 2e6, timeoutMs = 12e3) {
  const result = await safeFetchText(rawUrl, {
    maxBytes,
    timeoutMs,
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    allowedContentTypes: ["text/html", "application/xhtml", "text/plain"],
    unexpectedTypeMessage: (ct) => `This link returned "${ct}" instead of a web page.`
  });
  return {
    html: result.text,
    finalUrl: result.finalUrl,
    statusCode: result.statusCode,
    fetchTimeMs: result.fetchTimeMs,
    responseHeaders: result.responseHeaders,
    setCookies: result.setCookies
  };
}
async function safeFetchText(rawUrl, opts = {}) {
  const maxBytes = opts.maxBytes ?? 2e6;
  const timeoutMs = opts.timeoutMs ?? 12e3;
  const allowedContentTypes = opts.allowedContentTypes ?? [
    "application/xml",
    "text/xml",
    "text/plain",
    "application/rss+xml",
    "application/atom+xml",
    "application/octet-stream"
  ];
  const accept = opts.accept ?? "application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8";
  const start = Date.now();
  let currentTarget = await assertSafeExternalUrl(rawUrl);
  const explicitScheme = currentTarget.explicitScheme;
  let triedHttpFallback = false;
  const cookieJar = /* @__PURE__ */ new Map();
  let cookieHost = currentTarget.url.hostname.toLowerCase();
  for (let hop = 0; hop < 6; hop++) {
    let response;
    try {
      const cookieHeader = currentTarget.url.hostname.toLowerCase() === cookieHost ? formatCookieHeader(cookieJar) : void 0;
      response = await requestPinned(currentTarget, {
        accept,
        maxBytes,
        timeoutMs,
        cookieHeader
      });
    } catch (err) {
      if (!explicitScheme && !triedHttpFallback && currentTarget.url.protocol === "https:") {
        triedHttpFallback = true;
        const httpUrl = new URL(currentTarget.url.toString());
        httpUrl.protocol = "http:";
        currentTarget = await assertSafeExternalUrl(httpUrl.toString());
        cookieJar.clear();
        cookieHost = currentTarget.url.hostname.toLowerCase();
        continue;
      }
      if (err instanceof Error && err.message === "TIMEOUT") {
        throw new Error("The target website took too long to respond. Try pasting its HTML or text instead.");
      }
      throw new Error("Could not reach the target website securely.");
    }
    const { responseHeaders, setCookies, location, contentType, contentEncoding } = extractNodeHeaders(
      response.headers
    );
    if (response.statusCode >= 300 && response.statusCode < 400) {
      if (!location) {
        throw new Error(`The site returned an incomplete redirect (HTTP ${response.statusCode}).`);
      }
      let nextUrl;
      try {
        nextUrl = new URL(location, currentTarget.url.toString()).toString();
      } catch {
        throw new Error("The site returned an invalid redirect destination.");
      }
      const nextTarget = await assertSafeExternalUrl(nextUrl);
      const nextHost = nextTarget.url.hostname.toLowerCase();
      if (nextHost === currentTarget.url.hostname.toLowerCase()) {
        mergeRedirectCookies(cookieJar, setCookies);
        cookieHost = nextHost;
      } else {
        cookieJar.clear();
        cookieHost = nextHost;
      }
      currentTarget = nextTarget;
      continue;
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      const errorPreview = response.body.length ? decodeResponseBody(response.body.subarray(0, 2048), contentEncoding, contentType, 2048) : "";
      throw new Error(buildHttpErrorMessage(response.statusCode, responseHeaders, errorPreview));
    }
    if (contentType && !allowedContentTypes.some((allowed) => contentType.includes(allowed))) {
      throw new Error(
        opts.unexpectedTypeMessage ? opts.unexpectedTypeMessage(contentType) : `This link returned "${contentType}" instead of expected content.`
      );
    }
    const text = decodeResponseBody(response.body, contentEncoding, contentType, maxBytes);
    return {
      text,
      finalUrl: currentTarget.url.toString(),
      statusCode: response.statusCode,
      fetchTimeMs: Date.now() - start,
      responseHeaders,
      setCookies
    };
  }
  throw new Error("Too many redirects while trying to reach that URL.");
}

// server/validation.ts
import net2 from "node:net";
import { z } from "zod";
var safeString = (max) => z.string().trim().max(max);
var optionalHttpUrl = z.preprocess(
  (val) => {
    if (typeof val !== "string") return val;
    const trimmed = val.trim();
    if (!trimmed) return void 0;
    return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: true }) ?? trimmed;
  },
  z.string().trim().max(2048).refine(
    (val) => Boolean(normalizeUrlInput(val, { stripHash: true, allowLocalhost: true })),
    { message: "Must be a valid http or https URL (for example, https://example.com)." }
  ).optional()
);
var gradeRequestSchema = z.object({
  mode: z.enum(["url", "html", "copy"]).default("url"),
  url: optionalHttpUrl,
  html: z.string().max(25e5).optional(),
  text: z.string().max(2e5).optional(),
  title: safeString(300).optional(),
  source: z.enum(["web", "extension", "batch"]).optional(),
  renderedMetrics: z.record(z.string(), z.unknown()).optional()
}).strict().superRefine((data, ctx) => {
  if (data.mode === "url" && !data.url) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["url"],
      message: "Enter a website URL to scan."
    });
  }
  if (data.mode === "html" && (!data.html || data.html.trim().length < 25)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["html"],
      message: "Paste at least a small HTML page snippet to grade."
    });
  }
  if (data.mode === "copy" && (!data.text || data.text.trim().length < 40)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["text"],
      message: "Paste at least 40 characters of page copy to evaluate."
    });
  }
});
var renderRequestSchema = z.object({
  url: z.preprocess(
    (val) => {
      if (typeof val !== "string") return val;
      const trimmed = val.trim();
      if (!trimmed) return "";
      return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false }) ?? trimmed;
    },
    z.string().trim().min(3, "Enter a website URL to render.").max(2048).refine(
      (val) => {
        const norm = normalizeUrlInput(val, { stripHash: true, allowLocalhost: false });
        if (!norm) return false;
        try {
          const bareHost = new URL(norm).hostname.replace(/^\[|\]$/g, "").toLowerCase();
          if (bareHost === "localhost" || bareHost.endsWith(".localhost")) return false;
          if (net2.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return false;
          return true;
        } catch {
          return false;
        }
      },
      { message: "Must be a valid public http or https URL." }
    )
  ),
  permissionGranted: z.literal(true, {
    error: "Explicit user permission is required before running browser rendering."
  })
}).strict();
var screenshotRequestSchema = z.object({
  url: z.preprocess(
    (val) => {
      if (typeof val !== "string") return val;
      const trimmed = val.trim();
      if (!trimmed) return "";
      return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false }) ?? trimmed;
    },
    z.string().trim().min(3, "Enter a website or public profile URL to capture.").max(2048).refine(
      (val) => {
        const norm = normalizeUrlInput(val, { stripHash: true, allowLocalhost: false });
        if (!norm) return false;
        try {
          const bareHost = new URL(norm).hostname.replace(/^\[|\]$/g, "").toLowerCase();
          if (bareHost === "localhost" || bareHost.endsWith(".localhost")) return false;
          if (net2.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return false;
          return true;
        } catch {
          return false;
        }
      },
      { message: "Must be a valid public http or https URL." }
    )
  ),
  permissionGranted: z.literal(true, {
    error: "Confirm that this page is public and you have permission to capture screenshots."
  }),
  viewports: z.array(z.enum(["desktop", "mobile", "fullpage"])).min(1, "Select at least one screenshot viewport.").max(3).default(["desktop", "mobile"]),
  format: z.enum(["png", "jpeg"]).default("jpeg"),
  includeGeminiSummary: z.boolean().optional().default(false)
}).strict();
var plagiarismRequestSchema = z.object({
  text: z.string().trim().min(40, "Paste at least 40 characters of text to analyze.").max(12e4),
  sourceLabel: safeString(200).optional(),
  sourceUrl: optionalHttpUrl,
  source: z.enum(["web", "extension", "batch"]).optional()
}).strict();
var sitemapRequestSchema = z.object({
  url: optionalHttpUrl,
  xml: z.string().max(25e5).optional(),
  source: safeString(140).optional(),
  maxUrls: z.number().int().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(200).optional()
}).strict().superRefine((data, ctx) => {
  const hasXml = typeof data.xml === "string" && data.xml.trim().length > 0;
  const hasUrl = typeof data.url === "string" && data.url.trim().length > 0;
  if (!hasXml && !hasUrl) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["url"],
      message: "Enter a sitemap URL or upload a sitemap.xml file."
    });
  }
});
var competitorsRequestSchema = z.object({
  url: z.preprocess(
    (val) => {
      if (typeof val !== "string") return val;
      const trimmed = val.trim();
      if (!trimmed) return "";
      return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false }) ?? trimmed;
    },
    z.string().trim().min(3, "Enter a website URL to find competitors.").max(2048).refine(
      (val) => {
        const norm = normalizeUrlInput(val, { stripHash: true, allowLocalhost: false });
        if (!norm) return false;
        try {
          const bareHost = new URL(norm).hostname.replace(/^\[|\]$/g, "").toLowerCase();
          if (bareHost === "localhost" || bareHost.endsWith(".localhost")) return false;
          if (net2.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return false;
          return true;
        } catch {
          return false;
        }
      },
      { message: "Must be a valid public http or https URL." }
    )
  ),
  title: safeString(300).optional(),
  description: safeString(600).optional(),
  nicheHint: safeString(200).optional()
}).strict();
var historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  type: z.enum(["all", "full", "originality"]).default("all"),
  url: optionalHttpUrl
});
var trendsQuerySchema = z.object({
  url: z.preprocess(
    (val) => {
      if (typeof val !== "string") return val;
      const trimmed = val.trim();
      if (!trimmed) return "";
      return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: true }) ?? trimmed;
    },
    z.string().trim().min(3, 'Query parameter "url" is required.').max(2048).refine(
      (val) => Boolean(normalizeUrlInput(val, { stripHash: true, allowLocalhost: true })),
      { message: 'Query parameter "url" must be a valid http or https URL.' }
    )
  ),
  scoringVersion: safeString(40).optional()
});
var authSetupSchema = z.object({
  orgId: z.string().trim().min(2).max(64).regex(/^[a-z0-9][a-z0-9_-]*$/i, "Organization ID may only contain letters, numbers, hyphens, and underscores.").default("default"),
  email: z.string().trim().email("Please enter a valid work email address.").max(254),
  password: z.string().min(12, "Use a strong password of at least 12 characters.").max(128)
}).strict();
var authLoginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(254),
  password: z.string().min(1, "Password is required.").max(128)
}).strict();
var authRegisterSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(254),
  password: z.string().min(12, "Password must be at least 12 characters.").max(128),
  role: z.enum(["member", "admin"]).default("member")
}).strict();
var retentionRequestSchema = z.object({
  retentionDays: z.number().int().min(1).max(3650).optional()
}).strict();
var auditLogQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50)
});
function parseOrThrow(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.slice(0, 6).map((issue) => ({
      path: issue.path.join(".") || "body",
      message: issue.message
    }));
    const first = fields[0];
    throw badRequest(
      first ? `Invalid input (${first.path}): ${first.message}` : "Invalid request payload.",
      "VALIDATION_ERROR",
      { fields }
    );
  }
  return result.data;
}

// server/auditPipeline.ts
function sanitizeNumber(value, min = 0, max = 1e5) {
  const n = Number(value);
  if (!Number.isFinite(n)) return void 0;
  return Math.max(min, Math.min(max, n));
}
function sanitizeAxeViolations(raw) {
  if (!Array.isArray(raw)) return void 0;
  return raw.slice(0, 30).filter((item) => Boolean(item) && typeof item === "object").map((item) => ({
    id: typeof item.id === "string" ? item.id.slice(0, 80) : "axe-rule",
    impact: typeof item.impact === "string" ? item.impact.slice(0, 24) : "moderate",
    wcagTags: Array.isArray(item.wcagTags) ? item.wcagTags.map((t) => String(t).slice(0, 40)).slice(0, 6) : ["wcag-general"],
    description: typeof item.description === "string" ? redactSensitiveText(item.description.slice(0, 400)) : "",
    help: typeof item.help === "string" ? redactSensitiveText(item.help.slice(0, 200)) : "Accessibility rule issue",
    helpUrl: typeof item.helpUrl === "string" && /^https?:\/\//i.test(item.helpUrl) ? item.helpUrl.slice(0, 300) : "https://dequeuniversity.com/rules/axe/",
    selectors: Array.isArray(item.selectors) ? item.selectors.map((s) => String(s).slice(0, 140)).slice(0, 6) : [],
    fix: typeof item.fix === "string" ? redactSensitiveText(item.fix.slice(0, 300)) : "Inspect element and remediate rule."
  }));
}
function sanitizeRenderedMetrics(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const obj = raw;
  const fontFamilies = Array.isArray(obj.fontFamilies) ? Array.from(
    new Set(
      obj.fontFamilies.map((f) => String(f).trim().slice(0, 80)).filter(Boolean)
    )
  ).slice(0, 20) : [];
  const fontSizesPx = Array.isArray(obj.fontSizesPx) ? obj.fontSizesPx.map((n) => sanitizeNumber(n, 4, 240)).filter((n) => typeof n === "number").slice(0, 30) : [];
  const paletteSample = Array.isArray(obj.paletteSample) ? obj.paletteSample.map((c) => String(c).trim().slice(0, 32)).filter(Boolean).slice(0, 20) : [];
  const spacingValuesPx = Array.isArray(obj.spacingValuesPx) ? obj.spacingValuesPx.map((n) => sanitizeNumber(n, 0, 400)).filter((n) => typeof n === "number").slice(0, 40) : [];
  let screenshotDataUrl;
  if (typeof obj.screenshotDataUrl === "string" && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(obj.screenshotDataUrl.trim()) && obj.screenshotDataUrl.length <= 14e5) {
    screenshotDataUrl = obj.screenshotDataUrl.trim();
  }
  const rawRt = obj.runtimeTiming && typeof obj.runtimeTiming === "object" ? obj.runtimeTiming : void 0;
  const runtimeTiming = rawRt ? {
    ttfbMs: sanitizeNumber(rawRt.ttfbMs, 0, 12e4),
    domInteractiveMs: sanitizeNumber(rawRt.domInteractiveMs, 0, 12e4),
    domContentLoadedMs: sanitizeNumber(rawRt.domContentLoadedMs, 0, 12e4),
    loadEventMs: sanitizeNumber(rawRt.loadEventMs, 0, 12e4),
    firstPaintMs: sanitizeNumber(rawRt.firstPaintMs, 0, 12e4),
    fcpMs: sanitizeNumber(rawRt.fcpMs, 0, 12e4),
    lcpMs: sanitizeNumber(rawRt.lcpMs, 0, 12e4),
    cls: sanitizeNumber(rawRt.cls, 0, 10),
    fpsEstimate: sanitizeNumber(rawRt.fpsEstimate, 1, 240),
    avgFrameMs: sanitizeNumber(rawRt.avgFrameMs, 1, 1e3),
    p95FrameMs: sanitizeNumber(rawRt.p95FrameMs, 1, 2e3),
    droppedFrames: sanitizeNumber(rawRt.droppedFrames, 0, 1e3),
    longTaskCount: sanitizeNumber(rawRt.longTaskCount, 0, 1e3),
    longTaskTotalMs: sanitizeNumber(rawRt.longTaskTotalMs, 0, 12e4),
    transferSizeKb: sanitizeNumber(rawRt.transferSizeKb, 0, 2e5),
    frameSamplesMs: Array.isArray(rawRt.frameSamplesMs) ? rawRt.frameSamplesMs.map((n) => sanitizeNumber(n, 0, 1e3)).filter((n) => typeof n === "number").slice(0, 60) : void 0
  } : void 0;
  const rawMem = obj.memoryTelemetry && typeof obj.memoryTelemetry === "object" ? obj.memoryTelemetry : void 0;
  const memoryTelemetry = rawMem ? {
    usedJsHeapMb: sanitizeNumber(rawMem.usedJsHeapMb, 0, 16384),
    totalJsHeapMb: sanitizeNumber(rawMem.totalJsHeapMb, 0, 16384),
    jsHeapLimitMb: sanitizeNumber(rawMem.jsHeapLimitMb, 0, 32768),
    styleRuleCount: sanitizeNumber(rawMem.styleRuleCount, 0, 2e5),
    decodedImageCount: sanitizeNumber(rawMem.decodedImageCount, 0, 5e3),
    canvasCount: sanitizeNumber(rawMem.canvasCount, 0, 500),
    iframeCount: sanitizeNumber(rawMem.iframeCount, 0, 500),
    svgCount: sanitizeNumber(rawMem.svgCount, 0, 5e3),
    source: rawMem.source === "chromium-performance-memory" ? "chromium-performance-memory" : "dom-only"
  } : void 0;
  return {
    fontFamilies,
    fontSizesPx,
    bodyFontSizePx: sanitizeNumber(obj.bodyFontSizePx, 8, 64),
    paletteHexCount: Math.round(sanitizeNumber(obj.paletteHexCount, 0, 500) ?? paletteSample.length),
    paletteSample,
    spacingValuesPx,
    spacingOnGridRatio: sanitizeNumber(obj.spacingOnGridRatio, 0, 1),
    smallTapTargets: Math.round(sanitizeNumber(obj.smallTapTargets, 0, 2e3) ?? 0),
    totalTapTargets: Math.round(sanitizeNumber(obj.totalTapTargets, 0, 2e3) ?? 0),
    exemptInlineTapTargets: obj.exemptInlineTapTargets !== void 0 ? Math.round(sanitizeNumber(obj.exemptInlineTapTargets, 0, 2e3) ?? 0) : void 0,
    exemptSpacingTapTargets: obj.exemptSpacingTapTargets !== void 0 ? Math.round(sanitizeNumber(obj.exemptSpacingTapTargets, 0, 2e3) ?? 0) : void 0,
    tapTargetThresholdPx: obj.tapTargetThresholdPx !== void 0 ? Math.round(sanitizeNumber(obj.tapTargetThresholdPx, 12, 64) ?? 24) : void 0,
    lowContrastNodes: Math.round(sanitizeNumber(obj.lowContrastNodes, 0, 2e3) ?? 0),
    minContrastRatio: sanitizeNumber(obj.minContrastRatio, 1, 21),
    viewportWidth: Math.round(sanitizeNumber(obj.viewportWidth, 200, 7680) ?? 1280),
    viewportHeight: sanitizeNumber(obj.viewportHeight, 200, 4320),
    screenshotDataUrl,
    axeViolations: sanitizeAxeViolations(obj.axeViolations),
    runtimeTiming,
    memoryTelemetry
  };
}
async function executeGradePipeline(rawBody, session) {
  const pipelineStartedAt = Date.now();
  const body = parseOrThrow(gradeRequestSchema, rawBody);
  const mode = body.mode;
  const source = body.source ?? "web";
  let html = "";
  let targetUrl;
  const title = body.title ? redactSensitiveText(body.title.slice(0, 140)) : void 0;
  let fetchTimeMs = 0;
  let statusCode;
  let responseHeaders;
  let setCookies;
  const renderedMetrics = sanitizeRenderedMetrics(body.renderedMetrics);
  if (mode === "url") {
    const rawUrl = body.url || "";
    try {
      const fetched = await safeFetchHtml(rawUrl);
      html = redactSensitiveHtml(fetched.html);
      targetUrl = redactUrlSecrets(fetched.finalUrl);
      fetchTimeMs = fetched.fetchTimeMs;
      statusCode = fetched.statusCode;
      responseHeaders = fetched.responseHeaders;
      setCookies = fetched.setCookies;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to fetch the provided URL.";
      const canRender = /HTTP 401|HTTP 403|HTTP 406|HTTP 429|took too long/i.test(msg);
      throw unprocessableEntity(
        msg,
        "URL_FETCH_FAILED",
        canRender ? { canRender: true, url: rawUrl } : void 0
      );
    }
  } else if (mode === "html") {
    html = redactSensitiveHtml((body.html || "").slice(0, 5e5));
    const normalizedBodyUrl = body.url ? normalizeUrlInput(body.url) : null;
    if (normalizedBodyUrl) {
      targetUrl = redactUrlSecrets(normalizedBodyUrl);
    }
  } else {
    const safeRawText = redactSensitiveText((body.text || "").trim());
    const safeTitle = (title || "Pasted Copy Snapshot").replace(/[<>&"]/g, "").slice(0, 120);
    const safeParagraphs = safeRawText.slice(0, 16e3).split(/\n+/).map((p) => `<p>${p.replace(/[<>&]/g, "")}</p>`).join("\n");
    html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title></head><body><main><h1>${safeTitle}</h1>${safeParagraphs}</main></body></html>`;
  }
  const metrics = extractPageMetrics(html, fetchTimeMs, statusCode, title || targetUrl, targetUrl);
  const safeExtractedText = redactSensitiveText(metrics.extractedText);
  const safeMetrics = { ...metrics, extractedText: safeExtractedText };
  if (safeMetrics.isSpaShell && !renderedMetrics) {
    const payload = {
      status: "needs-rendering",
      canRender: true,
      url: targetUrl,
      title: safeMetrics.title,
      wordCount: safeMetrics.wordCount,
      scoringVersion: SCORING_VERSION,
      message: "This URL returned a client-rendered app shell with under 15 visible words.",
      recommendation: "Grant permission to run a headless browser render, or use the PageLens Chrome Extension / Paste Rendered HTML."
    };
    throw unprocessableEntity(payload.message, "NEEDS_RENDERING", payload);
  }
  const meaningfulCount = safeMetrics.meaningfulElementCount ?? safeMetrics.imageCount + safeMetrics.linkCount + safeMetrics.buttonCount + safeMetrics.formInputs;
  if (safeMetrics.wordCount < 30 && meaningfulCount < 3) {
    throw unprocessableEntity(
      `This page does not have enough content to grade (${safeMetrics.wordCount} visible word(s) and ${meaningfulCount} meaningful element(s); at least 30 visible words or 3 images, links, buttons, or form fields are required).`,
      "INSUFFICIENT_CONTENT",
      {
        status: "insufficient-content",
        url: targetUrl,
        wordCount: safeMetrics.wordCount,
        meaningfulElementCount: meaningfulCount,
        scoringVersion: SCORING_VERSION
      }
    );
  }
  const [pageSpeed, serverAxeViolations, webSearch] = await Promise.all([
    targetUrl && mode !== "copy" ? fetchPageSpeedMetrics(targetUrl) : Promise.resolve({
      source: "estimated",
      note: "Local HTML/copy snapshot \u2014 no public URL provided for PageSpeed Insights."
    }),
    runAxeOnHtml(html, { includeColorContrast: false }),
    safeMetrics.wordCount >= 25 ? searchWebForMatches(safeExtractedText, targetUrl) : Promise.resolve({ provider: "none", matches: [] })
  ]);
  const axeViolations = mergeAxeViolations(serverAxeViolations, renderedMetrics?.axeViolations);
  const totalBudgetMs = process.env.VERCEL === "1" ? 21500 : 23e3;
  const remainingMs = totalBudgetMs - (Date.now() - pipelineStartedAt);
  const geminiTimeoutMs = Math.max(4500, Math.min(12e3, remainingMs));
  const audit = await runWebsiteAuditWithGemini({
    inputMode: mode,
    targetUrl,
    title,
    metrics: safeMetrics,
    htmlSnippet: redactSensitiveHtml(html.slice(0, 4500)),
    pageSpeed,
    axeViolations,
    renderedMetrics,
    webMatches: webSearch.matches,
    searchProvider: webSearch.provider,
    source,
    geminiTimeoutMs
  });
  const diagnostics = buildTechnicalDiagnostics({
    html,
    inputMode: mode,
    targetUrl,
    metrics: safeMetrics,
    pageSpeed,
    renderedMetrics,
    responseHeaders,
    setCookies
  });
  audit.diagnostics = diagnostics;
  if (session) {
    await saveAuditRecord(audit, session.orgId);
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.email,
      action: "audit.created",
      target: targetUrl || audit.title,
      metadata: {
        auditId: audit.id,
        mode,
        source,
        overallScore: audit.overallScore
      }
    });
  }
  return audit;
}
async function executePlagiarismPipeline(rawBody, session) {
  const pipelineStartedAt = Date.now();
  const body = parseOrThrow(plagiarismRequestSchema, rawBody);
  const redactedText = redactSensitiveText(body.text);
  const sourceLabel = body.sourceLabel ? redactSensitiveText(body.sourceLabel.slice(0, 120)) : void 0;
  const normalizedSourceUrl = body.sourceUrl ? normalizeUrlInput(body.sourceUrl) : null;
  const sourceUrl = normalizedSourceUrl ? redactUrlSecrets(normalizedSourceUrl) : void 0;
  const source = body.source === "extension" ? "extension" : "web";
  const stats = analyzeTextSignals(redactedText);
  const webSearch = stats.wordCount >= 20 ? await searchWebForMatches(redactedText, sourceUrl) : { provider: "none", matches: [] };
  const totalBudgetMs = process.env.VERCEL === "1" ? 21500 : 23e3;
  const remainingMs = totalBudgetMs - (Date.now() - pipelineStartedAt);
  const geminiTimeoutMs = Math.max(4500, Math.min(12e3, remainingMs));
  const report = await runPlagiarismAuditWithGemini({
    text: redactedText.slice(0, 16e3),
    sourceLabel,
    sourceUrl,
    stats,
    webMatches: webSearch.matches,
    searchProvider: webSearch.provider,
    geminiTimeoutMs
  });
  if (session) {
    const record = {
      id: report.id,
      type: "originality",
      scoringVersion: SCORING_VERSION,
      createdAt: report.createdAt,
      targetUrl: report.sourceUrl,
      title: report.sourceLabel,
      originality: report,
      source
    };
    await saveAuditRecord(record, session.orgId);
    await recordAuditEvent({
      orgId: session.orgId,
      actor: session.email,
      action: "originality.created",
      target: sourceUrl || sourceLabel || "copy-check",
      metadata: {
        reportId: report.id,
        source,
        originalityScore: report.originalityScore
      }
    });
  }
  return report;
}

// server/auth.ts
import crypto3 from "node:crypto";
var SESSION_TTL_SECONDS = 12 * 60 * 60;
var secretGlobalKey = "__pagelens_ephemeral_session_secret__";
var revokedGlobalKey = "__pagelens_revoked_jtis__";
var g2 = globalThis;
function getSessionSecret() {
  const configured = process.env.PAGELENS_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (!g2[secretGlobalKey]) {
    g2[secretGlobalKey] = crypto3.randomBytes(32).toString("hex");
  }
  return g2[secretGlobalKey];
}
function getRevokedJtis() {
  if (!g2[revokedGlobalKey]) {
    g2[revokedGlobalKey] = /* @__PURE__ */ new Map();
  }
  return g2[revokedGlobalKey];
}
function pruneRevokedJtis() {
  const nowSec = Math.floor(Date.now() / 1e3);
  const map = getRevokedJtis();
  for (const [jti, exp] of map.entries()) {
    if (exp <= nowSec) map.delete(jti);
  }
}
function hashPassword(password) {
  const salt = crypto3.randomBytes(16).toString("hex");
  const derived = crypto3.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}
function verifyPassword(password, storedHash) {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto3.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto3.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
function safeEqualStrings(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto3.timingSafeEqual(bufA, bufB);
}
function getEnvAdminConfig() {
  const email = process.env.PAGELENS_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.PAGELENS_ADMIN_PASSWORD;
  if (!email || !password || password.length < 8) return null;
  const orgId = (process.env.PAGELENS_ORG_ID?.trim() || "default").replace(/[^a-zA-Z0-9_-]/g, "");
  return { orgId: orgId || "default", email, password };
}
function base64UrlEncode(input) {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - padded.length % 4) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}
function signPayload(encodedPayload) {
  return base64UrlEncode(
    crypto3.createHmac("sha256", getSessionSecret()).update(encodedPayload).digest()
  );
}
function issueSessionToken(params) {
  const nowSec = Math.floor(Date.now() / 1e3);
  const payload = {
    sub: params.userId,
    email: params.email.toLowerCase(),
    orgId: params.orgId,
    role: params.role,
    jti: crypto3.randomUUID(),
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encoded);
  return {
    token: `${encoded}.${signature}`,
    session: {
      userId: payload.sub,
      email: payload.email,
      orgId: payload.orgId,
      role: payload.role,
      jti: payload.jti,
      exp: payload.exp,
      provider: "local"
    }
  };
}
function verifyLocalToken(token) {
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig || sig.includes(".")) return null;
  const expectedSig = signPayload(encoded);
  if (!safeEqualStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(encoded).toString("utf8"));
    if (!parsed.sub || !parsed.email || !parsed.orgId || !parsed.jti || !parsed.exp) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1e3);
    if (parsed.exp <= nowSec) return null;
    if (getRevokedJtis().has(parsed.jti)) return null;
    return {
      userId: parsed.sub,
      email: parsed.email,
      orgId: parsed.orgId,
      role: parsed.role === "admin" ? "admin" : "member",
      jti: parsed.jti,
      exp: parsed.exp,
      provider: "local"
    };
  } catch {
    return null;
  }
}
async function verifySupabaseJwt(token) {
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  if (token.split(".").length !== 3) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5e3);
  try {
    const res = await fetch(`${cfg.url}/auth/v1/user`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${token}`
      }
    });
    if (!res.ok) return null;
    const user = await res.json();
    if (!user.id || !user.email) return null;
    const orgId = typeof user.app_metadata?.org_id === "string" && user.app_metadata.org_id.trim() ? user.app_metadata.org_id.trim() : null;
    if (!orgId) {
      return null;
    }
    return {
      userId: user.id,
      email: user.email.toLowerCase(),
      orgId,
      role: user.app_metadata?.role === "admin" ? "admin" : "member",
      jti: `sb:${user.id}`,
      exp: Math.floor(Date.now() / 1e3) + 3600,
      provider: "supabase"
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function extractBearerToken(headers) {
  const raw = headers.authorization ?? headers.Authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}
async function getSessionFromRequest(req) {
  const token = extractBearerToken(req.headers ?? {});
  if (!token) return null;
  const localSession = verifyLocalToken(token);
  if (localSession) return localSession;
  return verifySupabaseJwt(token);
}
async function requireAuthSession(req) {
  const session = await getSessionFromRequest(req);
  if (!session) {
    throw unauthorized("Sign in required to access organization records.");
  }
  return session;
}
async function requireAdminSession(req) {
  const session = await requireAuthSession(req);
  if (session.role !== "admin") {
    throw forbidden("Organization admin permission is required for this action.");
  }
  return session;
}
async function getAuthStatus(req) {
  const session = await getSessionFromRequest(req);
  const envAdmin = getEnvAdminConfig();
  const accountCount = envAdmin ? 1 : await countOrgAccounts();
  return {
    authenticated: Boolean(session),
    setupRequired: !envAdmin && accountCount === 0,
    session: session ? {
      email: session.email,
      orgId: session.orgId,
      role: session.role,
      expiresAt: new Date(session.exp * 1e3).toISOString()
    } : null
  };
}
async function setupInitialOrgAdmin(params) {
  if (getEnvAdminConfig()) {
    throw conflict(
      "Organization admin is already configured via server environment variables.",
      "SETUP_LOCKED"
    );
  }
  const existingCount = await countOrgAccounts();
  if (existingCount > 0) {
    throw conflict(
      "Initial organization setup has already been completed. Please sign in.",
      "SETUP_LOCKED"
    );
  }
  const account = {
    id: crypto3.randomUUID(),
    orgId: params.orgId.trim(),
    email: params.email.trim().toLowerCase(),
    passwordHash: hashPassword(params.password),
    role: "admin",
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await createOrgAccount(account);
  const issued = issueSessionToken({
    userId: account.id,
    email: account.email,
    orgId: account.orgId,
    role: account.role
  });
  await recordAuditEvent({
    orgId: account.orgId,
    actor: account.email,
    action: "auth.org_initialized",
    target: account.orgId
  });
  return issued;
}
async function loginWithCredentials(params) {
  const normalizedEmail = params.email.trim().toLowerCase();
  const envAdmin = getEnvAdminConfig();
  if (envAdmin && safeEqualStrings(normalizedEmail, envAdmin.email)) {
    if (safeEqualStrings(params.password, envAdmin.password)) {
      const issued2 = issueSessionToken({
        userId: `env-admin:${envAdmin.orgId}`,
        email: envAdmin.email,
        orgId: envAdmin.orgId,
        role: "admin"
      });
      await recordAuditEvent({
        orgId: envAdmin.orgId,
        actor: envAdmin.email,
        action: "auth.login",
        metadata: { provider: "env" }
      });
      return issued2;
    }
    throw unauthorized("Invalid email or password.", "INVALID_CREDENTIALS");
  }
  const account = await findOrgAccountByEmail(normalizedEmail);
  if (!account || !verifyPassword(params.password, account.passwordHash)) {
    throw unauthorized("Invalid email or password.", "INVALID_CREDENTIALS");
  }
  const issued = issueSessionToken({
    userId: account.id,
    email: account.email,
    orgId: account.orgId,
    role: account.role
  });
  await recordAuditEvent({
    orgId: account.orgId,
    actor: account.email,
    action: "auth.login",
    metadata: { role: account.role }
  });
  return issued;
}
async function registerOrgMember(adminSession, params) {
  const existing = await findOrgAccountByEmail(params.email);
  if (existing) {
    throw conflict("An account with that email already exists.", "ACCOUNT_EXISTS");
  }
  const account = {
    id: crypto3.randomUUID(),
    orgId: adminSession.orgId,
    email: params.email.trim().toLowerCase(),
    passwordHash: hashPassword(params.password),
    role: params.role,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await createOrgAccount(account);
  await recordAuditEvent({
    orgId: adminSession.orgId,
    actor: adminSession.email,
    action: "auth.member_created",
    target: account.email,
    metadata: { role: account.role }
  });
  return {
    id: account.id,
    email: account.email,
    orgId: account.orgId,
    role: account.role
  };
}
function revokeSession(session) {
  pruneRevokedJtis();
  getRevokedJtis().set(session.jti, session.exp);
}

// server/extensionZip.ts
import JSZip from "jszip";

// server/iconPng.ts
import zlib2 from "node:zlib";
var CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buffer) {
  let c = 4294967295;
  for (let i = 0; i < buffer.length; i++) {
    c = CRC_TABLE[(c ^ buffer[i]) & 255] ^ c >>> 8;
  }
  return (c ^ 4294967295) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function generatePageLensIconPng(size) {
  const rowSize = size * 4 + 1;
  const raw = Buffer.alloc(rowSize * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const half = size / 2;
  const cornerRadius = size * 0.22;
  const setPixel = (x, y, r, g3, b, a) => {
    const idx = y * rowSize + 1 + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g3;
    raw[idx + 2] = b;
    raw[idx + 3] = a;
  };
  for (let y = 0; y < size; y++) {
    raw[y * rowSize] = 0;
    for (let x = 0; x < size; x++) {
      const qx = Math.abs(x - cx) - (half - cornerRadius);
      const qy = Math.abs(y - cy) - (half - cornerRadius);
      const distBox = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cornerRadius;
      if (distBox > 0.7) {
        setPixel(x, y, 0, 0, 0, 0);
        continue;
      }
      const bgAlpha = Math.max(0, Math.min(1, 0.7 - distBox));
      const gradT = Math.max(0, Math.min(1, (x + y) / (2 * size)));
      let r = Math.round(59 + (107 - 59) * gradT);
      let g3 = Math.round(10 + (21 - 10) * gradT);
      let b = Math.round(22 + (43 - 22) * gradT);
      const dx = (x - cx) / half;
      const dy = (y - cy) / half;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      if (distBox > -Math.max(1.2, size * 0.025)) {
        r = Math.round(r * 0.3 + 235 * 0.7);
        g3 = Math.round(g3 * 0.3 + 216 * 0.7);
        b = Math.round(b * 0.3 + 221 * 0.7);
      }
      const bladePhase = (angle + Math.PI) / (2 * Math.PI) * 6;
      const bladeFrac = bladePhase - Math.floor(bladePhase);
      const gapEdge = 0.09 + (dist - 0.28) * 0.16;
      const outerRing = dist >= 0.61 && dist <= 0.7;
      const innerRing = dist >= 0.21 && dist <= 0.27;
      const shutterBlade = dist >= 0.27 && dist <= 0.62 && bladeFrac > gapEdge && bladeFrac < 0.86;
      if (outerRing || innerRing || shutterBlade) {
        r = 255;
        g3 = 255;
        b = 255;
      } else if (dist < 0.16) {
        r = 249;
        g3 = 115;
        b = 22;
      }
      setPixel(x, y, r, g3, b, Math.round(bgAlpha * 255));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib2.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

// server/extensionZip.ts
function sanitizeOrigin(origin) {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
  }
  return "http://localhost:3000";
}
function getExtensionAllowedApiOrigins(defaultApiOrigin) {
  const primary = sanitizeOrigin(defaultApiOrigin);
  const set = /* @__PURE__ */ new Set([primary]);
  const extraRaw = process.env.EXTENSION_ALLOWED_ORIGINS || "";
  for (const raw of extraRaw.split(",")) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) {
        set.add(parsed.origin);
      }
    } catch {
    }
  }
  return Array.from(set);
}
async function buildExtensionZipBuffer(defaultApiOrigin, storeOnly = false) {
  const apiOrigin = sanitizeOrigin(defaultApiOrigin);
  const allowedOrigins = getExtensionAllowedApiOrigins(apiOrigin);
  const zip = new JSZip();
  const manifest = {
    manifest_version: 3,
    name: "PageLens: Website Speed, SEO & Writing Style Checker",
    short_name: "PageLens",
    version: "2.2.0",
    description: "Page Insights & Website Analytics: speed, SEO, Google listing, accessibility, safety and writing style signals. Easy English.",
    permissions: ["activeTab", "scripting", "storage", "sidePanel"],
    optional_host_permissions: ["http://*/*", "https://*/*"],
    action: {
      default_title: "Open PageLens",
      default_popup: "popup.html",
      default_icon: {
        "16": "icons/icon16.png",
        "48": "icons/icon48.png",
        "128": "icons/icon128.png"
      }
    },
    side_panel: {
      default_path: "panel.html"
    },
    background: {
      service_worker: "background.js"
    },
    icons: {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  };
  const backgroundJs = `chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['apiOrigin'], (res) => {
    if (!res.apiOrigin) {
      chrome.storage.local.set({ apiOrigin: ${JSON.stringify(apiOrigin)} });
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'OPEN_SIDE_PANEL') {
    if (chrome.sidePanel && msg.windowId) {
      chrome.sidePanel.open({ windowId: msg.windowId }).then(() => {
        sendResponse({ ok: true });
      }).catch((err) => {
        sendResponse({ ok: false, error: err && err.message ? err.message : 'Unable to open side panel' });
      });
      return true;
    }
  }
});
`;
  const contentScriptSource = `function parseRgb(str) {
  const m = /rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)(?:[,/\\s]+([\\d.]+))?\\s*\\)/i.exec(str || '');
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] === undefined ? 1 : Number(m[4]),
  };
}

function rgbToHex(c) {
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return '#' + h(c.r) + h(c.g) + h(c.b);
}

function relLuminance(c) {
  const lin = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

function contrastRatio(c1, c2) {
  const l1 = relLuminance(c1);
  const l2 = relLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function getEffectiveBackground(el) {
  let node = el;
  while (node && node.nodeType === 1) {
    const bg = parseRgb(getComputedStyle(node).backgroundColor);
    if (bg && bg.a >= 0.85) return bg;
    node = node.parentElement;
  }
  return { r: 255, g: 255, b: 255, a: 1 };
}

function captureRedactedHtml() {
  const root = document.documentElement;
  const restored = [];
  root.querySelectorAll('input, textarea, select').forEach((field) => {
    const tag = field.tagName.toLowerCase();
    if (tag === 'input') {
      const type = (field.getAttribute('type') || 'text').toLowerCase();
      if (type === 'password' || field.value) {
        restored.push([field, field.getAttribute('value')]);
        field.setAttribute('value', '');
      }
    } else if (tag === 'textarea' && field.textContent) {
      restored.push([field, field.textContent, true]);
      field.textContent = '';
    }
  });

  // Serialize redacted HTML cleanly without silently chopping off <body> behind huge inline styles/scripts
  let html = root.outerHTML;
  // Extra defense: redact any serialized value="..." inside password inputs
  html = html.replace(/(<input[^>]*type=["']password["'][^>]*?value=["'])[^"']*(["'])/gi, '$1[REDACTED]$2');
  if (html.length > 260000) {
    html = html
      .replace(/<script(?![^>]*\bsrc=)[^>]*>[sS]{1500,}?</script>/gi, '<script>/* trimmed */</script>')
      .replace(/<style[^>]*>[sS]{12000,}?</style>/gi, '<style>/* trimmed */</style>');
  }
  html = html.slice(0, 360000);

  for (const entry of restored) {
    if (entry[2]) {
      entry[0].textContent = entry[1];
    } else if (entry[1] === null) {
      entry[0].removeAttribute('value');
    } else {
      entry[0].setAttribute('value', entry[1]);
    }
  }
  return html;
}

function collectRenderedMetrics() {
  const elements = Array.from(document.querySelectorAll('h1,h2,h3,p,a,button,li,span,div,label,section,main,header,footer')).slice(0, 260);
  const fontSet = new Set();
  const sizeSet = new Set();
  const paletteSet = new Set();
  const spacingValues = [];
  let lowContrastNodes = 0;
  let minContrastRatio = 21;

  for (const el of elements) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;

    const primaryFont = (style.fontFamily || '').split(',')[0].replace(/["']/g, '').trim();
    if (primaryFont) fontSet.add(primaryFont);

    const fontSize = Math.round(parseFloat(style.fontSize) || 0);
    if (fontSize >= 8 && fontSize <= 140) sizeSet.add(fontSize);

    const fg = parseRgb(style.color);
    const bg = parseRgb(style.backgroundColor);
    if (fg && fg.a > 0.2) paletteSet.add(rgbToHex(fg));
    if (bg && bg.a > 0.2) paletteSet.add(rgbToHex(bg));

    ['marginTop', 'marginBottom', 'paddingTop', 'paddingBottom'].forEach((prop) => {
      const px = Math.round(parseFloat(style[prop]) || 0);
      if (px > 0 && px <= 200 && spacingValues.length < 40) spacingValues.push(px);
    });

    const hasDirectText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 1);
    if (hasDirectText && fg && fg.a >= 0.5) {
      const effectiveBg = getEffectiveBackground(el);
      const ratio = contrastRatio(fg, effectiveBg);
      if (ratio < minContrastRatio) minContrastRatio = ratio;
      const isLarge = fontSize >= 24 || (fontSize >= 19 && Number(style.fontWeight) >= 700);
      if (ratio < (isLarge ? 3.0 : 4.5)) lowContrastNodes++;
    }
  }

  function isInlineInText(el) {
    if (el.tagName.toLowerCase() !== 'a') return false;
    const style = getComputedStyle(el);
    if (style.display !== 'inline' && !style.display.startsWith('inline')) return false;
    const parent = el.closest('p, li, td, th, dd, dt, blockquote, figcaption, article, main');
    if (!parent) return false;
    const tag = parent.tagName.toLowerCase();
    if (tag === 'nav' || el.closest('nav, header, footer, [role="navigation"], [role="menubar"], [role="toolbar"]')) {
      return false;
    }
    const parentText = (parent.innerText || parent.textContent || '').replace(/\\s+/g, ' ').trim();
    const linkText = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    return parentText.length > linkText.length + 12 && parentText.split(/\\s+/).length >= 5;
  }

  function evaluateTapTargets24(rawTargets) {
    const minSizePx = 24;
    const radius = minSizePx / 2;
    let smallTapTargets = 0;
    let exemptInlineTapTargets = 0;
    let exemptSpacingTapTargets = 0;

    function circleIntersectsRect(cx, cy, r, rect) {
      const closestX = Math.max(rect.left, Math.min(cx, rect.right));
      const closestY = Math.max(rect.top, Math.min(cy, rect.bottom));
      const dx = cx - closestX;
      const dy = cy - closestY;
      return dx * dx + dy * dy < r * r - 1e-6;
    }

    function circlesIntersect(ax, ay, bx, by, d) {
      const dx = ax - bx;
      const dy = ay - by;
      return dx * dx + dy * dy < d * d - 1e-6;
    }

    for (let i = 0; i < rawTargets.length; i++) {
      const cur = rawTargets[i];
      if (!cur.isUndersized) continue;
      if (cur.isInlineInText) {
        exemptInlineTapTargets++;
        continue;
      }
      let hasClearance = true;
      for (let j = 0; j < rawTargets.length; j++) {
        if (i === j) continue;
        const other = rawTargets[j];
        if (circleIntersectsRect(cur.cx, cur.cy, radius, other)) {
          hasClearance = false;
          break;
        }
        if (other.isUndersized && !other.isInlineInText && circlesIntersect(cur.cx, cur.cy, other.cx, other.cy, minSizePx)) {
          hasClearance = false;
          break;
        }
      }
      if (hasClearance) exemptSpacingTapTargets++;
      else smallTapTargets++;
    }
    return {
      totalTapTargets: rawTargets.length,
      smallTapTargets,
      exemptInlineTapTargets,
      exemptSpacingTapTargets,
      tapTargetThresholdPx: minSizePx,
    };
  }

  const interactive = Array.from(document.querySelectorAll('a, button, [role="button"], input:not([type="hidden"]), select, textarea')).slice(0, 120);
  const rawTapTargets = [];
  for (const el of interactive) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    rawTapTargets.push({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      cx: (rect.left + rect.right) / 2,
      cy: (rect.top + rect.bottom) / 2,
      isUndersized: rect.width < 24 || rect.height < 24,
      isInlineInText: isInlineInText(el),
    });
  }
  const tapEval = evaluateTapTargets24(rawTapTargets);

  const onGrid = spacingValues.filter((v) => v % 4 === 0).length;
  const bodySize = Math.round(parseFloat(getComputedStyle(document.body).fontSize) || 16);

  return {
    fontFamilies: Array.from(fontSet).slice(0, 12),
    fontSizesPx: Array.from(sizeSet).sort((a, b) => a - b).slice(0, 20),
    bodyFontSizePx: bodySize,
    paletteHexCount: paletteSet.size,
    paletteSample: Array.from(paletteSet).slice(0, 12),
    spacingValuesPx: spacingValues.slice(0, 32),
    spacingOnGridRatio: spacingValues.length ? Number((onGrid / spacingValues.length).toFixed(2)) : 1,
    smallTapTargets: tapEval.smallTapTargets,
    totalTapTargets: tapEval.totalTapTargets,
    exemptInlineTapTargets: tapEval.exemptInlineTapTargets,
    exemptSpacingTapTargets: tapEval.exemptSpacingTapTargets,
    tapTargetThresholdPx: tapEval.tapTargetThresholdPx,
    lowContrastNodes,
    minContrastRatio: minContrastRatio === 21 ? undefined : minContrastRatio,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  };
}

function collectMemoryTelemetry() {
  let styleRuleCount = 0;
  try {
    for (const sheet of Array.from(document.styleSheets || [])) {
      try {
        if (sheet.cssRules) styleRuleCount += sheet.cssRules.length;
      } catch {
        // Cross-origin stylesheet cannot be inspected
      }
    }
  } catch {
    // Ignore stylesheet inspection errors
  }

  const base = {
    styleRuleCount,
    decodedImageCount: document.querySelectorAll('img').length,
    canvasCount: document.querySelectorAll('canvas').length,
    iframeCount: document.querySelectorAll('iframe').length,
    svgCount: document.querySelectorAll('svg').length,
    source: 'dom-only',
  };

  if (performance && performance.memory && typeof performance.memory.usedJSHeapSize === 'number') {
    const toMb = (b) => Number((b / (1024 * 1024)).toFixed(2));
    return Object.assign({}, base, {
      usedJsHeapMb: toMb(performance.memory.usedJSHeapSize),
      totalJsHeapMb: toMb(performance.memory.totalJSHeapSize || 0),
      jsHeapLimitMb: toMb(performance.memory.jsHeapSizeLimit || 0),
      source: 'chromium-performance-memory',
    });
  }
  return base;
}

function collectRuntimeTiming() {
  return new Promise((resolve) => {
    const nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    const paints = performance.getEntriesByType ? performance.getEntriesByType('paint') : [];
    const fp = paints.find((p) => p.name === 'first-paint');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint');

    let lcpMs;
    try {
      const lcps = performance.getEntriesByType('largest-contentful-paint');
      if (lcps && lcps.length) lcpMs = Math.round(lcps[lcps.length - 1].startTime);
    } catch {
      // Optional API
    }

    let cls;
    try {
      const shifts = performance.getEntriesByType('layout-shift');
      if (shifts && shifts.length) {
        cls = Number(shifts.filter((e) => !e.hadRecentInput).reduce((sum, e) => sum + (e.value || 0), 0).toFixed(3));
      }
    } catch {
      // Optional API
    }

    let longTaskCount = 0;
    let longTaskTotalMs = 0;
    try {
      const tasks = performance.getEntriesByType('longtask');
      if (tasks && tasks.length) {
        longTaskCount = tasks.length;
        longTaskTotalMs = Math.round(tasks.reduce((sum, t) => sum + (t.duration || 0), 0));
      }
    } catch {
      // Optional API
    }

    const deltas = [];
    let last = performance.now();
    const start = last;

    function tick(now) {
      const d = now - last;
      if (d > 0 && d < 500) deltas.push(Number(d.toFixed(1)));
      last = now;
      if (now - start < 320 && deltas.length < 24) {
        requestAnimationFrame(tick);
        return;
      }
      const avgFrameMs = deltas.length
        ? Number((deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(1))
        : undefined;
      const sorted = deltas.slice().sort((a, b) => a - b);
      const p95FrameMs = sorted.length
        ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
        : undefined;
      const fpsEstimate = avgFrameMs ? Math.min(144, Math.round(1000 / avgFrameMs)) : undefined;
      const droppedFrames = deltas.filter((ms) => ms > 24).length;

      resolve({
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : undefined,
        domInteractiveMs: nav ? Math.round(nav.domInteractive) : undefined,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : undefined,
        loadEventMs: nav && nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : undefined,
        firstPaintMs: fp ? Math.round(fp.startTime) : undefined,
        fcpMs: fcp ? Math.round(fcp.startTime) : undefined,
        lcpMs,
        cls,
        fpsEstimate,
        avgFrameMs,
        p95FrameMs,
        droppedFrames,
        longTaskCount,
        longTaskTotalMs,
        transferSizeKb: nav && nav.transferSize ? Math.round(nav.transferSize / 1024) : undefined,
        frameSamplesMs: deltas,
      });
    }

    requestAnimationFrame(tick);
  });
}

(async () => {
  const html = captureRedactedHtml();
  const text = (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 12000);
  const renderedMetrics = collectRenderedMetrics();
  renderedMetrics.memoryTelemetry = collectMemoryTelemetry();
  renderedMetrics.runtimeTiming = await collectRuntimeTiming();
  return {
    url: location.href,
    title: document.title || location.hostname,
    html,
    text,
    renderedMetrics,
  };
})();`;
  const panelCss = `:root {
  color-scheme: light;
  --bg: #FBF7F2;
  --surface: #FFFFFF;
  --soft: #F3ECE2;
  --border: #E5D8CE;
  --ink: #241016;
  --muted: #7A6369;
  --accent: #5C1025;
  --accent-deep: #3B0A16;
  --emerald: #059669;
  --amber: #D97706;
  --crimson: #DC2626;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  line-height: 1.45;
}
body.popup {
  width: 410px;
  min-height: 540px;
  max-height: 620px;
  overflow-y: auto;
}
body.sidepanel {
  min-height: 100vh;
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  background: var(--accent-deep);
  color: #FBF7F2;
  position: sticky;
  top: 0;
  z-index: 10;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 15px;
  letter-spacing: -0.01em;
}
.brand img { width: 22px; height: 22px; border-radius: 6px; }
.header-actions { display: flex; gap: 6px; }
.ghost-btn {
  background: rgba(248, 247, 244, 0.1);
  border: 1px solid rgba(248, 247, 244, 0.25);
  color: #F8F7F4;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 11px;
  cursor: pointer;
}
.ghost-btn:hover { background: rgba(248, 247, 244, 0.2); }
.card .ghost-btn {
  background: var(--soft);
  border-color: var(--border);
  color: var(--ink);
}
.wrap { padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.tab-bar {
  display: flex;
  gap: 4px;
  padding: 3px;
  background: var(--soft);
  border: 1px solid var(--border);
  border-radius: 8px;
}
.tab-btn {
  flex: 1;
  background: transparent;
  border: 0;
  color: var(--muted);
  padding: 6px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.tab-btn.active { background: var(--accent-deep); color: #FBF7F2; }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
}
.consent-box {
  background: #FBF2F4;
  border: 1px solid #E5C2CB;
  border-radius: 8px;
  padding: 10px;
  font-size: 12px;
  color: #3F2930;
  margin-bottom: 10px;
}
.consent-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 8px;
  font-size: 12px;
}
.primary-btn {
  width: 100%;
  background: var(--accent);
  color: #FFFFFF;
  border: 0;
  border-radius: 8px;
  padding: 9px 14px;
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
}
.primary-btn:hover { background: var(--accent-deep); }
.primary-btn:disabled { opacity: 0.55; cursor: wait; }
.input, textarea {
  width: 100%;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 7px;
  color: var(--ink);
  padding: 8px 10px;
  font-size: 12px;
  font-family: inherit;
}
textarea { min-height: 92px; resize: vertical; }
.dials { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.dial {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 4px;
  text-align: center;
}
.dial-val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 15px; font-weight: 700; }
.dial-label { font-size: 10px; color: var(--muted); margin-top: 2px; }
.emerald { color: var(--emerald); }
.amber { color: var(--amber); }
.crimson { color: var(--crimson); }
.muted { color: var(--muted); font-size: 12px; }
.error {
  color: #7D1B14;
  background: rgba(180, 35, 24, 0.08);
  border: 1px solid rgba(180, 35, 24, 0.25);
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
}
.finding { border-top: 1px solid var(--border); padding-top: 8px; margin-top: 8px; }
.finding:first-child { border-top: 0; padding-top: 0; margin-top: 0; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.hidden { display: none; }
.overall-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.grade-big { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; }
.sentence { border-top: 1px solid var(--border); padding-top: 8px; margin-top: 8px; }
.sentence:first-child { border-top: 0; padding-top: 0; margin-top: 0; }
`;
  const panelMarkup = (mode) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>PageLens</title>
  <link rel="stylesheet" href="panel.css" />
</head>
<body class="${mode}">
  <header class="header">
    <div class="brand">
      <img src="icons/icon48.png" alt="PageLens" />
      <div style="line-height:1.15;">
        <div>PageLens</div>
        <div style="font-size:10px;font-weight:500;color:#EBD8DD;">Page Insights &middot; Website Analytics</div>
      </div>
    </div>
    <div class="header-actions">
      ${mode === "popup" ? '<button id="dock-btn" class="ghost-btn" type="button">Side Panel</button>' : ""}
      <button id="settings-btn" class="ghost-btn" type="button">Server</button>
    </div>
  </header>
  <main class="wrap">
    <section id="settings-box" class="card hidden">
      <label class="muted" for="api-origin">Allowed PageLens API Server URL</label>
      <div style="display:flex;gap:6px;margin-top:6px;">
        <input id="api-origin" class="input" type="url" placeholder="${apiOrigin}" />
        <button id="save-origin-btn" class="ghost-btn" type="button">Save</button>
      </div>
      <div class="muted" style="margin-top:6px;font-size:11px;">Allow-listed origins: ${allowedOrigins.join(", ")}</div>
      <div style="border-top:1px solid var(--border);margin-top:10px;padding-top:10px;">
        <label class="muted" for="auth-email">Organization Sign-In (optional, stored in memory session only)</label>
        <input id="auth-email" class="input" type="email" placeholder="you@company.com" style="margin-top:6px;" />
        <input id="auth-password" class="input" type="password" placeholder="Password" style="margin-top:6px;" />
        <div style="display:flex;gap:6px;margin-top:6px;">
          <button id="sign-in-btn" class="ghost-btn" type="button" style="flex:1;">Sign In</button>
          <button id="sign-out-btn" class="ghost-btn hidden" type="button" style="flex:1;">Sign Out</button>
        </div>
        <div id="auth-status" class="muted" style="margin-top:6px;font-size:11px;">Not signed in (local history only).</div>
      </div>
    </section>

    <div class="tab-bar">
      <button class="tab-btn active" data-tab="grade" type="button">Grade Tab</button>
      <button class="tab-btn" data-tab="originality" type="button">Writing Style</button>
      <button class="tab-btn" data-tab="history" type="button">History</button>
    </div>

    <div id="error-box" class="error hidden"></div>

    <section id="tab-grade">
      <div class="card">
        <div id="active-tab-meta" class="muted" style="margin-bottom:10px;">Ready to inspect the active tab.</div>
        <div class="consent-box">
          <strong>Privacy consent before upload:</strong> PageLens sends a redacted snapshot of this page's HTML, computed CSS metrics, and an optional viewport screenshot to <span id="consent-origin" class="mono">${apiOrigin}</span>. Input field values, tokens, and password fields are automatically stripped before sending.
          <label class="consent-row">
            <input id="consent-checkbox" type="checkbox" />
            <span>I consent to sending this redacted page snapshot for grading.</span>
          </label>
          <label class="consent-row">
            <input id="screenshot-checkbox" type="checkbox" checked />
            <span>Include viewport screenshot for visual context.</span>
          </label>
        </div>
        <button id="scan-tab-btn" class="primary-btn" type="button">Grade Current Tab</button>
      </div>
      <div id="grade-results" style="margin-top:12px;display:flex;flex-direction:column;gap:10px;"></div>
    </section>

    <section id="tab-originality" class="hidden">
      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <textarea id="copy-input" placeholder="Paste text to inspect writing style signals (sentence variety, vocabulary variety, stock phrases, repeated phrases, and web overlap)."></textarea>
        <button id="scan-copy-btn" class="primary-btn" type="button">Inspect Writing Style</button>
      </div>
      <div id="orig-results" style="margin-top:12px;display:flex;flex-direction:column;gap:10px;"></div>
    </section>

    <section id="tab-history" class="hidden">
      <div id="history-list" style="display:flex;flex-direction:column;gap:8px;"></div>
    </section>
  </main>
  <script src="panel.js"></script>
</body>
</html>`;
  const panelJs = `const DEFAULT_ORIGIN = ${JSON.stringify(apiOrigin)};
const ALLOWED_API_ORIGINS = new Set(${JSON.stringify(allowedOrigins)});

function toneClass(score) {
  if (typeof score !== 'number') return 'muted';
  if (score >= 78) return 'emerald';
  if (score >= 58) return 'amber';
  return 'crimson';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showError(msg) {
  const box = document.getElementById('error-box');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function isAllowedApiOrigin(candidate) {
  try {
    const parsed = new URL(candidate);
    return ALLOWED_API_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

function getOrigin() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['apiOrigin'], (res) => {
      const candidate = (res.apiOrigin || DEFAULT_ORIGIN).replace(/\\/+$/, '');
      resolve(isAllowedApiOrigin(candidate) ? candidate : DEFAULT_ORIGIN);
    });
  });
}

function getSessionToken() {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.session) {
      resolve(null);
      return;
    }
    chrome.storage.session.get(['authToken'], (res) => {
      resolve(typeof res.authToken === 'string' && res.authToken ? res.authToken : null);
    });
  });
}

function setSessionAuth(token, email, orgId) {
  return new Promise((resolve) => {
    if (!chrome.storage || !chrome.storage.session) {
      resolve();
      return;
    }
    if (!token) {
      chrome.storage.session.remove(['authToken', 'authEmail', 'authOrgId'], () => resolve());
      return;
    }
    chrome.storage.session.set({ authToken: token, authEmail: email || '', authOrgId: orgId || '' }, () => resolve());
  });
}

async function buildAuthHeaders(includeJson) {
  const headers = includeJson ? { 'Content-Type': 'application/json' } : {};
  const token = await getSessionToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  return headers;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs || 28000) : null;
  try {
    return await fetch(url, controller ? Object.assign({}, options, { signal: controller.signal }) : options);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('The PageLens server timed out before finishing. Try again in a moment.');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function safeReadJson(res) {
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (data && typeof data.error === 'string' && data.error) {
      throw new Error(data.error);
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error('The PageLens server timed out while inspecting this page (HTTP ' + res.status + '). Try again.');
    }
    throw new Error('Request failed (HTTP ' + res.status + ').');
  }
  if (!data) {
    throw new Error('Server returned an unexpected empty response (HTTP ' + res.status + ').');
  }
  return data;
}

async function refreshAuthStatus() {
  const statusEl = document.getElementById('auth-status');
  const signOutBtn = document.getElementById('sign-out-btn');
  const signInBtn = document.getElementById('sign-in-btn');
  if (!chrome.storage || !chrome.storage.session) return;
  chrome.storage.session.get(['authToken', 'authEmail', 'authOrgId'], (res) => {
    if (res && res.authToken) {
      statusEl.textContent = 'Signed in as ' + (res.authEmail || 'member') + ' (' + (res.authOrgId || 'org') + ').';
      signOutBtn.classList.remove('hidden');
      signInBtn.classList.add('hidden');
    } else {
      statusEl.textContent = 'Not signed in (local history only).';
      signOutBtn.classList.add('hidden');
      signInBtn.classList.remove('hidden');
    }
  });
}

function saveToHistory(entry) {
  chrome.storage.local.get(['history'], (res) => {
    const list = Array.isArray(res.history) ? res.history : [];
    const next = [entry, ...list.filter((i) => i.id !== entry.id)].slice(0, 30);
    chrome.storage.local.set({ history: next });
  });
}

function renderAudit(data) {
  const root = document.getElementById('grade-results');
  root.textContent = '';

  if (data.commentarySource === 'fallback') {
    const notice = el('div', 'card');
    notice.style.borderColor = '#D97706';
    notice.style.background = '#FFFBEB';
    notice.style.color = '#78350F';
    notice.textContent = 'AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.';
    root.appendChild(notice);
  }

  const hero = el('div', 'card');
  const row = el('div', 'overall-row');
  row.appendChild(el('span', 'grade-big ' + toneClass(data.overallScore), data.overallGrade || 'N/A'));
  const scoreLabel = typeof data.overallScore === 'number' ? data.overallScore + ' / 100' : 'N/A';
  row.appendChild(el('span', 'mono ' + toneClass(data.overallScore), scoreLabel + ' \xB7 v' + (data.scoringVersion || '2.1.0')));
  hero.appendChild(row);
  hero.appendChild(el('div', '', data.verdictTitle));
  hero.appendChild(el('div', 'muted', data.executiveSummary));
  root.appendChild(hero);

  const dials = el('div', 'dials');
  ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'].forEach((id) => {
    const p = data.pillars[id];
    const d = el('div', 'dial');
    d.appendChild(el('div', 'dial-val ' + toneClass(p.score), typeof p.score === 'number' ? String(p.score) : 'N/A'));
    d.appendChild(el('div', 'dial-label', p.shortName));
    dials.appendChild(d);
  });
  root.appendChild(dials);

  if (data.renderedMetrics) {
    const rm = data.renderedMetrics;
    const tapThreshold = rm.tapTargetThresholdPx || 24;
    const styleCard = el('div', 'card');
    styleCard.appendChild(el('strong', '', 'Measured Styles'));
    styleCard.appendChild(el('div', 'muted',
      rm.fontFamilies.length + ' font(s) \xB7 ' +
      rm.paletteHexCount + ' palette tones \xB7 ' +
      rm.lowContrastNodes + ' low-contrast node(s) \xB7 ' +
      rm.smallTapTargets + '/' + rm.totalTapTargets + ' tap targets under ' + tapThreshold + 'px (WCAG 2.2 AA 2.5.8 automated approximation, not a full compliance result)'));
    root.appendChild(styleCard);
  }

  if (data.diagnostics) {
    const diag = data.diagnostics;
    const diagCard = el('div', 'card');
    diagCard.appendChild(el('strong', '', 'System & Security Diagnostics'));
    diagCard.appendChild(el('div', 'muted mono',
      'Speed ' + diag.renderingSpeed.score + '/100 \xB7 Quality ' + diag.renderingQuality.score + '/100'));
    diagCard.appendChild(el('div', 'muted mono',
      'RAM ' + (diag.memory.usedJsHeapMb ? diag.memory.usedJsHeapMb.toFixed(1) + ' MB heap' : '~' + diag.memory.estimatedTotalMb.toFixed(1) + ' MB est.') +
      ' \xB7 Security ' + diag.security.score + '/100 (' + diag.security.riskLevel + ' risk)'));
    root.appendChild(diagCard);
  }

  if (data.originality) {
    const origCard = el('div', 'card');
    const origScoreLabel = typeof data.originality.originalityScore === 'number' ? data.originality.originalityScore + '/100' : 'N/A';
    origCard.appendChild(el('div', 'mono ' + toneClass(data.originality.originalityScore),
      'Writing style ' + origScoreLabel + ' \xB7 ' + data.originality.verdict));
    origCard.appendChild(el('div', 'muted', data.originality.summary));
    origCard.appendChild(el('div', 'finding muted', 'These describe writing style. They cannot tell who or what wrote the text.'));
    root.appendChild(origCard);
  }

  const winsCard = el('div', 'card');
  winsCard.appendChild(el('strong', '', 'Top Fixes'));
  const winsList = Array.isArray(data.quickWins) ? data.quickWins.slice(0, 4) : [];
  if (winsList.length === 0) {
    winsCard.appendChild(el('div', 'finding muted', 'All applicable checks passed \u2014 keep monitoring performance and accessibility budgets.'));
  } else {
    winsList.forEach((win) => {
      winsCard.appendChild(el('div', 'finding muted', '\u2022 ' + win));
    });
  }
  root.appendChild(winsCard);
}

function renderOriginality(report) {
  const root = document.getElementById('orig-results');
  root.textContent = '';

  if (report.commentarySource === 'fallback') {
    const notice = el('div', 'card');
    notice.style.borderColor = '#D97706';
    notice.style.background = '#FFFBEB';
    notice.style.color = '#78350F';
    notice.textContent = 'AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.';
    root.appendChild(notice);
  }

  const summary = el('div', 'card');
  const head = el('div', 'overall-row');
  head.appendChild(el('span', 'grade-big ' + toneClass(report.originalityScore), typeof report.originalityScore === 'number' ? report.originalityScore + '/100' : 'N/A'));
  head.appendChild(el('span', 'mono ' + toneClass(report.originalityScore), report.verdict));
  summary.appendChild(head);
  summary.appendChild(el('div', 'muted', report.summary));
  summary.appendChild(el('div', 'finding muted', 'These describe writing style. They cannot tell who or what wrote the text.'));
  if (Array.isArray(report.signals) && report.signals.length > 0) {
    report.signals.slice(0, 5).forEach((sig) => {
      summary.appendChild(el('div', 'finding muted', sig.label + ': ' + sig.value + ' \u2014 ' + sig.interpretation));
    });
  }
  root.appendChild(summary);

  const sCard = el('div', 'card');
  const sentenceList = Array.isArray(report.sentences) ? report.sentences.slice(0, 8) : [];
  if (sentenceList.length === 0) {
    sCard.appendChild(el('div', 'muted', 'No individual sentences crossed the minimum length threshold for highlighting.'));
  } else {
    sentenceList.forEach((s) => {
      const item = el('div', 'sentence');
      const flagCls = s.flag === 'original' ? 'emerald' : (s.flag === 'ai-pattern' ? 'crimson' : 'amber');
      const flagLabel = s.flag === 'ai-pattern' ? 'STOCK PHRASE' : s.flag.toUpperCase();
      item.appendChild(el('div', 'mono ' + flagCls, flagLabel + ' \xB7 ' + s.confidence + '%'));
      item.appendChild(el('div', '', s.text));
      item.appendChild(el('div', 'muted', s.reason));
      if (s.rewrite && s.flag !== 'original') {
        item.appendChild(el('div', 'muted', 'Rewrite: ' + s.rewrite));
      }
      sCard.appendChild(item);
    });
  }
  root.appendChild(sCard);
}

async function renderHistory() {
  const root = document.getElementById('history-list');
  root.textContent = '';

  let merged = [];
  const localRes = await new Promise((resolve) => chrome.storage.local.get(['history'], resolve));
  const localList = Array.isArray(localRes.history) ? localRes.history : [];

  try {
    const token = await getSessionToken();
    if (!token) throw new Error('local-only');
    const origin = await getOrigin();
    const res = await fetch(origin + '/api/history?limit=25', {
      headers: await buildAuthHeaders(false),
    });
    if (res.ok) {
      const payload = await res.json();
      const serverItems = Array.isArray(payload.items) ? payload.items : [];
      const seen = new Set();
      serverItems.forEach((item) => {
        seen.add(item.id);
        merged.push({
          id: item.id,
          type: item.type === 'full' ? 'Full Audit' : 'Style Signals',
          title: item.title,
          score: item.type === 'full' ? item.overallScore : item.originality.originalityScore,
          createdAt: item.createdAt,
        });
      });
      localList.forEach((item) => {
        if (!seen.has(item.id)) merged.push(item);
      });
    } else {
      merged = localList;
    }
  } catch {
    merged = localList;
  }

  if (!merged.length) {
    root.appendChild(el('div', 'card muted', 'No saved scans yet. Grade a tab to populate history.'));
    return;
  }
  merged.slice(0, 25).forEach((item) => {
    const card = el('div', 'card');
    const row = el('div', 'overall-row');
    row.appendChild(el('strong', '', item.title));
    const displayType = item.type === 'AI Check' ? 'Style Signals' : item.type;
    const scoreTxt = typeof item.score === 'number' ? item.score + '/100' : 'N/A';
    row.appendChild(el('span', 'mono ' + toneClass(item.score), scoreTxt));
    card.appendChild(row);
    card.appendChild(el('div', 'muted', displayType + ' \xB7 ' + new Date(item.createdAt).toLocaleString()));
    root.appendChild(card);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab');
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    document.getElementById('tab-grade').classList.toggle('hidden', target !== 'grade');
    document.getElementById('tab-originality').classList.toggle('hidden', target !== 'originality');
    document.getElementById('tab-history').classList.toggle('hidden', target !== 'history');
    if (target === 'history') renderHistory();
  });
});

document.getElementById('settings-btn').addEventListener('click', async () => {
  const box = document.getElementById('settings-box');
  box.classList.toggle('hidden');
  const origin = await getOrigin();
  document.getElementById('api-origin').value = origin;
  document.getElementById('consent-origin').textContent = origin;
  refreshAuthStatus();
});

document.getElementById('save-origin-btn').addEventListener('click', () => {
  const raw = document.getElementById('api-origin').value.trim().replace(/\\/+$/, '');
  let parsedOrigin = '';
  try {
    parsedOrigin = new URL(raw).origin;
  } catch {
    showError('Enter a valid URL starting with https:// (or localhost for development).');
    return;
  }
  if (!ALLOWED_API_ORIGINS.has(parsedOrigin)) {
    showError('That server address is not on this extension build\\'s allow-list.');
    return;
  }
  chrome.storage.local.set({ apiOrigin: parsedOrigin }, () => {
    showError('');
    document.getElementById('consent-origin').textContent = parsedOrigin;
    document.getElementById('settings-box').classList.add('hidden');
  });
});

document.getElementById('sign-in-btn').addEventListener('click', async () => {
  showError('');
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  if (!email || !password) {
    showError('Enter your email and password to sign in.');
    return;
  }
  try {
    const origin = await getOrigin();
    const granted = await ensureHostPermission(origin);
    if (!granted) throw new Error('Permission to contact the allow-listed server was declined.');
    const res = await fetchWithTimeout(origin + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }, 15000);
    const data = await safeReadJson(res);
    await setSessionAuth(data.token, data.session && data.session.email, data.session && data.session.orgId);
    document.getElementById('auth-password').value = '';
    refreshAuthStatus();
  } catch (err) {
    showError(err && err.message ? err.message : 'Sign-in failed.');
  }
});

document.getElementById('sign-out-btn').addEventListener('click', async () => {
  try {
    const origin = await getOrigin();
    const token = await getSessionToken();
    if (token) {
      await fetch(origin + '/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
      }).catch(() => {});
    }
  } finally {
    await setSessionAuth(null);
    refreshAuthStatus();
  }
});

const dockBtn = document.getElementById('dock-btn');
if (dockBtn) {
  dockBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.windowId) {
      chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL', windowId: tab.windowId });
    }
  });
}

let currentTabUrl = '';

function refreshActiveTabMeta(clearOnChange) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (tab && tab.url) {
      if (clearOnChange && currentTabUrl && currentTabUrl !== tab.url) {
        showError('');
        const gradeRoot = document.getElementById('grade-results');
        if (gradeRoot) gradeRoot.textContent = '';
      }
      currentTabUrl = tab.url;
      document.getElementById('active-tab-meta').textContent = (tab.title || tab.url) + ' \u2014 ' + tab.url;
    }
  });
}

refreshActiveTabMeta(false);

if (chrome.tabs && chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener(() => {
    refreshActiveTabMeta(true);
  });
}

if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (tab && tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
      refreshActiveTabMeta(Boolean(changeInfo.url));
    }
  });
}

chrome.storage.local.get(['uploadConsent'], (res) => {
  if (res.uploadConsent === true) {
    document.getElementById('consent-checkbox').checked = true;
  }
});

document.getElementById('consent-checkbox').addEventListener('change', (e) => {
  chrome.storage.local.set({ uploadConsent: Boolean(e.target.checked) });
});

async function ensureHostPermission(origin) {
  try {
    const pattern = origin.replace(/\\/+$/, '') + '/*';
    const has = await chrome.permissions.contains({ origins: [pattern] });
    if (has) return true;
    return await chrome.permissions.request({ origins: [pattern] });
  } catch {
    return true;
  }
}

document.getElementById('scan-tab-btn').addEventListener('click', async () => {
  const btn = document.getElementById('scan-tab-btn');
  const gradeRoot = document.getElementById('grade-results');
  if (gradeRoot) gradeRoot.textContent = '';
  showError('');

  if (!document.getElementById('consent-checkbox').checked) {
    showError('Please confirm consent before sending a redacted snapshot of this page to your PageLens server.');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Measuring styles...';

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) throw new Error('No active browser tab found.');
    if (!tab.url || !/^https?:\\/\\//i.test(tab.url)) {
      throw new Error('Open a standard http:// or https:// web page to grade it.');
    }
    currentTabUrl = tab.url;
    document.getElementById('active-tab-meta').textContent = (tab.title || tab.url) + ' \u2014 ' + tab.url;

    const origin = await getOrigin();
    const granted = await ensureHostPermission(origin);
    if (!granted) {
      throw new Error('Permission to contact the PageLens server was declined.');
    }

    const injected = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
    const snapshot = injected && injected[0] && injected[0].result;
    if (!snapshot || !snapshot.html) {
      throw new Error('Could not collect DOM snapshot from the active tab.');
    }

    if (document.getElementById('screenshot-checkbox').checked && chrome.tabs.captureVisibleTab) {
      try {
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
          format: 'jpeg',
          quality: 65,
        });
        if (dataUrl && dataUrl.length <= 1_300_000) {
          snapshot.renderedMetrics.screenshotDataUrl = dataUrl;
        }
      } catch {
        // Screenshot capture is optional; continue with style metrics
      }
    }

    btn.textContent = 'Grading page...';
    const res = await fetchWithTimeout(origin + '/api/grade', {
      method: 'POST',
      headers: await buildAuthHeaders(true),
      body: JSON.stringify({
        mode: 'html',
        source: 'extension',
        url: snapshot.url,
        title: snapshot.title,
        html: snapshot.html,
        renderedMetrics: snapshot.renderedMetrics,
      }),
    }, 29000);
    const data = await safeReadJson(res);

    renderAudit(data);
    saveToHistory({
      id: data.id,
      type: 'Full Audit',
      title: data.title,
      score: data.overallScore,
      createdAt: data.createdAt,
    });
  } catch (err) {
    showError(err && err.message ? err.message : 'Scan failed.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Grade Current Tab';
  }
});

document.getElementById('scan-copy-btn').addEventListener('click', async () => {
  const btn = document.getElementById('scan-copy-btn');
  const origRoot = document.getElementById('orig-results');
  if (origRoot) origRoot.textContent = '';
  const text = document.getElementById('copy-input').value.trim();
  showError('');
  if (text.length < 40) {
    showError('Paste at least 40 characters of copy to inspect writing style signals.');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Analyzing copy...';
  try {
    const origin = await getOrigin();
    await ensureHostPermission(origin);
    const res = await fetchWithTimeout(origin + '/api/plagiarism', {
      method: 'POST',
      headers: await buildAuthHeaders(true),
      body: JSON.stringify({
        text,
        source: 'extension',
        sourceLabel: 'Chrome Extension Snippet',
      }),
    }, 28000);
    const data = await safeReadJson(res);
    renderOriginality(data);
    saveToHistory({
      id: data.id,
      type: 'Style Signals',
      title: 'Writing Style Signals',
      score: data.originalityScore,
      createdAt: data.createdAt,
    });
  } catch (err) {
    showError(err && err.message ? err.message : 'Writing style check failed.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Inspect Writing Style';
  }
});
`;
  const readme = `# PageLens: Website Speed, SEO & Writing Style Checker v2.2.0 (Manifest V3)

PageLens is a simple page insights and website analytics tool. Open any website, click the PageLens icon, and see in plain English how fast it loads, how much memory it uses, whether Google can list it, and what to fix first. No sign-in. No jargon.

## Install in Chrome (3 Steps)

1. Unzip this folder somewhere permanent on your computer.
2. Open \`chrome://extensions\` in Google Chrome and toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select this unzipped folder.

## Privacy & Permissions

- Uses \`activeTab\` and \`optional_host_permissions\` instead of broad \`<all_urls>\`.
- Shows an explicit consent checkbox before uploading any page snapshot.
- Redacts \`<input>\` and \`<textarea>\` values (including password fields) before upload.
- No ads. No selling data. No account. No remote code.

## API Server Allow-List

This extension build only sends data to these allow-listed server origins:
${allowedOrigins.map((o) => `- \`${o}\``).join("\n")}

Optional organization sign-in stores the bearer token strictly in \`chrome.storage.session\` (cleared automatically when the browser closes).

Made by Atif Ubed.
`;
  const storeListing = `# PageLens: Chrome Web Store listing (copy and paste)

How to use: open the Chrome Web Store Developer Dashboard, then for each field below, copy the text inside the box and paste it.

---

## STEP 1. Upload the extension
Upload: \`PageLens-2.2.0.zip\` (or \`pagelens-webstore.zip\`)

---

## STEP 2. Store listing tab

### Name (53 of 75 letters)
\`\`\`
PageLens: Website Speed, SEO & Writing Style Checker
\`\`\`

### Summary (128 of 132 letters)
\`\`\`
Page Insights & Website Analytics: speed, SEO, Google listing, accessibility, safety and writing style signals. Easy English.
\`\`\`

### Description
\`\`\`
PageLens is a simple page insights and website analytics tool. Open any website, click the PageLens icon, and see in plain English how fast it loads, how much memory it uses, whether Google can list it, and what to fix first. No sign-in. No jargon.

WHAT YOU CAN DO

QUICK CHECK (runs in your own Chrome, nothing is sent anywhere)
- Load time: main content, first paint, page jumps, frozen time
- Memory (RAM) used by the page and total page size
- Google listing check: robots.txt, sitemap, noindex, canonical link
- SEO basics: title, description, headings, share preview, structured data
- Accessibility check for things like missing image text and low contrast
- Safety check: HTTPS and security headers
- Image check: heavy, oversized or missing-text images
- Outside scripts (trackers and ads) that slow the page
- Phone check: viewport, 24px tap target approx., and side-scroll
- Reading level of your text
- Broken link check
- "Fix these first" list, ranked by what helps most
- Compare with your last check of the same page

GOOGLE TEST
- Real Google Lighthouse scores (the same engine as PageSpeed Insights) for phone or computer
- Speed, Accessibility, Best Practice and SEO scores
- Real-user data from Google when it is available
- Simple "Google says: fix these first" tips

SIMILAR SITES
- Find other websites like the page you are on, then take a quick look at each one

RIVALS
- Find websites that compete for the same topic
- Compare up to 4 rivals with your page: speed, size, SEO and more
- Plain-English notes on what to fix first

PAGE REVIEW and WRITING STYLE SIGNALS
- Grade the page content and inspect writing style signals and web overlap

DOWNLOAD REPORT
- One full report as a PDF or a web page, to share with your team or client

HISTORY
- Your last 60 results stay on your computer, so you can see if things got better.

PRIVACY
- Quick Check runs inside your browser. Nothing leaves your computer.
- Google Test sends only the page address to Google (through the PageLens server).
- Similar Sites and Rivals send only the page address, title and short description to find matches. Rival pages are read by the server, not by you.
- Page Review and Writing Style inspection send content only when you press their button.
- No ads. No selling data. No account.

Works on any public website. Google Test, Similar Sites and Rivals need a public address (not localhost).

Made by Atif Ubed.
\`\`\`

### Category
Developer Tools

### Language
English

### Pictures to upload
| Field | File |
|---|---|
| Store icon (128x128) | 01-Icons/store-icon-128x128.png |
| Screenshots (1280x800), in this order | 02-Screenshots/screenshot-1 to screenshot-5 |
| Small promo tile (440x280) | 03-Promo-Tiles/promo-small-440x280.png |
| Marquee promo tile (1400x560) | 03-Promo-Tiles/marquee-1400x560.png |

---

## STEP 3. Privacy tab

### Single purpose
Check the page the user is viewing and report its speed, indexing, SEO, accessibility, safety and quality results.

### activeTab and scripting
Run the measurements and tests inside the current tab, only when the user presses a button.

### storage
Keep the last 60 results and the last report on the user's computer.

### sidePanel
Show PageLens next to the page. The toolbar icon opens the side panel.

### Host permission: pagelens-api.vercel.app
Send the page address to the PageLens server for the Google speed test, Similar Sites and Rivals.

### Host permission: www.googleapis.com
Ask Google PageSpeed Insights directly for the speed test if the PageLens server is slow or down.

### Host permission: pagelens-sigma.vercel.app
Used for Page Review and Writing Style inspection, only when the user presses their button.

### Optional host permissions (http and https)
Asked for only when needed, so Chrome can read the page the user is checking. Not requested at install.

### Remote code
No, I am not using remote code. axe-core 4.14.1 (MPL-2.0, Deque Systems) is bundled inside the package.

### Data use
- Website content: Yes
- Web history (address of the checked page): Yes
- Everything else: No
- All 3 Limited Use promises: Yes

### Privacy policy URL
PageLens checks the page you choose. Quick Check runs in your browser and sends nothing. Google Test sends the page address to Google. Similar Sites and Rivals send the page address, title and short description to find matching sites, and the server reads rival pages. Page Review and Writing Style inspection send page content or text only when you press their button. Your last 60 results are saved on your computer only. We do not sell data, show ads or ask you to sign in.
`;
  zip.file("manifest.json", JSON.stringify(manifest, null, 2));
  zip.file("background.js", backgroundJs);
  zip.file("content.js", contentScriptSource);
  zip.file("panel.css", panelCss);
  zip.file("popup.html", panelMarkup("popup"));
  zip.file("panel.html", panelMarkup("sidepanel"));
  zip.file("panel.js", panelJs);
  if (!storeOnly) {
    zip.file("README.md", readme);
    zip.file("STORE_LISTING.md", storeListing);
  }
  zip.file("icons/icon16.png", generatePageLensIconPng(16));
  zip.file("icons/icon48.png", generatePageLensIconPng(48));
  zip.file("icons/icon128.png", generatePageLensIconPng(128));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// server/competitors.ts
import { GoogleGenAI as GoogleGenAI2 } from "@google/genai";
import * as cheerio5 from "cheerio";
import net3 from "node:net";
var TRACKING_QUERY_PARAMS = /* @__PURE__ */ new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "ref",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid"
]);
var DIRECTORY_AND_SOCIAL_HOSTS = /* @__PURE__ */ new Set([
  "g2.com",
  "capterra.com",
  "getapp.com",
  "softwareadvice.com",
  "alternativeto.net",
  "producthunt.com",
  "trustpilot.com",
  "slashdot.org",
  "sourceforge.net",
  "reddit.com",
  "youtube.com",
  "youtu.be",
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "x.com",
  "twitter.com",
  "tiktok.com",
  "pinterest.com",
  "wikipedia.org",
  "medium.com",
  "substack.com",
  "forbes.com",
  "techcrunch.com",
  "zapier.com",
  "google.com",
  "bing.com"
]);
var SHARED_PLATFORM_SUFFIXES = [
  ".vercel.app",
  ".netlify.app",
  ".github.io",
  ".gitlab.io",
  ".pages.dev",
  ".herokuapp.com",
  ".web.app",
  ".firebaseapp.com",
  ".fly.dev",
  ".onrender.com",
  ".railway.app",
  ".blogspot.com",
  ".wordpress.com",
  ".substack.com",
  ".webflow.io",
  ".framer.website",
  ".wixsite.com",
  ".squarespace.com"
];
function normalizeCompetitorDomain(rawHost) {
  return rawHost.trim().toLowerCase().replace(/^www\./, "");
}
function isSameSiteDomain(candidateHost, targetHost) {
  const a = normalizeCompetitorDomain(candidateHost);
  const b = normalizeCompetitorDomain(targetHost);
  if (!a || !b) return false;
  if (a === b) return true;
  const isSharedHost = SHARED_PLATFORM_SUFFIXES.some((suffix) => a.endsWith(suffix) || b.endsWith(suffix));
  if (isSharedHost) {
    return a === b;
  }
  return a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}
function isDirectoryOrAggregatorHost(hostname) {
  const clean = normalizeCompetitorDomain(hostname);
  if (!clean) return true;
  if (DIRECTORY_AND_SOCIAL_HOSTS.has(clean)) return true;
  if (/^capterra\.[a-z.]{2,}$/i.test(clean)) return true;
  for (const dir of DIRECTORY_AND_SOCIAL_HOSTS) {
    if (clean.endsWith(`.${dir}`)) return true;
  }
  return false;
}
function isComparisonListicleResult(urlStr, title) {
  const lowerUrl = urlStr.toLowerCase();
  const lowerTitle = title.toLowerCase();
  if (/\/(alternatives|competitors|compare|vs|vs-[a-z0-9-]+)\b/.test(lowerUrl)) {
    return true;
  }
  if (/^(top\s+\d+|best\s+\d*|\d+\s+best)\b.*\b(alternatives|competitors)\b/.test(lowerTitle)) {
    return true;
  }
  if (/\b(alternatives to|competitors (to|of|and alternatives))\b/.test(lowerTitle)) {
    return true;
  }
  return false;
}
function cleanCompetitorCandidateUrl(rawUrl, targetDomain) {
  const normalized = normalizeUrlInput(rawUrl, { stripHash: true, allowLocalhost: false });
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const bareHost = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!bareHost || bareHost === "localhost" || bareHost.endsWith(".localhost")) return null;
    if (net3.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return null;
    const domain = normalizeCompetitorDomain(bareHost);
    if (isSameSiteDomain(domain, targetDomain)) return null;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    const cleanStr = parsed.toString();
    return { url: cleanStr, domain };
  } catch {
    return null;
  }
}
function deriveBrandAndKeywords(targetDomain) {
  const hostWithoutSuffix = SHARED_PLATFORM_SUFFIXES.reduce((acc, sfx) => {
    return acc.endsWith(sfx) ? acc.slice(0, -sfx.length) : acc;
  }, targetDomain);
  const firstLabel = hostWithoutSuffix.split(".")[0] || hostWithoutSuffix;
  return firstLabel.replace(/[-_]+/g, " ").trim();
}
async function gatherTargetContext(input) {
  const safeTarget = await assertSafeExternalUrl(input.url);
  const targetUrl = safeTarget.url.toString();
  const targetDomain = normalizeCompetitorDomain(safeTarget.url.hostname);
  let title = input.title?.trim() || "";
  let description = input.description?.trim() || "";
  const headings = [];
  if (!title || !description) {
    try {
      const fetched = await safeFetchHtml(targetUrl, 6e5, 3500);
      const $ = cheerio5.load(fetched.html);
      if (!title) {
        title = $('meta[property="og:title"]').attr("content")?.trim() || $("title").first().text().trim() || "";
      }
      if (!description) {
        description = $('meta[name="description"]').attr("content")?.trim() || $('meta[property="og:description"]').attr("content")?.trim() || "";
      }
      $("h1, h2").slice(0, 5).each((_, el) => {
        const text = $(el).text().replace(/\s+/g, " ").trim();
        if (text && text.length >= 3 && text.length <= 140) {
          headings.push(text);
        }
      });
    } catch {
    }
  }
  return {
    targetUrl,
    targetDomain,
    title: redactSensitiveText(title).slice(0, 220),
    description: redactSensitiveText(description).slice(0, 420),
    headings: headings.map((h) => redactSensitiveText(h).slice(0, 140)),
    nicheHint: redactSensitiveText(input.nicheHint?.trim() || "").slice(0, 160)
  };
}
function stripBrandTokens(text, brand, targetDomain) {
  const brandWords = brand.split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 3);
  const hostStem = targetDomain.split(".")[0] || "";
  const tokensToStrip = Array.from(new Set([...brandWords, hostStem].filter((t) => t.length >= 3)));
  let cleaned = text;
  for (const tok of tokensToStrip) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    cleaned = cleaned.replace(new RegExp(`\\b${escaped}\\b`, "gi"), " ");
  }
  return cleaned.replace(/\s+/g, " ").trim();
}
function buildSearchQueries(ctx) {
  const brand = deriveBrandAndKeywords(ctx.targetDomain);
  const rawTopic = [ctx.nicheHint, ctx.title, ctx.description].filter(Boolean).join(" ");
  const sanitized = rawTopic.replace(/https?:\/\/\S+/gi, " ").replace(/[|•—–:,.;!?()[\]{}"']+/g, " ").replace(/\s+/g, " ").trim();
  const categoryOnly = stripBrandTokens(sanitized, brand, ctx.targetDomain).split(/\s+/).slice(0, 8).join(" ");
  const queries = [];
  if (categoryOnly && categoryOnly.length >= 6) {
    queries.push(`${categoryOnly} software OR platform OR website -alternatives -competitors`);
  }
  if (ctx.nicheHint) {
    queries.push(`${ctx.nicheHint} websites companies -alternatives -competitors`);
  } else {
    queries.push(`"websites like ${ctx.targetDomain}" OR "alternatives to ${brand}"`);
  }
  return queries.slice(0, 2);
}
async function queryExternalSearchApi(queries) {
  const apiKey = process.env.SEARCH_API_KEY?.trim();
  if (!apiKey) return null;
  const providerRaw = (process.env.SEARCH_PROVIDER || "tavily").trim().toLowerCase();
  const hits = [];
  for (const query of queries) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7500);
    try {
      if (providerRaw === "serper") {
        const res = await fetch("https://google.serper.dev/search", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-API-KEY": apiKey },
          body: JSON.stringify({ q: query, num: 8 }),
          signal: controller.signal
        });
        if (res.ok) {
          const data = await res.json();
          for (const item of data.organic ?? []) {
            if (item.link && item.title) {
              hits.push({ url: item.link, title: item.title, snippet: item.snippet ?? "" });
            }
          }
        }
      } else if (providerRaw === "google" || providerRaw === "google-cse") {
        const cx = process.env.SEARCH_ENGINE_ID?.trim();
        if (cx) {
          const u = new URL("https://www.googleapis.com/customsearch/v1");
          u.searchParams.set("key", apiKey);
          u.searchParams.set("cx", cx);
          u.searchParams.set("q", query);
          u.searchParams.set("num", "8");
          const res = await fetch(u.toString(), { signal: controller.signal });
          if (res.ok) {
            const data = await res.json();
            for (const item of data.items ?? []) {
              if (item.link && item.title) {
                hits.push({ url: item.link, title: item.title, snippet: item.snippet ?? "" });
              }
            }
          }
        }
      } else if (providerRaw === "brave") {
        const u = new URL("https://api.search.brave.com/res/v1/web/search");
        u.searchParams.set("q", query);
        u.searchParams.set("count", "8");
        const res = await fetch(u.toString(), {
          headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
          signal: controller.signal
        });
        if (res.ok) {
          const data = await res.json();
          for (const item of data.web?.results ?? []) {
            if (item.url && item.title) {
              hits.push({ url: item.url, title: item.title, snippet: item.description ?? "" });
            }
          }
        }
      } else {
        const res = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: apiKey,
            query,
            max_results: 8,
            search_depth: "basic",
            include_answer: false
          }),
          signal: controller.signal
        });
        if (res.ok) {
          const data = await res.json();
          for (const item of data.results ?? []) {
            if (item.url && item.title) {
              hits.push({ url: item.url, title: item.title, snippet: item.content ?? "" });
            }
          }
        }
      }
    } catch {
    } finally {
      clearTimeout(timeout);
    }
  }
  const normalizedProvider = providerRaw === "serper" ? "serper" : providerRaw === "google" || providerRaw === "google-cse" ? "google-cse" : providerRaw === "brave" ? "brave" : "tavily";
  return { provider: normalizedProvider, hits };
}
function extractJsonObjectFromText(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() || trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const sliced = candidate.slice(firstBrace, lastBrace + 1);
        const parsed = JSON.parse(sliced);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}
function extractInteractionTextAndCitations(interaction) {
  let text = typeof interaction.output_text === "string" ? interaction.output_text : "";
  const citations = [];
  const seenUrls = /* @__PURE__ */ new Set();
  for (const step of interaction.steps ?? []) {
    if (step.type === "model_output") {
      for (const block of step.content ?? []) {
        if (block.type === "text") {
          if (!text && typeof block.text === "string") {
            text = block.text;
          }
          for (const ann of block.annotations ?? []) {
            if (ann.type === "url_citation" && typeof ann.url === "string" && ann.url.trim()) {
              if (!seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                let domain;
                try {
                  domain = normalizeCompetitorDomain(new URL(ann.url).hostname);
                } catch {
                  domain = void 0;
                }
                citations.push({
                  url: ann.url,
                  title: typeof ann.title === "string" ? ann.title : void 0,
                  domain
                });
              }
            }
          }
        }
      }
    }
  }
  return { text, citations };
}
async function discoverWithGeminiGoogleSearch(ctx, externalHits) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AppHttpError(
      503,
      "Gemini API key is not configured for live grounded competitor search.",
      "SEARCH_PROVIDER_UNCONFIGURED"
    );
  }
  const ai = new GoogleGenAI2({
    apiKey,
    httpOptions: {
      headers: { "User-Agent": "aistudio-build" },
      retryOptions: { attempts: 1 }
    }
  });
  const externalContextLines = externalHits.slice(0, 10).map((h, i) => `${i + 1}. ${h.title} \u2014 ${h.url} \u2014 ${h.snippet.slice(0, 160)}`).join("\n");
  const prompt = [
    `Use live Google Search to identify real, currently active competitor or closely similar websites for the target site below.`,
    ``,
    `Target URL: ${ctx.targetUrl}`,
    `Target Domain: ${ctx.targetDomain}`,
    ctx.title ? `Page Title: ${ctx.title}` : `Page Title: (not available \u2014 search for "${ctx.targetDomain}" to understand what this site/product/portfolio does)`,
    ctx.description ? `Meta Description: ${ctx.description}` : "",
    ctx.headings.length > 0 ? `Visible Headings: ${ctx.headings.join(" | ")}` : "",
    ctx.nicheHint ? `User Niche Focus: ${ctx.nicheHint}` : "",
    externalContextLines ? `
Initial live search candidates:
${externalContextLines}` : "",
    ``,
    `Rules:`,
    `1. Search the live web for ${ctx.targetDomain} and its market category, products, services, or niche.`,
    `2. Return 6 to 8 real, distinct direct competitor or similar websites (primary product/company/portfolio homepages, NOT review directories like G2/Capterra/AlternativeTo/Trustpilot/ProductHunt/Wikipedia/social profiles).`,
    `3. Exclude ${ctx.targetDomain} and its subdomains.`,
    `4. Only include real URLs you verified via Google Search.`,
    `5. Respond ONLY with a valid JSON object (no extra prose outside JSON) using this exact shape:`,
    `{`,
    `  "nicheSummary": "1 concise sentence describing what ${ctx.targetDomain} does and its competitive category",`,
    `  "competitors": [`,
    `    {`,
    `      "name": "Brand or Site Name",`,
    `      "url": "https://example.com/",`,
    `      "category": "Short 2-4 word niche tag",`,
    `      "summary": "1 concise sentence describing what this competitor site offers",`,
    `      "whySimilar": "1 concise sentence explaining why it competes with or resembles ${ctx.targetDomain}"`,
    `    }`,
    `  ]`,
    `}`
  ].filter(Boolean).join("\n");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2e4);
  try {
    const interaction = await ai.interactions.create(
      {
        model: "gemini-helium",
        input: prompt,
        tools: [{ type: "google_search" }],
        store: false
      },
      {
        signal: controller.signal,
        retries: { strategy: "none" }
      }
    );
    const { text, citations } = extractInteractionTextAndCitations(interaction);
    const citationDomains = new Set(citations.map((c) => c.domain).filter(Boolean));
    const parsed = extractJsonObjectFromText(text);
    const rawCompetitors = Array.isArray(parsed?.competitors) ? parsed.competitors : [];
    const seenDomains = /* @__PURE__ */ new Set();
    const results = [];
    for (const item of rawCompetitors) {
      if (!item || typeof item !== "object") continue;
      const rec = item;
      const rawUrl = typeof rec.url === "string" ? rec.url : "";
      const cleaned = cleanCompetitorCandidateUrl(rawUrl, ctx.targetDomain);
      if (!cleaned) continue;
      if (isDirectoryOrAggregatorHost(cleaned.domain)) continue;
      if (seenDomains.has(cleaned.domain)) continue;
      seenDomains.add(cleaned.domain);
      const name = typeof rec.name === "string" && rec.name.trim() ? redactSensitiveText(rec.name.trim()).slice(0, 100) : cleaned.domain;
      const summary = typeof rec.summary === "string" && rec.summary.trim() ? redactSensitiveText(rec.summary.trim()).slice(0, 260) : "Active website in the same category.";
      const whySimilar = typeof rec.whySimilar === "string" && rec.whySimilar.trim() ? redactSensitiveText(rec.whySimilar.trim()).slice(0, 240) : `Shares audience and positioning with ${ctx.targetDomain}.`;
      const category = typeof rec.category === "string" && rec.category.trim() ? redactSensitiveText(rec.category.trim()).slice(0, 60) : void 0;
      results.push({
        name,
        url: cleaned.url,
        domain: cleaned.domain,
        summary,
        whySimilar,
        ...category ? { category } : {},
        source: "google-search-grounding",
        verified: citationDomains.has(cleaned.domain) || citationDomains.size > 0
      });
      if (results.length >= 8) break;
    }
    if (results.length < 4) {
      for (const cit of citations) {
        const cleaned = cleanCompetitorCandidateUrl(cit.url, ctx.targetDomain);
        if (!cleaned) continue;
        if (isDirectoryOrAggregatorHost(cleaned.domain)) continue;
        if (seenDomains.has(cleaned.domain)) continue;
        seenDomains.add(cleaned.domain);
        results.push({
          name: redactSensitiveText(cit.title || cleaned.domain).slice(0, 100),
          url: `https://${cleaned.domain}/`,
          domain: cleaned.domain,
          summary: "Grounded web match surfaced via live Google Search.",
          whySimilar: `Related domain discovered while researching ${ctx.targetDomain}.`,
          source: "google-search-grounding",
          verified: true
        });
        if (results.length >= 6) break;
      }
    }
    const nicheSummary = typeof parsed?.nicheSummary === "string" && parsed.nicheSummary.trim() ? redactSensitiveText(parsed.nicheSummary.trim()).slice(0, 280) : `Live market competitors and similar websites matched for ${ctx.targetDomain}.`;
    return {
      nicheSummary,
      competitors: results
    };
  } catch (err) {
    if (err instanceof AppHttpError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw badGateway("Live competitor search timed out. Please try again.", "COMPETITOR_SEARCH_TIMEOUT");
    }
    const causeObj = err && typeof err === "object" && "cause" in err ? err.cause : void 0;
    const statusCode = causeObj?.statusCode ?? (err && typeof err === "object" && "statusCode" in err ? Number(err.statusCode) : void 0) ?? (err && typeof err === "object" && "status" in err ? Number(err.status) : void 0);
    if (statusCode === 429) {
      throw new AppHttpError(
        429,
        "Live Google Search quota is temporarily rate-limited. Wait ~30 seconds or configure SEARCH_API_KEY (Tavily/Serper/Brave) on the server.",
        "COMPETITOR_QUOTA_EXCEEDED"
      );
    }
    throw badGateway(
      err instanceof Error ? err.message : "Unable to complete live competitor search.",
      "COMPETITOR_SEARCH_FAILED"
    );
  } finally {
    clearTimeout(timeout);
  }
}
async function findCompetitorsForUrl(input) {
  if (!input.url || !input.url.trim()) {
    throw badRequest("Enter a website URL to find real-time competitors.");
  }
  const ctx = await gatherTargetContext(input);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasSearchApi = Boolean(process.env.SEARCH_API_KEY?.trim());
  if (!hasGemini && !hasSearchApi) {
    throw new AppHttpError(
      503,
      "Real-time competitor discovery requires GEMINI_API_KEY or SEARCH_API_KEY configured on the server.",
      "SEARCH_PROVIDER_UNCONFIGURED"
    );
  }
  const queries = buildSearchQueries(ctx);
  const searchResult = hasSearchApi ? await queryExternalSearchApi(queries) : null;
  const externalHits = searchResult?.hits ?? [];
  if (hasGemini) {
    try {
      const grounded = await discoverWithGeminiGoogleSearch(ctx, externalHits);
      if (grounded.competitors.length > 0 || externalHits.length === 0) {
        return {
          targetUrl: ctx.targetUrl,
          targetDomain: ctx.targetDomain,
          ...ctx.title ? { targetTitle: ctx.title } : {},
          nicheSummary: grounded.nicheSummary,
          provider: searchResult ? "hybrid" : "gemini-google-search",
          fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
          competitors: grounded.competitors
        };
      }
    } catch (geminiErr) {
      if (externalHits.length === 0) {
        throw geminiErr;
      }
    }
  }
  const seenDomains = /* @__PURE__ */ new Set();
  const directHits = [];
  const listicleFallbackHits = [];
  for (const hit of externalHits) {
    const cleaned = cleanCompetitorCandidateUrl(hit.url, ctx.targetDomain);
    if (!cleaned) continue;
    if (isDirectoryOrAggregatorHost(cleaned.domain)) continue;
    if (seenDomains.has(cleaned.domain)) continue;
    seenDomains.add(cleaned.domain);
    const candidate = {
      name: redactSensitiveText(hit.title || cleaned.domain).slice(0, 100),
      url: cleaned.url,
      domain: cleaned.domain,
      summary: redactSensitiveText(hit.snippet || "Active website found in live search results.").slice(0, 260),
      whySimilar: `Matched live web search for ${ctx.nicheHint || ctx.title || ctx.targetDomain}.`,
      source: "search-api",
      verified: true
    };
    if (isComparisonListicleResult(cleaned.url, hit.title)) {
      listicleFallbackHits.push(candidate);
    } else {
      directHits.push(candidate);
    }
    if (directHits.length >= 8) break;
  }
  const finalHits = directHits.length > 0 ? directHits : listicleFallbackHits.slice(0, 6);
  return {
    targetUrl: ctx.targetUrl,
    targetDomain: ctx.targetDomain,
    ...ctx.title ? { targetTitle: ctx.title } : {},
    nicheSummary: `Live search competitor matches for ${ctx.targetDomain}.`,
    provider: searchResult?.provider ?? "tavily",
    fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
    competitors: finalHits
  };
}

// server/headers.ts
function isHttpsRequest(req) {
  if (req.socket && "encrypted" in req.socket && req.socket.encrypted) {
    return true;
  }
  const proto = req.headers?.["x-forwarded-proto"];
  if (typeof proto === "string") {
    return proto.split(",")[0].trim().toLowerCase() === "https";
  }
  return false;
}
function applySecurityHeaders(res, options = {}) {
  const { isApi = false, isHttps = false, cacheControl } = options;
  res.removeHeader?.("X-Powered-By");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  );
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  if (isHttps) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
  if (isApi) {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Cache-Control", cacheControl ?? "no-store");
    res.setHeader("Pragma", "no-cache");
  }
}
function getAllowedCorsOrigins() {
  const set = /* @__PURE__ */ new Set();
  const envRaw = [
    process.env.EXTENSION_ALLOWED_ORIGINS,
    process.env.PAGELENS_ALLOWED_ORIGINS,
    process.env.APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : ""
  ].filter(Boolean).join(",");
  for (const raw of envRaw.split(",")) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      set.add(parsed.origin);
    } catch {
      if (trimmed.startsWith("chrome-extension://") && /^[a-z]{32}$/.test(trimmed.slice("chrome-extension://".length).replace(/\/$/, ""))) {
        set.add(trimmed.replace(/\/$/, ""));
      }
    }
  }
  return set;
}
function applyCorsHeaders(req, res, options = {}) {
  const originHeader = req.headers?.origin;
  const origin = typeof originHeader === "string" ? originHeader.trim() : "";
  const allowMethods = options.allowMethods ?? "GET, POST, DELETE, OPTIONS";
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", allowMethods);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (!origin) return;
  const allowedOrigins = getAllowedCorsOrigins();
  if (allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    if (options.allowCredentials) {
      res.setHeader("Access-Control-Allow-Credentials", "true");
    }
    return;
  }
  if (/^chrome-extension:\/\/[a-z]{32}$/.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    return;
  }
  if (process.env.NODE_ENV !== "production") {
    try {
      const parsed = new URL(origin);
      if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
        res.setHeader("Access-Control-Allow-Origin", parsed.origin);
      }
    } catch {
    }
  }
}

// server/ratelimit.ts
import crypto4 from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
var LIMITS = {
  grade: { max: 12, windowMs: 6e4, windowLabel: "60 s" },
  render: { max: 8, windowMs: 6e4, windowLabel: "60 s" },
  screenshots: { max: 6, windowMs: 6e4, windowLabel: "60 s" },
  plagiarism: { max: 12, windowMs: 6e4, windowLabel: "60 s" },
  sitemap: { max: 20, windowMs: 6e4, windowLabel: "60 s" },
  competitors: { max: 10, windowMs: 6e4, windowLabel: "60 s" },
  auth: { max: 15, windowMs: 6e4, windowLabel: "60 s" },
  admin: { max: 30, windowMs: 6e4, windowLabel: "60 s" }
};
var upstashLimiters = /* @__PURE__ */ new Map();
var upstashClientChecked = false;
var upstashRedis = null;
function getUpstashLimiter(bucket) {
  if (!upstashClientChecked) {
    upstashClientChecked = true;
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (url && token) {
      try {
        upstashRedis = new Redis({ url, token });
      } catch (err) {
        console.warn(
          "[ratelimit] Invalid Upstash config, using in-memory fallback:",
          err instanceof Error ? err.message : String(err)
        );
        upstashRedis = null;
      }
    }
  }
  if (!upstashRedis) return null;
  if (!upstashLimiters.has(bucket)) {
    const cfg = LIMITS[bucket];
    upstashLimiters.set(
      bucket,
      new Ratelimit({
        redis: upstashRedis,
        limiter: Ratelimit.slidingWindow(cfg.max, cfg.windowLabel),
        prefix: `pagelens:rl:${bucket}`
      })
    );
  }
  return upstashLimiters.get(bucket);
}
var memoryWindows = /* @__PURE__ */ new Map();
function isBehindTrustedProxy() {
  return process.env.TRUSTED_PROXY === "true" || process.env.VERCEL === "1";
}
function hashClientKey(raw) {
  return crypto4.createHash("sha256").update(raw).digest("hex").slice(0, 24);
}
function readHeader(headers, name) {
  const value = headers[name];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value) && value[0]?.trim()) return value[0].trim();
  return null;
}
function extractClientIp(headers, fallbackIp) {
  if (isBehindTrustedProxy()) {
    const vercelFwd = readHeader(headers, "x-vercel-forwarded-for");
    if (vercelFwd) return vercelFwd.split(",")[0].trim();
    const cfIp = readHeader(headers, "cf-connecting-ip");
    if (cfIp) return cfIp;
    const realIp = readHeader(headers, "x-real-ip");
    if (realIp) return realIp;
    const fwd = readHeader(headers, "x-forwarded-for");
    if (fwd) {
      const parts = fwd.split(",").map((p) => p.trim()).filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
    }
  }
  return fallbackIp?.trim() || "direct-client";
}
async function enforceRateLimit(bucket, clientIp, scopeKey) {
  const cfg = LIMITS[bucket];
  const hashedSubject = hashClientKey(`${scopeKey || "anon"}:${clientIp}`);
  const key = `${bucket}:${hashedSubject}`;
  const limiter = getUpstashLimiter(bucket);
  if (limiter) {
    try {
      const result = await limiter.limit(key);
      if (!result.success) {
        const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - Date.now()) / 1e3));
        throw tooManyRequests(
          `Rate limit reached for ${bucket} (${cfg.max} requests per minute). Try again in ${retryAfterSeconds}s.`,
          retryAfterSeconds
        );
      }
      return {
        remaining: result.remaining,
        limit: result.limit,
        resetMs: result.reset
      };
    } catch (err) {
      if (err instanceof Error && err.name === "AppHttpError") {
        throw err;
      }
    }
  }
  const now = Date.now();
  const windowStart = now - cfg.windowMs;
  const timestamps = (memoryWindows.get(key) || []).filter((ts) => ts > windowStart);
  if (timestamps.length >= cfg.max) {
    const oldest = timestamps[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + cfg.windowMs - now) / 1e3));
    throw tooManyRequests(
      `Rate limit reached for ${bucket} (${cfg.max} requests per minute). Try again in ${retryAfterSeconds}s.`,
      retryAfterSeconds
    );
  }
  timestamps.push(now);
  memoryWindows.set(key, timestamps);
  if (memoryWindows.size > 2e3) {
    for (const [k, vals] of memoryWindows.entries()) {
      const active = vals.filter((ts) => ts > windowStart);
      if (active.length === 0) memoryWindows.delete(k);
      else memoryWindows.set(k, active);
    }
  }
  return {
    remaining: Math.max(0, cfg.max - timestamps.length),
    limit: cfg.max,
    resetMs: now + cfg.windowMs
  };
}

// server/renderer.ts
import fs from "node:fs";
var DEFAULT_PACK_BASE = "https://github.com/Sparticuz/chromium/releases/download/v158.0.1";
var SYSTEM_CHROME_CANDIDATES = [
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
];
var cachedExecPathPromise = null;
function getPackUrl() {
  const custom = process.env.CHROMIUM_PACK_URL?.trim();
  if (custom && /^https?:\/\//i.test(custom)) {
    return custom;
  }
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  return `${DEFAULT_PACK_BASE}/chromium-v158.0.1-pack.${arch}.tar`;
}
async function resolveChromiumExecutablePath(chromiumMod) {
  const envPath = process.env.CHROME_EXECUTABLE_PATH?.trim();
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }
  for (const candidate of SYSTEM_CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  if (!cachedExecPathPromise) {
    cachedExecPathPromise = chromiumMod.executablePath(getPackUrl()).catch((err) => {
      cachedExecPathPromise = null;
      throw err;
    });
  }
  return cachedExecPathPromise;
}
async function launchSecureBrowser() {
  const puppeteerMod = await import("puppeteer-core");
  const puppeteer = puppeteerMod.default ?? puppeteerMod;
  const wsEndpoint = process.env.BROWSER_WS_ENDPOINT?.trim();
  if (wsEndpoint && /^wss?:\/\//i.test(wsEndpoint)) {
    const browser2 = await puppeteer.connect({ browserWSEndpoint: wsEndpoint });
    return { browser: browser2, remote: true };
  }
  const chromiumMod = await import("@sparticuz/chromium-min");
  const chromium = chromiumMod.default ?? chromiumMod;
  const executablePath = await resolveChromiumExecutablePath(chromium);
  const browser = await puppeteer.launch({
    args: [
      ...chromium.args,
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-sync",
      "--mute-audio",
      "--no-first-run"
    ],
    defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
    executablePath,
    headless: true
  });
  return { browser, remote: false };
}
async function renderPageWithBrowser(rawUrl, opts = {}) {
  const startedAt = Date.now();
  const safeTarget = await assertSafeExternalUrl(rawUrl);
  const overallTimeoutMs = opts.timeoutMs ?? (process.env.VERCEL === "1" ? 24e3 : 28e3);
  let browser = null;
  let remote = false;
  try {
    const launched = await launchSecureBrowser();
    browser = launched.browser;
    remote = launched.remote;
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
      await page.setUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
      );
      page.on("dialog", (dialog) => {
        dialog.dismiss().catch(() => {
        });
      });
      const hostSafetyCache = /* @__PURE__ */ new Map();
      const isUrlAllowed = (reqUrl) => {
        if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:") || reqUrl === "about:blank") {
          return Promise.resolve(true);
        }
        let parsed;
        try {
          parsed = new URL(reqUrl);
        } catch {
          return Promise.resolve(false);
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return Promise.resolve(false);
        }
        const hostKey = `${parsed.protocol}//${parsed.host.toLowerCase()}`;
        const existing = hostSafetyCache.get(hostKey);
        if (existing) return existing;
        const check = assertSafeExternalUrl(reqUrl).then(() => true).catch(() => false);
        hostSafetyCache.set(hostKey, check);
        return check;
      };
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        const rType = request.resourceType();
        if (rType === "media" || rType === "websocket" || rType === "eventsource") {
          request.abort("blockedbyclient").catch(() => {
          });
          return;
        }
        isUrlAllowed(request.url()).then((allowed) => {
          if (!allowed) {
            return request.abort("accessdenied");
          }
          return request.continue();
        }).catch(() => {
          request.abort("failed").catch(() => {
          });
        });
      });
      const navBudget = Math.max(7e3, Math.min(14e3, overallTimeoutMs - (Date.now() - startedAt) - 3500));
      try {
        await page.goto(safeTarget.url.toString(), {
          waitUntil: "domcontentloaded",
          timeout: navBudget
        });
      } catch (err) {
        if (err instanceof Error && /ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED|ERR_ABORTED/i.test(err.message)) {
          throw unprocessableEntity(
            `Unable to load ${safeTarget.url.hostname} inside the browser renderer.`,
            "RENDER_NAVIGATION_FAILED"
          );
        }
      }
      const hydrationDeadline = Date.now() + Math.min(6500, Math.max(2500, overallTimeoutMs - (Date.now() - startedAt) - 2500));
      let lastWords = -1;
      let stableTicks = 0;
      while (Date.now() < hydrationDeadline) {
        const wordCountNow = await page.evaluate(() => {
          const text = (document.body?.innerText || "").trim();
          return text ? text.split(/\s+/).filter(Boolean).length : 0;
        }).catch(() => 0);
        if (wordCountNow >= 20) {
          if (wordCountNow === lastWords) {
            stableTicks += 1;
            if (stableTicks >= 2) break;
          } else {
            stableTicks = 0;
          }
        }
        lastWords = wordCountNow;
        await new Promise((r) => setTimeout(r, 250));
      }
      await page.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))").catch(() => {
      });
      const domCapture = await page.evaluate(`(() => {
        const parseRgb = (str) => {
          const m = /rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)(?:[,/\\s]+([\\d.]+))?\\s*\\)/i.exec(str || '');
          if (!m) return null;
          return {
            r: Number(m[1]),
            g: Number(m[2]),
            b: Number(m[3]),
            a: m[4] === undefined ? 1 : Number(m[4]),
          };
        };

        const rgbToHex = (c) => {
          const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
          return '#' + h(c.r) + h(c.g) + h(c.b);
        };

        const relLuminance = (c) => {
          const lin = (v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
        };

        const contrastRatio = (fg, bg) => {
          const l1 = relLuminance(fg);
          const l2 = relLuminance(bg);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };

        const getEffectiveBg = (el) => {
          let cur = el;
          while (cur) {
            const bg = parseRgb(getComputedStyle(cur).backgroundColor);
            if (bg && bg.a > 0.1) return bg;
            cur = cur.parentElement;
          }
          return { r: 255, g: 255, b: 255, a: 1 };
        };

        const clone = document.documentElement.cloneNode(true);
        clone.querySelectorAll('input[type="password"], input[type="hidden"]').forEach((el) => {
          el.removeAttribute('value');
        });
        clone.querySelectorAll('script').forEach((s) => {
          if (!s.getAttribute('src') && s.textContent && s.textContent.length > 2000) {
            s.textContent = '/* compacted inline script */';
          }
        });
        clone.querySelectorAll('style').forEach((st) => {
          if (st.textContent && st.textContent.length > 14000) {
            st.textContent = '/* compacted inline style */';
          }
        });

        const serialized = clone.outerHTML;
        const doctype = document.doctype ? '<!DOCTYPE ' + document.doctype.name + '>\\n' : '<!DOCTYPE html>\\n';
        const html = (doctype + serialized).slice(0, 480000);

        const bodyText = (document.body && document.body.innerText ? document.body.innerText : '').trim();
        const wordCount = bodyText ? bodyText.split(/\\s+/).filter(Boolean).length : 0;

        const meaningfulElementCount = (() => {
          const imgs = document.querySelectorAll('img').length;
          const links = document.querySelectorAll('a').length;
          const btns = document.querySelectorAll('button').length;
          let roleBtns = 0;
          document.querySelectorAll('[role="button"]').forEach((el) => {
            const tag = el.tagName ? el.tagName.toLowerCase() : '';
            if (tag !== 'button' && tag !== 'a') roleBtns += 1;
          });
          let fields = 0;
          document.querySelectorAll('input, select, textarea').forEach((el) => {
            const t = (el.getAttribute('type') || '').toLowerCase();
            if (t !== 'hidden') fields += 1;
          });
          return imgs + links + btns + roleBtns + fields;
        })();

        const fonts = new Set();
        const fontSizes = new Set();
        const palette = new Set();
        const spacings = new Set();
        let lowContrastNodes = 0;
        let minContrast = 21;

        const bodyStyle = document.body ? getComputedStyle(document.body) : null;
        const bodyFontSizePx = bodyStyle ? Math.round(parseFloat(bodyStyle.fontSize) || 16) : 16;
        if (bodyStyle && bodyStyle.fontFamily) {
          fonts.add(bodyStyle.fontFamily.split(',')[0].replace(/["']/g, '').trim());
        }

        const elements = Array.from(document.querySelectorAll('h1,h2,h3,p,a,button,section,main,header,footer,nav,div')).slice(0, 260);
        for (const el of elements) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const fam = cs.fontFamily ? cs.fontFamily.split(',')[0].replace(/["']/g, '').trim() : '';
          if (fam) fonts.add(fam);
          const fs = parseFloat(cs.fontSize);
          if (fs > 0) fontSizes.add(Math.round(fs));
          const fg = parseRgb(cs.color);
          const bg = parseRgb(cs.backgroundColor);
          if (fg && fg.a > 0.2) palette.add(rgbToHex(fg));
          if (bg && bg.a > 0.2) palette.add(rgbToHex(bg));
          for (const prop of ['paddingTop', 'paddingBottom', 'marginTop', 'marginBottom']) {
            const val = parseFloat(cs[prop]);
            if (val > 0 && val <= 160) spacings.add(Math.round(val));
          }
        }

        const isInlineInText = (el) => {
          const tag = el.tagName ? el.tagName.toLowerCase() : '';
          const role = (el.getAttribute('role') || '').toLowerCase();
          if (tag !== 'a' && role !== 'link') return false;
          const cs = getComputedStyle(el);
          if (cs.display !== 'inline') return false;
          const block = el.closest('p, li, dd, dt, td, th, blockquote, figcaption, article, section, div');
          if (!block) return false;
          const cloneBlock = block.cloneNode(true);
          cloneBlock.querySelectorAll('a, button, nav, [role="button"]').forEach((n) => n.remove());
          const surroundingText = (cloneBlock.textContent || '').replace(/\\s+/g, ' ').trim();
          return /[a-zA-Z0-9]{2,}/.test(surroundingText);
        };

        const rawTapTargetBoxes = [];
        document.querySelectorAll('a, button, [role="button"], input, select, textarea').forEach((el, idx) => {
          if (idx > 140) return;
          const tag = el.tagName ? el.tagName.toLowerCase() : '';
          if (tag === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'hidden') return;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          rawTapTargetBoxes.push({
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
            isInlineInText: isInlineInText(el),
          });
        });

        document.querySelectorAll('h1,h2,h3,p,a,button,li,span').forEach((el, idx) => {
          if (idx > 140) return;
          const direct = Array.from(el.childNodes)
            .filter((n) => n.nodeType === 3)
            .map((n) => n.textContent || '')
            .join('')
            .trim();
          if (!direct) return;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return;
          const cs = getComputedStyle(el);
          const fg = parseRgb(cs.color);
          if (!fg || fg.a < 0.2) return;
          const bg = getEffectiveBg(el);
          const ratio = contrastRatio(fg, bg);
          if (ratio < minContrast) minContrast = ratio;
          const fs = parseFloat(cs.fontSize) || 14;
          const bold = Number(cs.fontWeight) >= 700;
          const isLarge = fs >= 24 || (bold && fs >= 18.66);
          if (ratio < (isLarge ? 3.0 : 4.5)) lowContrastNodes += 1;
        });

        const spacingArr = Array.from(spacings).slice(0, 30);
        const onGrid = spacingArr.filter((v) => v % 4 === 0).length;

        const nav = performance.getEntriesByType('navigation')[0];
        const paints = performance.getEntriesByType('paint');
        const fp = paints.find((p) => p.name === 'first-paint');
        const fcp = paints.find((p) => p.name === 'first-contentful-paint');
        const resources = performance.getEntriesByType('resource');
        const transferBytes = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);

        const runtimeTiming = {
          ttfbMs: nav ? Math.round(Math.max(0, nav.responseStart - nav.requestStart)) : undefined,
          domInteractiveMs: nav ? Math.round(Math.max(0, nav.domInteractive)) : undefined,
          domContentLoadedMs: nav ? Math.round(Math.max(0, nav.domContentLoadedEventEnd)) : undefined,
          loadEventMs: nav && nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : undefined,
          firstPaintMs: fp ? Math.round(fp.startTime) : undefined,
          fcpMs: fcp ? Math.round(fcp.startTime) : undefined,
          transferSizeKb: Math.round(((nav ? nav.transferSize : 0) + transferBytes) / 1024),
        };

        const perfMem = performance.memory;
        const memoryTelemetry = {
          usedJsHeapMb: perfMem ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1)) : undefined,
          totalJsHeapMb: perfMem ? Number((perfMem.totalJSHeapSize / (1024 * 1024)).toFixed(1)) : undefined,
          jsHeapLimitMb: perfMem ? Number((perfMem.jsHeapSizeLimit / (1024 * 1024)).toFixed(1)) : undefined,
          styleRuleCount: Array.from(document.styleSheets || []).reduce((acc, sheet) => {
            try {
              return acc + (sheet.cssRules ? sheet.cssRules.length : 0);
            } catch {
              return acc;
            }
          }, 0),
          decodedImageCount: document.querySelectorAll('img').length,
          canvasCount: document.querySelectorAll('canvas').length,
          iframeCount: document.querySelectorAll('iframe').length,
          svgCount: document.querySelectorAll('svg').length,
          source: perfMem ? 'chromium-performance-memory' : 'dom-only',
        };

        return {
          title: document.title || '',
          html,
          wordCount,
          meaningfulElementCount,
          rawTapTargetBoxes,
          renderedMetricsRaw: {
            fontFamilies: Array.from(fonts).slice(0, 12),
            fontSizesPx: Array.from(fontSizes).sort((a, b) => a - b).slice(0, 20),
            bodyFontSizePx,
            paletteHexCount: palette.size,
            paletteSample: Array.from(palette).slice(0, 12),
            spacingValuesPx: spacingArr,
            spacingOnGridRatio: spacingArr.length ? Number((onGrid / spacingArr.length).toFixed(2)) : 1,
            lowContrastNodes,
            minContrastRatio: Number(minContrast.toFixed(2)),
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            runtimeTiming,
            memoryTelemetry,
          },
        };
      })()`);
      let screenshotDataUrl;
      try {
        const b64 = await page.screenshot({
          type: "jpeg",
          quality: 58,
          encoding: "base64"
        });
        if (b64 && b64.length < 12e5) {
          screenshotDataUrl = `data:image/jpeg;base64,${b64}`;
        }
      } catch {
      }
      const finalUrl = redactUrlSecrets(page.url() || safeTarget.url.toString());
      const cleanHtml = redactSensitiveHtml(domCapture.html);
      const cleanTitle = redactSensitiveText(domCapture.title || finalUrl).slice(0, 140);
      const tapEval = evaluateTapTargets(
        Array.isArray(domCapture.rawTapTargetBoxes) ? domCapture.rawTapTargetBoxes : [],
        TAP_TARGET_MIN_CSS_PX
      );
      const renderedMetrics = sanitizeRenderedMetrics({
        ...domCapture.renderedMetricsRaw,
        smallTapTargets: tapEval.smallTapTargets,
        totalTapTargets: tapEval.totalTapTargets,
        exemptInlineTapTargets: tapEval.exemptInlineTapTargets,
        exemptSpacingTapTargets: tapEval.exemptSpacingTapTargets,
        tapTargetThresholdPx: TAP_TARGET_MIN_CSS_PX,
        ...screenshotDataUrl ? { screenshotDataUrl } : {}
      });
      if (!renderedMetrics || domCapture.wordCount < 30 && domCapture.meaningfulElementCount < 3) {
        throw unprocessableEntity(
          `Even after executing JavaScript, this page had insufficient content to score (${domCapture.wordCount} visible word(s) and ${domCapture.meaningfulElementCount} interactive/media element(s); at least 30 visible words or 3 meaningful elements are required).`,
          "INSUFFICIENT_CONTENT",
          {
            status: "insufficient-content",
            url: finalUrl,
            wordCount: domCapture.wordCount,
            meaningfulElementCount: domCapture.meaningfulElementCount,
            scoringVersion: SCORING_VERSION
          }
        );
      }
      return {
        html: cleanHtml,
        finalUrl,
        title: cleanTitle,
        renderedMetrics,
        wordCount: domCapture.wordCount,
        renderTimeMs: Date.now() - startedAt
      };
    } finally {
      await context.close().catch(() => {
      });
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AppHttpError") {
      throw err;
    }
    const msg = err instanceof Error ? err.message : "Unable to render this page.";
    throw badGateway(
      `Browser renderer could not complete for this page (${msg.slice(0, 160)}). Try Paste Rendered HTML or run the PageLens Chrome Extension.`,
      "RENDER_FAILED"
    );
  } finally {
    if (browser) {
      if (remote) {
        await browser.disconnect().catch(() => {
        });
      } else {
        await browser.close().catch(() => {
        });
      }
    }
  }
}

// server/screenshots.ts
import { GoogleGenAI as GoogleGenAI3 } from "@google/genai";
var SCREENSHOT_LEGAL_NOTICE = "Captured ephemerally on request for a publicly accessible URL and delivered directly to your browser. PageLens does not store or redistribute captures; do not use automated captures to bypass logins, paywalls, or site Terms of Service.";
var LOGIN_URL_PATTERN = /(\/login|\/signin|\/sign-in|\/authwall|\/uas\/login|\/accounts\/login|accounts\.google\.com|\/checkpoint\/|\/challenge\/)/i;
var LOGIN_TITLE_PATTERN = /^(log\s*in|sign\s*in|sign\s*up|join\s+linkedin|login\s*•\s*instagram|security\s+check|attention\s+required)/i;
function detectLoginWall(finalUrl, title) {
  return LOGIN_URL_PATTERN.test(finalUrl) || LOGIN_TITLE_PATTERN.test(title.trim());
}
function approxBytesFromBase64(b64) {
  return Math.floor(b64.length * 3 / 4);
}
async function generateGeminiVisualSummary(imageBase64, mimeType, pageTitle, targetUrl) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || !imageBase64) return void 0;
  let timer;
  try {
    const ai = new GoogleGenAI3({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
    const interactionPromise = ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      system_instruction: "Describe the captured webpage screenshot concisely in 2 plain English sentences: what kind of page/profile it shows, its main visual layout, and whether any blocking/login overlay appeared. Never mention API keys or invent details not visible.",
      input: [
        {
          type: "image",
          mime_type: mimeType,
          data: imageBase64
        },
        {
          type: "text",
          text: `Captured page title: "${pageTitle}" (${targetUrl}). Summarize the visible screenshot.`
        }
      ],
      store: false
    });
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("GEMINI_SUMMARY_TIMEOUT")), 9e3);
    });
    const interaction = await Promise.race([interactionPromise, timeoutPromise]);
    const text = interaction.output_text?.trim();
    return text ? redactSensitiveText(text).slice(0, 600) : void 0;
  } catch (err) {
    console.warn(
      "[screenshots] Gemini visual summary skipped:",
      scrubSensitiveErrorText(err instanceof Error ? err.message : String(err))
    );
    return void 0;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function captureViaPageSpeedFallback(safeUrl, viewports) {
  const apiKey = process.env.PAGESPEED_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("NO_PAGESPEED_FALLBACK");
  }
  const wantsMobile = viewports.includes("mobile");
  const wantsDesktop = viewports.includes("desktop") || viewports.includes("fullpage") || !wantsMobile;
  const screenshots = [];
  let resolvedUrl = safeUrl;
  const strategies = [];
  if (wantsDesktop) {
    const t = [];
    if (viewports.includes("desktop")) t.push("desktop");
    if (viewports.includes("fullpage")) t.push("fullpage");
    if (t.length === 0) t.push("desktop");
    strategies.push({ strategy: "desktop", targets: t });
  }
  if (wantsMobile) {
    strategies.push({ strategy: "mobile", targets: ["mobile"] });
  }
  for (const item of strategies) {
    const endpoint = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
    endpoint.searchParams.set("url", safeUrl);
    endpoint.searchParams.set("strategy", item.strategy);
    endpoint.searchParams.set("category", "performance");
    endpoint.searchParams.set("key", apiKey);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16e3);
    try {
      const resp = await fetch(endpoint.toString(), {
        method: "GET",
        signal: controller.signal,
        headers: { Accept: "application/json" }
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      if (data.lighthouseResult?.finalUrl) {
        resolvedUrl = redactUrlSecrets(data.lighthouseResult.finalUrl);
      }
      const finalShot = data.lighthouseResult?.audits?.["final-screenshot"]?.details;
      const fullShot = data.lighthouseResult?.audits?.["full-page-screenshot"]?.details?.screenshot;
      for (const vp of item.targets) {
        const chosen = vp === "fullpage" && fullShot?.data ? fullShot : finalShot;
        if (!chosen?.data || !chosen.data.startsWith("data:image/")) continue;
        const mimeMatch = /^data:(image\/(?:png|jpeg));base64,(.+)$/i.exec(chosen.data);
        if (!mimeMatch) continue;
        const mimeType = mimeMatch[1].toLowerCase() === "image/png" ? "image/png" : "image/jpeg";
        const b64 = mimeMatch[2];
        screenshots.push({
          id: `${vp}-${item.strategy}`,
          label: vp === "fullpage" ? "Full Page (PageSpeed Capture)" : vp === "mobile" ? "Mobile Viewport (PageSpeed Capture)" : "Desktop Viewport (PageSpeed Capture)",
          viewport: vp,
          width: chosen.width || (vp === "mobile" ? 412 : 1350),
          height: chosen.height || (vp === "mobile" ? 823 : 940),
          mimeType,
          dataUrl: chosen.data,
          byteSize: approxBytesFromBase64(b64),
          fullPage: vp === "fullpage"
        });
      }
    } finally {
      clearTimeout(timer);
    }
  }
  if (screenshots.length === 0) {
    throw new Error("PAGESPEED_NO_SCREENSHOTS");
  }
  return {
    finalUrl: resolvedUrl,
    title: new URL(resolvedUrl).hostname,
    screenshots
  };
}
async function captureWebsiteScreenshots(opts) {
  const startedAt = Date.now();
  let safeTarget;
  try {
    safeTarget = await assertSafeExternalUrl(opts.url);
  } catch (err) {
    throw badRequest(
      err instanceof Error ? err.message : "Please enter a valid public http or https URL.",
      "UNSAFE_OR_INVALID_URL"
    );
  }
  const viewports = opts.viewports && opts.viewports.length > 0 ? Array.from(new Set(opts.viewports)) : ["desktop", "mobile"];
  const requestedFormat = opts.format === "png" ? "png" : "jpeg";
  const overallTimeoutMs = opts.timeoutMs ?? (process.env.VERCEL === "1" ? 24e3 : 3e4);
  let browser = null;
  let remote = false;
  try {
    const launched = await launchSecureBrowser();
    browser = launched.browser;
    remote = launched.remote;
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
      await page.setUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
      );
      page.on("dialog", (dialog) => {
        dialog.dismiss().catch(() => {
        });
      });
      const hostSafetyCache = /* @__PURE__ */ new Map();
      const isUrlAllowed = (reqUrl) => {
        if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:") || reqUrl === "about:blank") {
          return Promise.resolve(true);
        }
        let parsed;
        try {
          parsed = new URL(reqUrl);
        } catch {
          return Promise.resolve(false);
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          return Promise.resolve(false);
        }
        const hostKey = `${parsed.protocol}//${parsed.host.toLowerCase()}`;
        const existing = hostSafetyCache.get(hostKey);
        if (existing) return existing;
        const check = assertSafeExternalUrl(reqUrl).then(() => true).catch(() => false);
        hostSafetyCache.set(hostKey, check);
        return check;
      };
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        const rType = request.resourceType();
        if (rType === "media" || rType === "websocket" || rType === "eventsource") {
          request.abort("blockedbyclient").catch(() => {
          });
          return;
        }
        isUrlAllowed(request.url()).then((allowed) => {
          if (!allowed) return request.abort("accessdenied");
          return request.continue();
        }).catch(() => {
          request.abort("failed").catch(() => {
          });
        });
      });
      const navBudget = Math.max(7e3, Math.min(15e3, overallTimeoutMs - (Date.now() - startedAt) - 5e3));
      try {
        await page.goto(safeTarget.url.toString(), {
          waitUntil: "networkidle2",
          timeout: navBudget
        });
      } catch (err) {
        if (err instanceof Error && /ERR_NAME_NOT_RESOLVED|ERR_CONNECTION_REFUSED|ERR_ABORTED/i.test(err.message)) {
          throw unprocessableEntity(
            `Unable to load ${safeTarget.url.hostname} inside the browser renderer.`,
            "SCREENSHOT_NAVIGATION_FAILED"
          );
        }
      }
      await new Promise((r) => setTimeout(r, 450));
      await page.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))").catch(() => {
      });
      const finalUrl = redactUrlSecrets(page.url() || safeTarget.url.toString());
      const rawTitle = await page.title().catch(() => "");
      const cleanTitle = redactSensitiveText(rawTitle || safeTarget.url.hostname).slice(0, 140);
      const loginWallDetected = detectLoginWall(finalUrl, cleanTitle);
      const screenshots = [];
      const captureSingle = async (params) => {
        await page.setViewport({
          width: params.width,
          height: params.height,
          isMobile: params.isMobile,
          hasTouch: params.isMobile,
          deviceScaleFactor: params.deviceScaleFactor
        });
        await new Promise((r) => setTimeout(r, 220));
        const docDims = await page.evaluate(() => ({
          scrollHeight: Math.min(
            6e3,
            Math.max(
              document.documentElement?.scrollHeight || 0,
              document.body?.scrollHeight || 0,
              window.innerHeight
            )
          )
        })).catch(() => ({ scrollHeight: params.height }));
        let usedFormat = requestedFormat;
        let b64 = await page.screenshot({
          type: usedFormat,
          ...usedFormat === "jpeg" ? { quality: 82 } : {},
          fullPage: params.fullPage,
          ...params.fullPage ? {
            clip: {
              x: 0,
              y: 0,
              width: params.width,
              height: docDims.scrollHeight
            }
          } : {},
          encoding: "base64"
        });
        if (b64.length > 15e5 && usedFormat === "png") {
          usedFormat = "jpeg";
          b64 = await page.screenshot({
            type: "jpeg",
            quality: 76,
            fullPage: params.fullPage,
            ...params.fullPage ? {
              clip: {
                x: 0,
                y: 0,
                width: params.width,
                height: docDims.scrollHeight
              }
            } : {},
            encoding: "base64"
          });
        }
        const mimeType = usedFormat === "png" ? "image/png" : "image/jpeg";
        screenshots.push({
          id: params.viewport,
          label: params.label,
          viewport: params.viewport,
          width: params.width,
          height: params.fullPage ? docDims.scrollHeight : params.height,
          mimeType,
          dataUrl: `data:${mimeType};base64,${b64}`,
          byteSize: approxBytesFromBase64(b64),
          fullPage: params.fullPage
        });
      };
      if (viewports.includes("desktop")) {
        await captureSingle({
          viewport: "desktop",
          label: "Desktop (1440\xD7900)",
          width: 1440,
          height: 900,
          isMobile: false,
          deviceScaleFactor: 1,
          fullPage: false
        });
      }
      if (viewports.includes("fullpage")) {
        await captureSingle({
          viewport: "fullpage",
          label: "Full Page (Desktop)",
          width: 1440,
          height: 900,
          isMobile: false,
          deviceScaleFactor: 1,
          fullPage: true
        });
      }
      if (viewports.includes("mobile")) {
        await captureSingle({
          viewport: "mobile",
          label: "Mobile (390\xD7844)",
          width: 390,
          height: 844,
          isMobile: true,
          deviceScaleFactor: 2,
          fullPage: false
        });
      }
      if (screenshots.length === 0) {
        throw badGateway("No screenshots could be captured for this URL.", "SCREENSHOT_EMPTY");
      }
      let geminiCaption;
      let captionSource = "none";
      if (opts.includeGeminiSummary) {
        const primary = screenshots[0];
        const b64Part = primary.dataUrl.split(",")[1] || "";
        const summary = await generateGeminiVisualSummary(
          b64Part,
          primary.mimeType,
          cleanTitle,
          finalUrl
        );
        if (summary) {
          geminiCaption = summary;
          captionSource = "gemini";
        }
      }
      return {
        url: safeTarget.url.toString(),
        finalUrl,
        title: cleanTitle,
        capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
        engine: "headless-chromium",
        loginWallDetected,
        ...loginWallDetected ? {
          loginWallNote: "This site redirected to a sign-in or verification screen. Anonymous server browsers cannot capture private/logged-in profiles\u2014open the profile in Chrome and use the PageLens Chrome Extension to capture your active tab."
        } : {},
        ...geminiCaption ? { geminiCaption } : {},
        captionSource,
        screenshots,
        legalNotice: SCREENSHOT_LEGAL_NOTICE
      };
    } finally {
      await context.close().catch(() => {
      });
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AppHttpError") {
      throw err;
    }
    try {
      const psi = await captureViaPageSpeedFallback(safeTarget.url.toString(), viewports);
      const loginWallDetected = detectLoginWall(psi.finalUrl, psi.title);
      let geminiCaption;
      let captionSource = "none";
      if (opts.includeGeminiSummary && psi.screenshots[0]) {
        const primary = psi.screenshots[0];
        const b64Part = primary.dataUrl.split(",")[1] || "";
        const summary = await generateGeminiVisualSummary(
          b64Part,
          primary.mimeType,
          psi.title,
          psi.finalUrl
        );
        if (summary) {
          geminiCaption = summary;
          captionSource = "gemini";
        }
      }
      return {
        url: safeTarget.url.toString(),
        finalUrl: psi.finalUrl,
        title: psi.title,
        capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
        engine: "pagespeed-fallback",
        loginWallDetected,
        ...loginWallDetected ? {
          loginWallNote: "This site showed a sign-in screen. For logged-in profiles, capture directly with the PageLens Chrome Extension."
        } : {},
        ...geminiCaption ? { geminiCaption } : {},
        captionSource,
        screenshots: psi.screenshots,
        legalNotice: SCREENSHOT_LEGAL_NOTICE
      };
    } catch {
    }
    const msg = scrubSensitiveErrorText(
      err instanceof Error ? err.message : "Unable to capture screenshots for this URL."
    );
    throw badGateway(
      `Headless browser screenshot engine could not run (${msg.slice(0, 150)}). Configure BROWSER_WS_ENDPOINT, CHROME_EXECUTABLE_PATH, or PAGESPEED_API_KEY in your environment, or use the PageLens Chrome Extension for live tab capture.`,
      "SCREENSHOT_CAPTURE_FAILED"
    );
  } finally {
    if (browser) {
      if (remote) {
        await browser.disconnect().catch(() => {
        });
      } else {
        await browser.close().catch(() => {
        });
      }
    }
  }
}

// server/sitemap.ts
import * as cheerio6 from "cheerio";
var SKIP_EXTENSION_RE = /\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|gz|tar|mp4|mp3|wav|woff2?|ttf|eot|css|js|json|xml)(\?.*)?$/i;
var SITEMAP_ACCEPT = "application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8";
var SITEMAP_CONTENT_TYPES = [
  "application/xml",
  "text/xml",
  "text/plain",
  "application/rss+xml",
  "application/atom+xml",
  "application/octet-stream"
];
function normalizeHttpUrl(raw) {
  return normalizeUrlInput(raw, { stripHash: true, allowLocalhost: true });
}
function parseSitemapXml(xml, opts = {}) {
  const maxUrls = Math.max(1, Math.min(200, opts.maxUrls ?? 100));
  const $ = cheerio6.load(xml, { xmlMode: true });
  const pageUrlSet = /* @__PURE__ */ new Set();
  const childSitemapSet = /* @__PURE__ */ new Set();
  $("sitemap > loc").each((_, el) => {
    const loc = normalizeHttpUrl($(el).text());
    if (loc) childSitemapSet.add(loc);
  });
  $("url > loc").each((_, el) => {
    const loc = normalizeHttpUrl($(el).text());
    if (loc && !SKIP_EXTENSION_RE.test(loc)) {
      pageUrlSet.add(loc);
    }
  });
  if (pageUrlSet.size === 0 && childSitemapSet.size === 0) {
    $("loc").each((_, el) => {
      const loc = normalizeHttpUrl($(el).text());
      if (loc && !SKIP_EXTENSION_RE.test(loc)) {
        pageUrlSet.add(loc);
      }
    });
  }
  const allUrls = Array.from(pageUrlSet);
  const childSitemaps = Array.from(childSitemapSet);
  return {
    source: opts.source || "Uploaded Sitemap",
    urls: allUrls.slice(0, maxUrls),
    totalFound: allUrls.length,
    isIndex: childSitemaps.length > 0 && allUrls.length === 0,
    childSitemaps: childSitemaps.slice(0, 10)
  };
}
async function discoverSitemapsFromRobots(origin) {
  try {
    const robots = await safeFetchText(`${origin}/robots.txt`, {
      maxBytes: 256e3,
      timeoutMs: 6e3,
      accept: "text/plain,*/*;q=0.8",
      allowedContentTypes: ["text/plain", "application/octet-stream"]
    });
    const found = [];
    for (const line of robots.text.split(/\r?\n/)) {
      const match = /^\s*Sitemap:\s*(\S+)/i.exec(line);
      if (match?.[1]) {
        const clean = normalizeHttpUrl(match[1]);
        if (clean) found.push(clean);
      }
    }
    return Array.from(new Set(found)).slice(0, 4);
  } catch {
    return [];
  }
}
async function fetchSitemapUrls(rawUrl, maxUrls = 100) {
  const safeMax = Math.max(1, Math.min(200, maxUrls));
  const parsedInput = parseNormalizedUrl(rawUrl, { stripHash: true, allowLocalhost: true });
  if (!parsedInput) {
    throw new Error("Enter a valid sitemap URL (for example, https://example.com/sitemap.xml).");
  }
  const parsed = parsedInput.url;
  const isBareRoot = (parsed.pathname === "/" || parsed.pathname === "") && !parsed.search;
  const candidates = isBareRoot ? [
    `${parsed.origin}/sitemap.xml`,
    `${parsed.origin}/sitemap_index.xml`,
    `${parsed.origin}/wp-sitemap.xml`
  ] : [parsedInput.normalized];
  let firstFetch = null;
  let lastError;
  for (const candidateUrl of candidates) {
    try {
      const fetched = await safeFetchText(candidateUrl, {
        maxBytes: 25e5,
        timeoutMs: 1e4,
        accept: SITEMAP_ACCEPT,
        allowedContentTypes: SITEMAP_CONTENT_TYPES,
        unexpectedTypeMessage: (ct) => `Expected a sitemap XML file, but the server returned "${ct}". Upload the .xml file directly instead.`
      });
      firstFetch = fetched;
      break;
    } catch (err) {
      lastError = err;
    }
  }
  if (!firstFetch && isBareRoot) {
    const robotsSitemaps = await discoverSitemapsFromRobots(parsed.origin);
    for (const robotSitemapUrl of robotsSitemaps) {
      if (candidates.includes(robotSitemapUrl)) continue;
      try {
        const fetched = await safeFetchText(robotSitemapUrl, {
          maxBytes: 25e5,
          timeoutMs: 1e4,
          accept: SITEMAP_ACCEPT,
          allowedContentTypes: SITEMAP_CONTENT_TYPES
        });
        firstFetch = fetched;
        break;
      } catch (err) {
        lastError = err;
      }
    }
  }
  if (!firstFetch) {
    throw lastError instanceof Error ? lastError : new Error("Could not find a readable sitemap XML file at that address.");
  }
  const parsedSitemap = parseSitemapXml(firstFetch.text, {
    maxUrls: safeMax,
    source: firstFetch.finalUrl
  });
  if (!parsedSitemap.isIndex || parsedSitemap.childSitemaps.length === 0) {
    if (parsedSitemap.urls.length === 0) {
      throw new Error(
        "No page URLs (<loc>) were found inside that sitemap XML. Check the link or upload the file directly."
      );
    }
    return parsedSitemap;
  }
  const combined = /* @__PURE__ */ new Set();
  const followedChildren = parsedSitemap.childSitemaps.slice(0, 3);
  for (const childUrl of followedChildren) {
    if (combined.size >= safeMax) break;
    try {
      const childFetch = await safeFetchText(childUrl, {
        maxBytes: 2e6,
        timeoutMs: 1e4,
        accept: SITEMAP_ACCEPT,
        allowedContentTypes: SITEMAP_CONTENT_TYPES
      });
      const childParsed = parseSitemapXml(childFetch.text, { maxUrls: safeMax, source: childUrl });
      for (const u of childParsed.urls) {
        combined.add(u);
        if (combined.size >= safeMax) break;
      }
    } catch {
    }
  }
  const urls = Array.from(combined);
  if (urls.length === 0) {
    throw new Error(
      "This sitemap index referenced child sitemaps, but none returned readable page URLs."
    );
  }
  return {
    source: firstFetch.finalUrl,
    urls: urls.slice(0, safeMax),
    totalFound: urls.length,
    isIndex: true,
    childSitemaps: parsedSitemap.childSitemaps
  };
}

// server/subscriptions.ts
import crypto5 from "node:crypto";
import net4 from "node:net";
import { z as z2 } from "zod";

// server/emailTemplates.ts
function escapeHtml(raw) {
  return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function getAppBaseUrl() {
  const raw = process.env.APP_URL?.trim();
  if (!raw) {
    throw badGateway(
      "APP_URL is not configured on the server; cannot generate email action links.",
      "APP_URL_MISSING"
    );
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw badGateway("APP_URL is not a valid URL.", "APP_URL_INVALID");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw badGateway("APP_URL must use http or https.", "APP_URL_INVALID");
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}
function buildActionLinks(params) {
  const appUrl = getAppBaseUrl();
  return {
    appUrl,
    ...params.confirmToken ? {
      confirmPageUrl: `${appUrl}/?view=subscribe&action=confirm&token=${encodeURIComponent(params.confirmToken)}`
    } : {},
    unsubscribePageUrl: `${appUrl}/?view=subscribe&action=unsubscribe&token=${encodeURIComponent(params.unsubscribeToken)}`,
    oneClickUnsubscribeUrl: `${appUrl}/api/subscriptions/unsubscribe?token=${encodeURIComponent(params.unsubscribeToken)}`
  };
}
function wrapEmailLayout(params) {
  const bg = params.accentBg || "#521B29";
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:24px;background:#F3EDE2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#241016;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(params.preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#FFF9F0;border:1px solid #DDD0C2;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="background:${bg};padding:20px 24px;color:#FFF9F0;">
        <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85;">PageLens Monitoring</div>
        <h1 style="margin:6px 0 0;font-size:20px;line-height:1.3;font-weight:700;color:#FFF9F0;">${escapeHtml(params.heading)}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:14px;line-height:1.6;color:#241016;">
        ${params.bodyHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:16px 24px;background:#EAE1D3;border-top:1px solid #DDD0C2;font-size:12px;color:#5A3F47;">
        You are receiving this email because you requested PageLens monitoring alerts.
        <a href="${escapeHtml(params.unsubscribePageUrl)}" style="color:#521B29;font-weight:600;">Unsubscribe anytime</a>.
      </td>
    </tr>
  </table>
</body>
</html>`;
}
function buildConfirmEmail(params) {
  const safeUrl = escapeHtml(params.targetUrl);
  const safeConfirm = escapeHtml(params.confirmPageUrl);
  const subject = `Confirm your ${params.frequency} PageLens monitoring for ${params.targetUrl}`;
  const bodyHtml = `
    <p style="margin-top:0;">Please confirm that you want to receive <strong>${params.frequency}</strong> PageLens PDF audit reports and score-drop warnings for:</p>
    <p style="padding:10px 14px;background:#F3EDE2;border:1px solid #DDD0C2;border-radius:8px;font-family:monospace;font-size:13px;word-break:break-all;">${safeUrl}</p>
    <p style="margin:22px 0;">
      <a href="${safeConfirm}" style="display:inline-block;padding:12px 20px;background:#521B29;color:#FFF9F0;text-decoration:none;border-radius:8px;font-weight:600;">Review &amp; Confirm Subscription</a>
    </p>
    <p style="font-size:12px;color:#5A3F47;">No reports will be sent until you open this link and click Confirm. If you did not request monitoring, you can safely ignore this message.</p>
  `;
  const text = [
    `Confirm your ${params.frequency} PageLens monitoring for ${params.targetUrl}`,
    "",
    `Open this page and click Confirm to activate alerts:`,
    params.confirmPageUrl,
    "",
    `No reports will be sent until you confirm.`,
    `Unsubscribe: ${params.unsubscribePageUrl}`
  ].join("\n");
  return {
    subject,
    html: wrapEmailLayout({
      heading: "Confirm your PageLens subscription",
      preheader: `Confirm ${params.frequency} audit monitoring for ${params.targetUrl}`,
      bodyHtml,
      unsubscribePageUrl: params.unsubscribePageUrl
    }),
    text
  };
}
function buildWelcomeEmail(params) {
  const safeUrl = escapeHtml(params.targetUrl);
  const subject = `PageLens monitoring active (${params.frequency}) \u2014 ${params.targetUrl}`;
  const bodyHtml = `
    <p style="margin-top:0;">Your <strong>${params.frequency}</strong> website monitoring is now confirmed for:</p>
    <p style="padding:10px 14px;background:#F3EDE2;border:1px solid #DDD0C2;border-radius:8px;font-family:monospace;font-size:13px;word-break:break-all;">${safeUrl}</p>
    <ul style="padding-left:18px;color:#4A2530;">
      <li>Your first scheduled audit establishes your baseline score.</li>
      <li>Each ${params.frequency} run includes a full 5-pillar PDF report attached to your email.</li>
      <li>If your overall score drops by <strong>10 or more points</strong> under the same scoring version, we send an immediate warning email.</li>
    </ul>
    <p style="margin:20px 0 0;">
      <a href="${escapeHtml(params.appUrl)}" style="display:inline-block;padding:10px 18px;background:#762B3C;color:#FFF9F0;text-decoration:none;border-radius:8px;font-weight:600;">Open PageLens Workbench</a>
    </p>
  `;
  const text = [
    `PageLens ${params.frequency} monitoring is now active for ${params.targetUrl}.`,
    `Your first audit sets the baseline. Each ${params.frequency} report includes a PDF, and drops of 10+ points trigger a warning.`,
    `Open PageLens: ${params.appUrl}`,
    `Unsubscribe: ${params.unsubscribePageUrl}`
  ].join("\n");
  return {
    subject,
    html: wrapEmailLayout({
      heading: "Monitoring is now active",
      preheader: `${params.frequency} reports and score-drop alerts enabled`,
      bodyHtml,
      unsubscribePageUrl: params.unsubscribePageUrl
    }),
    text
  };
}
function buildReportEmail(params) {
  const { audit } = params;
  const target = audit.targetUrl || audit.title;
  const scoreDisplay = audit.overallScore === null ? "N/A" : `${audit.overallScore}/100 (${audit.overallGrade})`;
  const subject = `[PageLens ${params.frequency === "daily" ? "Daily" : "Weekly"}] ${target} \u2014 Score ${scoreDisplay}`;
  const pillarIds = ["uiux", "practicality", "aesthetics", "performance", "accessibility"];
  const pillarRowsHtml = pillarIds.map((id) => {
    const p = audit.pillars[id];
    const val = p.score === null ? "N/A" : `${p.score}/100 (${p.grade})`;
    return `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid #EAE1D3;font-weight:600;">${escapeHtml(p.name)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #EAE1D3;text-align:right;font-family:monospace;">${escapeHtml(val)}</td>
      </tr>`;
  }).join("");
  const deltaLine = params.isBaseline ? "Baseline scan recorded for future comparisons." : typeof params.previousScore === "number" && typeof audit.overallScore === "number" ? `Change vs previous scan: ${audit.overallScore - params.previousScore >= 0 ? "+" : ""}${audit.overallScore - params.previousScore} pts.` : "";
  const fallbackHtml = audit.commentarySource === "fallback" ? `<p style="padding:10px 12px;background:#FFF4E5;border:1px solid #E5A93C;border-radius:8px;font-size:12px;color:#6E4108;">AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.</p>` : "";
  const bodyHtml = `
    <p style="margin-top:0;">Here is your scheduled <strong>${params.frequency}</strong> audit for <strong>${escapeHtml(target)}</strong> (Rubric v${escapeHtml(audit.scoringVersion)}).</p>
    <div style="padding:14px 16px;background:#F3EDE2;border:1px solid #DDD0C2;border-radius:10px;margin:14px 0;">
      <div style="font-size:12px;color:#5A3F47;">Overall Score</div>
      <div style="font-size:26px;font-weight:700;color:#521B29;">${escapeHtml(scoreDisplay)}</div>
      ${deltaLine ? `<div style="font-size:12px;color:#4A2530;margin-top:4px;">${escapeHtml(deltaLine)}</div>` : ""}
    </div>
    ${fallbackHtml}
    <p>${escapeHtml(audit.executiveSummary)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:14px 0;font-size:13px;">
      ${pillarRowsHtml}
    </table>
    <p style="font-size:12px;color:#5A3F47;">Your full PDF report is attached to this email.</p>
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(params.appUrl)}" style="display:inline-block;padding:10px 18px;background:#521B29;color:#FFF9F0;text-decoration:none;border-radius:8px;font-weight:600;">Run Live Check in PageLens</a>
    </p>
  `;
  const text = [
    `PageLens ${params.frequency} report for ${target}`,
    `Overall Score: ${scoreDisplay} (Rubric v${audit.scoringVersion})`,
    deltaLine,
    "",
    audit.executiveSummary,
    "",
    ...pillarIds.map((id) => {
      const p = audit.pillars[id];
      return `- ${p.name}: ${p.score === null ? "N/A" : `${p.score}/100 (${p.grade})`}`;
    }),
    "",
    `Full PDF report attached.`,
    `Open PageLens: ${params.appUrl}`,
    `Unsubscribe: ${params.unsubscribePageUrl}`
  ].filter(Boolean).join("\n");
  return {
    subject,
    html: wrapEmailLayout({
      heading: `Score ${scoreDisplay} \u2014 ${audit.title || target}`,
      preheader: `${params.frequency} PageLens PDF report for ${target}`,
      bodyHtml,
      unsubscribePageUrl: params.unsubscribePageUrl
    }),
    text
  };
}
function buildScoreDropEmail(params) {
  const target = params.audit.targetUrl || params.audit.title;
  const subject = `[Score Drop Alert -${params.drop} pts] ${target} fell from ${params.previousScore} to ${params.currentScore}`;
  const topWins = (params.audit.quickWins || []).slice(0, 4);
  const winsHtml = topWins.length ? `<ul style="padding-left:18px;color:#4A2530;">${topWins.map((w) => `<li>${escapeHtml(w)}</li>`).join("")}</ul>` : "";
  const bodyHtml = `
    <p style="margin-top:0;">PageLens detected a score drop of <strong>${params.drop} points</strong> for <strong>${escapeHtml(target)}</strong> under Rubric v${escapeHtml(params.audit.scoringVersion)}:</p>
    <div style="padding:14px 16px;background:#FFF1F2;border:1px solid #FECDD3;border-radius:10px;margin:14px 0;">
      <div style="font-size:13px;color:#9F1239;font-weight:700;">Score fell ${params.previousScore} &rarr; ${params.currentScore} (-${params.drop} pts)</div>
    </div>
    ${topWins.length ? `<div style="font-weight:600;margin-bottom:6px;">Top recommended fixes:</div>${winsHtml}` : ""}
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(params.appUrl)}" style="display:inline-block;padding:10px 18px;background:#9F1239;color:#FFF9F0;text-decoration:none;border-radius:8px;font-weight:600;">Inspect Issues in PageLens</a>
    </p>
  `;
  const text = [
    `SCORE DROP ALERT: ${target}`,
    `Overall score fell ${params.drop} points (${params.previousScore} -> ${params.currentScore}) on Rubric v${params.audit.scoringVersion}.`,
    "",
    ...topWins.length ? ["Top recommendations:", ...topWins.map((w, i) => `${i + 1}. ${w}`), ""] : [],
    `Inspect in PageLens: ${params.appUrl}`,
    `Unsubscribe: ${params.unsubscribePageUrl}`
  ].join("\n");
  return {
    subject,
    html: wrapEmailLayout({
      heading: `Score Drop Warning (-${params.drop} pts)`,
      preheader: `${target} dropped from ${params.previousScore} to ${params.currentScore}`,
      bodyHtml,
      unsubscribePageUrl: params.unsubscribePageUrl,
      accentBg: "#9F1239"
    }),
    text
  };
}

// server/mailer.ts
import nodemailer from "nodemailer";
var testMailSender = null;
var cachedTransporter = null;
var cachedUser = null;
function getGmailCredentials() {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.trim();
  if (!user || !pass) {
    throw badGateway(
      "Gmail SMTP delivery is not configured (GMAIL_USER and GMAIL_APP_PASSWORD are required).",
      "MAILER_NOT_CONFIGURED"
    );
  }
  return { user, pass };
}
function getTransporter() {
  const { user, pass } = getGmailCredentials();
  if (!cachedTransporter || cachedUser !== user) {
    cachedTransporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass }
    });
    cachedUser = user;
  }
  return {
    transporter: cachedTransporter,
    fromAddress: `PageLens Monitor <${user}>`
  };
}
async function sendMail(input) {
  if (testMailSender) {
    return testMailSender(input);
  }
  const { transporter, fromAddress } = getTransporter();
  const headers = {};
  if (input.oneClickUnsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${input.oneClickUnsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  try {
    const info = await transporter.sendMail({
      from: fromAddress,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
      headers,
      attachments: input.attachments?.map((att) => ({
        filename: att.filename,
        content: att.content,
        contentType: att.contentType
      }))
    });
    return { messageId: info.messageId || "sent" };
  } catch (err) {
    const msg = scrubSensitiveErrorText(err instanceof Error ? err.message : String(err));
    throw badGateway(`Unable to deliver email (${msg}).`, "EMAIL_DELIVERY_FAILED");
  }
}

// server/reportPdf.ts
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
var INK = [36, 16, 22];
var BURGUNDY = [82, 27, 41];
var MUTED = [90, 63, 71];
var BORDER = [221, 208, 194];
var EMERALD = [5, 150, 105];
var AMBER = [180, 83, 9];
var CRIMSON = [190, 18, 60];
function scoreRgb(score) {
  if (score === null) return MUTED;
  if (score >= 78) return EMERALD;
  if (score >= 58) return AMBER;
  return CRIMSON;
}
function buildAuditReportPdfBuffer(audit, scoreDrop) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  doc.setFillColor(...BURGUNDY);
  doc.rect(0, 0, pageWidth, 42, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(255, 249, 240);
  doc.text("PAGELENS SCHEDULED MONITORING REPORT", margin, 12);
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  const titleLines = doc.splitTextToSize(audit.title || "Website Audit", 132);
  doc.text(titleLines.slice(0, 2), margin, 21);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(238, 222, 226);
  const urlLine = audit.targetUrl || `Input mode: ${audit.inputMode}`;
  doc.text(doc.splitTextToSize(urlLine, 132)[0] || "", margin, 32);
  doc.text(
    `Scanned ${new Date(audit.createdAt).toUTCString()} \xB7 Rubric v${audit.scoringVersion}`,
    margin,
    37
  );
  doc.setFillColor(...scoreRgb(audit.overallScore));
  doc.roundedRect(156, 9, 40, 24, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text(audit.overallScore === null ? "N/A" : String(audit.overallScore), 176, 21, { align: "center" });
  doc.setFontSize(8.5);
  doc.text(
    audit.overallScore === null ? "NOT SCORED" : `GRADE ${audit.overallGrade}`,
    176,
    28,
    { align: "center" }
  );
  let y = 50;
  if (scoreDrop) {
    doc.setFillColor(255, 241, 242);
    doc.setDrawColor(...CRIMSON);
    doc.roundedRect(margin, y, 182, 13, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...CRIMSON);
    doc.text(
      `SCORE DROP WARNING: Overall score fell ${scoreDrop.drop} points (${scoreDrop.previousScore} -> ${scoreDrop.currentScore}) on Rubric v${audit.scoringVersion}.`,
      margin + 4,
      y + 8
    );
    y += 18;
  }
  if (audit.commentarySource === "fallback") {
    const notice = "AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.";
    const noticeLines = doc.splitTextToSize(notice, 174);
    const boxH = Math.max(11, 5 + noticeLines.length * 4);
    doc.setFillColor(255, 249, 240);
    doc.setDrawColor(...AMBER);
    doc.roundedRect(margin, y, 182, boxH, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...AMBER);
    doc.text(noticeLines, margin + 4, y + 6);
    y += boxH + 5;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(...INK);
  doc.text(audit.verdictTitle || "Audit Summary", margin, y);
  y += 5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  const summaryLines = doc.splitTextToSize(audit.executiveSummary || "No summary provided.", 182);
  doc.text(summaryLines, margin, y);
  y += summaryLines.length * 4.5 + 5;
  const pillarOrder = ["uiux", "practicality", "aesthetics", "performance", "accessibility"];
  const pillarRows = pillarOrder.map((id) => {
    const p = audit.pillars[id];
    const failedCount = (p.checks || []).filter((c) => c.status === "fail").length;
    return [
      p.name,
      p.score === null ? "N/A" : `${p.score}/100 (${p.grade})`,
      p.source.toUpperCase(),
      failedCount === 0 ? "All applicable passed/warned" : `${failedCount} failed check(s)`
    ];
  });
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Pillar", "Score", "Source", "Check Status"]],
    body: pillarRows,
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: INK,
      lineColor: BORDER,
      lineWidth: 0.2
    },
    headStyles: {
      fillColor: BURGUNDY,
      textColor: [255, 255, 255],
      fontStyle: "bold"
    },
    alternateRowStyles: {
      fillColor: [250, 245, 238]
    }
  });
  y = (doc.lastAutoTable?.finalY ?? y + 40) + 8;
  const quickWins = (audit.quickWins || []).slice(0, 6);
  if (quickWins.length > 0) {
    if (y > 245) {
      doc.addPage();
      y = 18;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...INK);
    doc.text("Priority Recommendations", margin, y);
    y += 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    for (let i = 0; i < quickWins.length; i++) {
      const lines = doc.splitTextToSize(`${i + 1}. ${quickWins[i]}`, 180);
      if (y + lines.length * 4 > 280) {
        doc.addPage();
        y = 18;
      }
      doc.text(lines, margin, y);
      y += lines.length * 4 + 1.5;
    }
  }
  return Buffer.from(doc.output("arraybuffer"));
}

// server/subscriptions.ts
var DAILY_EMAIL_QUOTA_CAP = 445;
var SCORE_DROP_THRESHOLD = 10;
var CRON_TIME_BUDGET_MS = 21e3;
var CRON_BATCH_LIMIT = 4;
var CRON_MAX_CONTINUATION_HOPS = 15;
var subscribeRequestSchema = z2.object({
  email: z2.string().trim().email("Enter a valid email address.").max(254),
  url: z2.preprocess(
    (val) => {
      if (typeof val !== "string") return val;
      const trimmed = val.trim();
      if (!trimmed) return "";
      return normalizeUrlInput(trimmed, { stripHash: true, allowLocalhost: false }) ?? trimmed;
    },
    z2.string().trim().min(3, "Enter a public website URL to monitor.").max(2048).refine(
      (val) => {
        const norm = normalizeUrlInput(val, { stripHash: true, allowLocalhost: false });
        if (!norm) return false;
        try {
          const bareHost = new URL(norm).hostname.replace(/^\[|\]$/g, "").toLowerCase();
          if (bareHost === "localhost" || bareHost.endsWith(".localhost")) return false;
          if (net4.isIP(bareHost) !== 0 && isBlockedIp(bareHost)) return false;
          return true;
        } catch {
          return false;
        }
      },
      { message: "Must be a valid public http or https URL." }
    )
  ),
  frequency: z2.enum(["daily", "weekly"]).default("weekly")
}).strict();
var tokenActionSchema = z2.object({
  token: z2.string().trim().min(16, "Invalid or missing verification token.").max(256)
}).strict();
function requireSupabaseConfig() {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !key) {
    throw new AppHttpError(
      503,
      "Email monitoring requires Supabase to be configured (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).",
      "SUPABASE_REQUIRED"
    );
  }
  const candidate = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  let origin;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("bad protocol");
    }
    origin = parsed.origin;
  } catch {
    throw new AppHttpError(503, "SUPABASE_URL is invalid.", "SUPABASE_REQUIRED");
  }
  return { url: origin, key };
}
async function supabaseRest(pathAndQuery, init = {}) {
  const cfg = requireSupabaseConfig();
  const isOpaqueSecretKey = cfg.key.startsWith("sb_secret_");
  const authHeaders = isOpaqueSecretKey ? { apikey: cfg.key } : { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` };
  const cleanPath = pathAndQuery.replace(/^\/+/, "");
  const res = await fetch(`${cfg.url}/rest/v1/${cleanPath}`, {
    ...init,
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...init.headers ?? {}
    }
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw badGateway(
      `Subscription database error (${res.status}): ${scrubSensitiveErrorText(body).slice(0, 160)}`,
      "SUPABASE_ERROR"
    );
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : void 0;
  return { data, headers: res.headers };
}
function generateOpaqueToken() {
  return crypto5.randomBytes(32).toString("hex");
}
function getPeriodKey(date, frequency) {
  const utcYear = date.getUTCFullYear();
  const utcMonth = String(date.getUTCMonth() + 1).padStart(2, "0");
  const utcDay = String(date.getUTCDate()).padStart(2, "0");
  if (frequency === "daily") {
    return `daily:${utcYear}-${utcMonth}-${utcDay}`;
  }
  const target = new Date(Date.UTC(utcYear, date.getUTCMonth(), date.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((target.getTime() - yearStart.getTime()) / 864e5 + 1) / 7);
  return `weekly:${target.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}
function computeNextRunAt(fromDate, frequency) {
  const next = new Date(
    Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), fromDate.getUTCDate(), 0, 0, 0, 0)
  );
  next.setUTCDate(next.getUTCDate() + (frequency === "daily" ? 1 : 7));
  return next.toISOString();
}
function evaluateScoreDrop(params) {
  const { previousScore, previousScoringVersion, currentScore, currentScoringVersion } = params;
  if (typeof previousScore !== "number" || typeof currentScore !== "number" || !previousScoringVersion || previousScoringVersion !== currentScoringVersion) {
    return { shouldWarn: false };
  }
  const drop = previousScore - currentScore;
  if (drop >= SCORE_DROP_THRESHOLD) {
    return {
      shouldWarn: true,
      previousScore,
      currentScore,
      drop
    };
  }
  return { shouldWarn: false };
}
async function countSentEmailsLast24Hours(now = /* @__PURE__ */ new Date()) {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1e3).toISOString();
  const { data, headers } = await supabaseRest(
    `email_delivery_logs?select=id&status=eq.sent&sent_at=gte.${encodeURIComponent(cutoff)}`,
    {
      method: "GET",
      headers: {
        Prefer: "count=exact",
        Range: "0-0"
      }
    }
  );
  const contentRange = headers.get("content-range");
  if (contentRange) {
    const match = /\/(\d+)$/.exec(contentRange.trim());
    if (match) {
      return Number(match[1]);
    }
  }
  return Array.isArray(data) ? data.length : 0;
}
async function recordEmailDelivery(params) {
  await supabaseRest("email_delivery_logs", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      id: crypto5.randomUUID(),
      subscription_id: params.subscriptionId,
      recipient_email: params.recipientEmail,
      email_type: params.emailType,
      period_key: params.periodKey ?? null,
      status: params.status ?? "sent",
      sent_at: (/* @__PURE__ */ new Date()).toISOString()
    })
  });
}
async function hasSentReportForPeriod(subscriptionId, periodKey) {
  const { data } = await supabaseRest(
    `email_delivery_logs?select=id&subscription_id=eq.${encodeURIComponent(subscriptionId)}&email_type=eq.report&period_key=eq.${encodeURIComponent(periodKey)}&status=eq.sent&limit=1`,
    { method: "GET" }
  );
  return Array.isArray(data) && data.length > 0;
}
async function createOrRenewSubscription(rawInput) {
  const parsed = parseOrThrow(subscribeRequestSchema, rawInput);
  const email = parsed.email.toLowerCase();
  const targetUrl = parsed.url;
  const normalizedUrl = normalizeAuditHistoryKey(targetUrl) || targetUrl.toLowerCase();
  const sentLast24h = await countSentEmailsLast24Hours();
  if (sentLast24h >= DAILY_EMAIL_QUOTA_CAP) {
    throw new AppHttpError(
      429,
      "Daily email quota reached. Please try again in a few hours.",
      "EMAIL_QUOTA_REACHED"
    );
  }
  getAppBaseUrl();
  const { data: existingRows } = await supabaseRest(
    `email_subscriptions?select=*&email=eq.${encodeURIComponent(email)}&normalized_url=eq.${encodeURIComponent(normalizedUrl)}&limit=1`,
    { method: "GET" }
  );
  const existing = Array.isArray(existingRows) ? existingRows[0] : void 0;
  const confirmToken = generateOpaqueToken();
  const unsubscribeToken = existing?.unsubscribe_token || generateOpaqueToken();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  let subId;
  if (existing) {
    subId = existing.id;
    await supabaseRest(
      `email_subscriptions?id=eq.${encodeURIComponent(existing.id)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          target_url: targetUrl,
          frequency: parsed.frequency,
          status: "pending",
          confirm_token: confirmToken,
          unsubscribe_token: unsubscribeToken,
          unsubscribed_at: null,
          processing_until: null,
          updated_at: nowIso
        })
      }
    );
  } else {
    subId = crypto5.randomUUID();
    await supabaseRest("email_subscriptions", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        id: subId,
        email,
        target_url: targetUrl,
        normalized_url: normalizedUrl,
        frequency: parsed.frequency,
        status: "pending",
        confirm_token: confirmToken,
        unsubscribe_token: unsubscribeToken,
        created_at: nowIso,
        updated_at: nowIso
      })
    });
  }
  const links = buildActionLinks({
    confirmToken,
    unsubscribeToken
  });
  const mail = buildConfirmEmail({
    targetUrl,
    frequency: parsed.frequency,
    confirmPageUrl: links.confirmPageUrl,
    unsubscribePageUrl: links.unsubscribePageUrl
  });
  await sendMail({
    to: email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl
  });
  await recordEmailDelivery({
    subscriptionId: subId,
    recipientEmail: email,
    emailType: "confirm"
  });
  return {
    status: "pending_confirmation",
    email,
    targetUrl,
    frequency: parsed.frequency,
    message: "Confirmation email sent. Open the link in your inbox and click Confirm to start monitoring."
  };
}
async function confirmSubscriptionByToken(rawInput) {
  const { token } = parseOrThrow(tokenActionSchema, rawInput);
  const { data: rows } = await supabaseRest(
    `email_subscriptions?select=*&confirm_token=eq.${encodeURIComponent(token)}&limit=1`,
    { method: "GET" }
  );
  const sub = Array.isArray(rows) ? rows[0] : void 0;
  if (!sub) {
    throw notFound("Confirmation link is invalid, expired, or already used.", "INVALID_CONFIRM_TOKEN");
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  await supabaseRest(
    `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        status: "active",
        confirm_token: null,
        confirmed_at: nowIso,
        next_run_at: sub.next_run_at || nowIso,
        processing_until: null,
        updated_at: nowIso
      })
    }
  );
  let welcomeSent = false;
  const sentLast24h = await countSentEmailsLast24Hours();
  if (sentLast24h < DAILY_EMAIL_QUOTA_CAP) {
    const links = buildActionLinks({ unsubscribeToken: sub.unsubscribe_token });
    const mail = buildWelcomeEmail({
      targetUrl: sub.target_url,
      frequency: sub.frequency,
      appUrl: links.appUrl,
      unsubscribePageUrl: links.unsubscribePageUrl
    });
    await sendMail({
      to: sub.email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl
    });
    await recordEmailDelivery({
      subscriptionId: sub.id,
      recipientEmail: sub.email,
      emailType: "welcome"
    });
    welcomeSent = true;
  }
  return {
    status: "active",
    targetUrl: sub.target_url,
    frequency: sub.frequency,
    welcomeSent
  };
}
async function unsubscribeByToken(rawInput) {
  const { token } = parseOrThrow(tokenActionSchema, rawInput);
  const { data: rows } = await supabaseRest(
    `email_subscriptions?select=*&unsubscribe_token=eq.${encodeURIComponent(token)}&limit=1`,
    { method: "GET" }
  );
  const sub = Array.isArray(rows) ? rows[0] : void 0;
  if (!sub) {
    throw notFound("Unsubscribe token is invalid.", "INVALID_UNSUBSCRIBE_TOKEN");
  }
  if (sub.status !== "unsubscribed") {
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    await supabaseRest(
      `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          status: "unsubscribed",
          confirm_token: null,
          unsubscribed_at: nowIso,
          next_run_at: null,
          processing_until: null,
          updated_at: nowIso
        })
      }
    );
  }
  return {
    status: "unsubscribed",
    targetUrl: sub.target_url
  };
}
function assertValidCronSecret(authHeader) {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) {
    throw unauthorized("CRON_SECRET is not configured.", "CRON_SECRET_MISSING");
  }
  const match = /^Bearer\s+(.+)$/i.exec((authHeader || "").trim());
  const provided = match ? match[1].trim() : "";
  if (!provided) {
    throw unauthorized("Missing Authorization Bearer token.", "UNAUTHORIZED_CRON");
  }
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length || !crypto5.timingSafeEqual(expectedBuf, providedBuf)) {
    throw unauthorized("Invalid cron authorization token.", "UNAUTHORIZED_CRON");
  }
}
async function runScheduledReportsCron(opts = {}) {
  const startedAt = Date.now();
  const hop = Math.max(0, opts.hop ?? 0);
  const now = opts.now ?? /* @__PURE__ */ new Date();
  const appUrl = getAppBaseUrl();
  const gradeUrl = opts.gradeUrlFn ?? (async (targetUrl) => executeGradePipeline({ mode: "url", url: targetUrl }, null));
  let sentLast24h = await countSentEmailsLast24Hours(now);
  let processed = 0;
  let reportsSent = 0;
  let warningsSent = 0;
  let skippedDuplicate = 0;
  let queuedByQuota = 0;
  let errors = 0;
  let hasMore = false;
  let continuationDispatched = false;
  const auditCache = /* @__PURE__ */ new Map();
  while (Date.now() - startedAt < CRON_TIME_BUDGET_MS) {
    if (sentLast24h >= DAILY_EMAIL_QUOTA_CAP) {
      queuedByQuota += 1;
      break;
    }
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const { data: dueRows } = await supabaseRest(
      `email_subscriptions?select=*&status=eq.active&next_run_at=lte.${encodeURIComponent(nowIso)}&or=(processing_until.is.null,processing_until.lt.${encodeURIComponent(nowIso)})&order=next_run_at.asc&limit=${CRON_BATCH_LIMIT}`,
      { method: "GET" }
    );
    if (!Array.isArray(dueRows) || dueRows.length === 0) {
      hasMore = false;
      break;
    }
    for (const sub of dueRows) {
      if (Date.now() - startedAt >= CRON_TIME_BUDGET_MS) {
        hasMore = true;
        break;
      }
      if (sentLast24h >= DAILY_EMAIL_QUOTA_CAP) {
        queuedByQuota += 1;
        hasMore = true;
        break;
      }
      const lockUntil = new Date(Date.now() + 9e4).toISOString();
      await supabaseRest(
        `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ processing_until: lockUntil })
        }
      );
      processed += 1;
      const periodKey = getPeriodKey(now, sub.frequency);
      const nextRunAt = computeNextRunAt(now, sub.frequency);
      try {
        const alreadySent = sub.last_sent_period === periodKey || await hasSentReportForPeriod(sub.id, periodKey);
        if (alreadySent) {
          skippedDuplicate += 1;
          await supabaseRest(
            `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
            {
              method: "PATCH",
              headers: { Prefer: "return=minimal" },
              body: JSON.stringify({
                next_run_at: nextRunAt,
                processing_until: null,
                updated_at: (/* @__PURE__ */ new Date()).toISOString()
              })
            }
          );
          continue;
        }
        let audit = auditCache.get(sub.normalized_url);
        if (!audit) {
          audit = await gradeUrl(sub.target_url);
          auditCache.set(sub.normalized_url, audit);
        }
        const isBaseline = sub.baseline_score === null || sub.last_score === null;
        const dropEval = evaluateScoreDrop({
          previousScore: sub.last_score,
          previousScoringVersion: sub.last_scoring_version,
          currentScore: audit.overallScore,
          currentScoringVersion: audit.scoringVersion
        });
        const links = buildActionLinks({ unsubscribeToken: sub.unsubscribe_token });
        const pdfBuffer = buildAuditReportPdfBuffer(
          audit,
          dropEval.shouldWarn ? {
            previousScore: dropEval.previousScore,
            currentScore: dropEval.currentScore,
            drop: dropEval.drop
          } : void 0
        );
        const reportMail = buildReportEmail({
          audit,
          frequency: sub.frequency,
          isBaseline,
          previousScore: sub.last_scoring_version === audit.scoringVersion ? sub.last_score : null,
          appUrl,
          unsubscribePageUrl: links.unsubscribePageUrl
        });
        await sendMail({
          to: sub.email,
          subject: reportMail.subject,
          html: reportMail.html,
          text: reportMail.text,
          oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl,
          attachments: [
            {
              filename: `pagelens-report-${periodKey.replace(":", "-")}.pdf`,
              content: pdfBuffer,
              contentType: "application/pdf"
            }
          ]
        });
        await recordEmailDelivery({
          subscriptionId: sub.id,
          recipientEmail: sub.email,
          emailType: "report",
          periodKey
        });
        sentLast24h += 1;
        reportsSent += 1;
        if (dropEval.shouldWarn && sentLast24h < DAILY_EMAIL_QUOTA_CAP) {
          const dropMail = buildScoreDropEmail({
            audit,
            previousScore: dropEval.previousScore,
            currentScore: dropEval.currentScore,
            drop: dropEval.drop,
            appUrl,
            unsubscribePageUrl: links.unsubscribePageUrl
          });
          await sendMail({
            to: sub.email,
            subject: dropMail.subject,
            html: dropMail.html,
            text: dropMail.text,
            oneClickUnsubscribeUrl: links.oneClickUnsubscribeUrl
          });
          await recordEmailDelivery({
            subscriptionId: sub.id,
            recipientEmail: sub.email,
            emailType: "score_drop",
            periodKey
          });
          sentLast24h += 1;
          warningsSent += 1;
        }
        const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        await supabaseRest(
          `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
          {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({
              baseline_score: isBaseline ? audit.overallScore : sub.baseline_score,
              baseline_scoring_version: isBaseline ? audit.scoringVersion : sub.baseline_scoring_version,
              last_score: audit.overallScore,
              last_scoring_version: audit.scoringVersion,
              last_run_at: updatedAt,
              last_sent_period: periodKey,
              next_run_at: nextRunAt,
              processing_until: null,
              updated_at: updatedAt
            })
          }
        );
      } catch (err) {
        errors += 1;
        const code = err instanceof AppHttpError ? err.code : "CRON_ITEM_ERROR";
        console.warn(
          `[cron/reports] Subscription ${sub.id} failed (${code}):`,
          scrubSensitiveErrorText(err instanceof Error ? err.message : String(err))
        );
        const advanceOnUnscorable = err instanceof AppHttpError && (err.code === "NEEDS_RENDERING" || err.code === "INSUFFICIENT_CONTENT");
        await supabaseRest(
          `email_subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
          {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({
              ...advanceOnUnscorable ? { next_run_at: nextRunAt } : {},
              processing_until: null,
              updated_at: (/* @__PURE__ */ new Date()).toISOString()
            })
          }
        ).catch(() => {
        });
      }
    }
    if (hasMore) {
      break;
    }
  }
  if (hasMore && sentLast24h < DAILY_EMAIL_QUOTA_CAP && hop < CRON_MAX_CONTINUATION_HOPS) {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (cronSecret) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 1500);
      try {
        await fetch(`${appUrl}/api/cron/reports?hop=${hop + 1}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cronSecret}`,
            "Content-Type": "application/json"
          },
          signal: controller.signal
        });
        continuationDispatched = true;
      } catch {
        continuationDispatched = true;
      } finally {
        clearTimeout(t);
      }
    }
  }
  return {
    processed,
    reportsSent,
    warningsSent,
    skippedDuplicate,
    queuedByQuota,
    errors,
    hasMore,
    continuationDispatched,
    sentLast24h
  };
}

// server/vercelEntry.ts
var MAX_BODY_BYTES = 4 * 1024 * 1024;
function sendJson(res, statusCode, body) {
  const statusFn = res.status;
  const jsonFn = res.json;
  if (typeof statusFn === "function" && typeof jsonFn === "function") {
    const next = statusFn.call(res, statusCode);
    if (typeof next.json === "function") {
      next.json(body);
      return;
    }
  }
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(payload);
}
function sendBuffer(res, statusCode, buffer) {
  const statusFn = res.status;
  const sendFn = res.send;
  if (typeof statusFn === "function" && typeof sendFn === "function") {
    const next = statusFn.call(res, statusCode);
    if (typeof next.send === "function") {
      next.send(buffer);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(buffer);
}
function endEmpty(res, statusCode) {
  if (typeof res.status === "function") {
    res.status(statusCode).end();
    return;
  }
  res.statusCode = statusCode;
  res.end();
}
function readHeader2(req, name) {
  const val = req.headers[name];
  if (typeof val === "string") return val;
  if (Array.isArray(val)) return val[0];
  return void 0;
}
function getQueryParam(req, urlParams, key) {
  const raw = req.query?.[key];
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0];
  const fromUrl = urlParams.get(key);
  return fromUrl === null ? void 0 : fromUrl;
}
function resolveApiRoute(req) {
  const rawUrl = req.url || "/";
  const qIdx = rawUrl.indexOf("?");
  const rawPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  const urlParams = new URLSearchParams(qIdx >= 0 ? rawUrl.slice(qIdx + 1) : "");
  const rewriteRoute = req.query?.__route ?? urlParams.get("__route");
  if (rewriteRoute) {
    const joined = Array.isArray(rewriteRoute) ? rewriteRoute.join("/") : rewriteRoute;
    const normalized = `/api/${joined.replace(/^\/+/, "").replace(/\/+$/, "")}`;
    return { pathname: normalized === "/api/" ? "/api" : normalized, urlParams };
  }
  const matchedPath = readHeader2(req, "x-matched-path");
  if (matchedPath && matchedPath.startsWith("/api/") && !matchedPath.startsWith("/api/index")) {
    return { pathname: matchedPath.replace(/\/+$/, "") || "/api", urlParams };
  }
  return { pathname: rawPath.replace(/\/+$/, "") || "/", urlParams };
}
async function readJsonBody(req) {
  if (req.body !== void 0 && req.body !== null) {
    if (typeof req.body === "string") {
      try {
        const parsed = JSON.parse(req.body || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch {
        throw badRequest("Request body must be valid JSON.", "INVALID_JSON");
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        const parsed = JSON.parse(req.body.toString("utf8") || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch {
        throw badRequest("Request body must be valid JSON.", "INVALID_JSON");
      }
    }
    if (typeof req.body === "object") {
      return req.body;
    }
  }
  if (req.readableEnded) {
    return {};
  }
  const chunks = [];
  let totalBytes = 0;
  await new Promise((resolve, reject) => {
    req.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(badRequest("Request body exceeds the 4 MB limit.", "PAYLOAD_TOO_LARGE"));
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => resolve());
    req.on("error", (err) => reject(err));
  });
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw badRequest("Request body must be valid JSON.", "INVALID_JSON");
  }
}
async function handler(req, res) {
  applySecurityHeaders(res, { isApi: true, isHttps: isHttpsRequest(req) });
  applyCorsHeaders(req, res, { allowMethods: "GET, POST, DELETE, OPTIONS" });
  const method = (req.method || "GET").toUpperCase();
  if (method === "OPTIONS") {
    endEmpty(res, 204);
    return;
  }
  const { pathname, urlParams } = resolveApiRoute(req);
  try {
    if (pathname === "/api/health") {
      sendJson(res, 200, {
        ok: true,
        service: "PageLens API",
        scoringVersion: SCORING_VERSION,
        runtime: process.env.VERCEL === "1" ? "vercel" : "node",
        hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
        hasPageSpeedKey: Boolean(process.env.PAGESPEED_API_KEY?.trim()),
        storageBackend: getStorageBackendName()
      });
      return;
    }
    if (pathname === "/api/auth/session") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed. Use GET /api/auth/session.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const status = await getAuthStatus(req);
      sendJson(res, 200, status);
      return;
    }
    if (pathname === "/api/auth/setup") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/auth/setup.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      await enforceRateLimit("auth", clientIp, "setup");
      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(authSetupSchema, rawBody);
      const { token, session } = await setupInitialOrgAdmin(parsed);
      sendJson(res, 201, {
        token,
        session: {
          email: session.email,
          orgId: session.orgId,
          role: session.role,
          expiresAt: new Date(session.exp * 1e3).toISOString()
        }
      });
      return;
    }
    if (pathname === "/api/auth/login") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/auth/login.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      await enforceRateLimit("auth", clientIp, "login");
      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(authLoginSchema, rawBody);
      const { token, session } = await loginWithCredentials(parsed);
      sendJson(res, 200, {
        token,
        session: {
          email: session.email,
          orgId: session.orgId,
          role: session.role,
          expiresAt: new Date(session.exp * 1e3).toISOString()
        }
      });
      return;
    }
    if (pathname === "/api/auth/logout") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/auth/logout.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const session = await getSessionFromRequest(req);
      if (session) {
        revokeSession(session);
        await recordAuditEvent({
          orgId: session.orgId,
          actor: session.email,
          action: "auth.logout"
        });
      }
      sendJson(res, 200, { ok: true });
      return;
    }
    if (pathname === "/api/auth/register") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/auth/register.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const admin = await requireAdminSession(req);
      await enforceRateLimit("admin", clientIp, `org:${admin.orgId}`);
      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(authRegisterSchema, rawBody);
      const created = await registerOrgMember(admin, parsed);
      sendJson(res, 201, { member: created });
      return;
    }
    if (pathname === "/api/grade") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/grade.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit("grade", clientIp, session ? `org:${session.orgId}` : "anon");
      res.setHeader("X-RateLimit-Limit", String(rl.limit));
      res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
      const rawBody = await readJsonBody(req);
      const audit = await executeGradePipeline(rawBody, session);
      sendJson(res, 200, audit);
      return;
    }
    if (pathname === "/api/render") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/render.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit("render", clientIp, session ? `org:${session.orgId}` : "anon");
      res.setHeader("X-RateLimit-Limit", String(rl.limit));
      res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(renderRequestSchema, rawBody);
      const rendered = await renderPageWithBrowser(parsed.url);
      sendJson(res, 200, rendered);
      return;
    }
    if (pathname === "/api/screenshots") {
      if (method !== "POST") {
        sendJson(res, 405, {
          error: "Method not allowed. Use POST /api/screenshots.",
          code: "METHOD_NOT_ALLOWED"
        });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit(
        "screenshots",
        clientIp,
        session ? `org:${session.orgId}` : "anon"
      );
      res.setHeader("X-RateLimit-Limit", String(rl.limit));
      res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
      const rawBody = await readJsonBody(req);
      const parsed = parseOrThrow(screenshotRequestSchema, rawBody);
      const result = await captureWebsiteScreenshots({
        url: parsed.url,
        viewports: parsed.viewports,
        format: parsed.format,
        includeGeminiSummary: parsed.includeGeminiSummary
      });
      sendJson(res, 200, result);
      return;
    }
    if (pathname === "/api/plagiarism") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/plagiarism.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit("plagiarism", clientIp, session ? `org:${session.orgId}` : "anon");
      res.setHeader("X-RateLimit-Limit", String(rl.limit));
      res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
      const rawBody = await readJsonBody(req);
      const report = await executePlagiarismPipeline(rawBody, session);
      sendJson(res, 200, report);
      return;
    }
    if (pathname === "/api/sitemap") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/sitemap.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit("sitemap", clientIp);
      res.setHeader("X-RateLimit-Limit", String(rl.limit));
      res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
      const rawBody = await readJsonBody(req);
      const body = parseOrThrow(sitemapRequestSchema, rawBody);
      const maxUrls = body.maxUrls ?? body.limit ?? 100;
      if (body.xml && body.xml.trim().length > 0) {
        const result2 = parseSitemapXml(body.xml, {
          maxUrls,
          source: body.source || "Uploaded Sitemap"
        });
        sendJson(res, 200, result2);
        return;
      }
      const result = await fetchSitemapUrls(body.url || "", maxUrls);
      sendJson(res, 200, result);
      return;
    }
    if (pathname === "/api/competitors") {
      if (method !== "POST") {
        sendJson(res, 405, {
          error: "Method not allowed. Use POST /api/competitors.",
          code: "METHOD_NOT_ALLOWED"
        });
        return;
      }
      const session = await getSessionFromRequest(req);
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit("competitors", clientIp, session ? `org:${session.orgId}` : "anon");
      res.setHeader("X-RateLimit-Limit", String(rl.limit));
      res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
      const rawBody = await readJsonBody(req);
      const body = parseOrThrow(competitorsRequestSchema, rawBody);
      const result = await findCompetitorsForUrl(body);
      sendJson(res, 200, result);
      return;
    }
    if (pathname === "/api/history") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed. Use GET /api/history.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const session = await requireAuthSession(req);
      const query = parseOrThrow(historyQuerySchema, {
        limit: getQueryParam(req, urlParams, "limit"),
        type: getQueryParam(req, urlParams, "type"),
        url: getQueryParam(req, urlParams, "url")
      });
      const result = await listAuditHistory({
        orgId: session.orgId,
        limit: query.limit,
        type: query.type,
        url: query.url || void 0
      });
      sendJson(res, 200, { ...result, orgId: session.orgId });
      return;
    }
    if (pathname === "/api/trends") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed. Use GET /api/trends.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const session = await requireAuthSession(req);
      const query = parseOrThrow(trendsQuerySchema, {
        url: getQueryParam(req, urlParams, "url"),
        scoringVersion: getQueryParam(req, urlParams, "scoringVersion")
      });
      const trends = await getTrendsForUrl(
        query.url,
        session.orgId,
        query.scoringVersion || SCORING_VERSION
      );
      sendJson(res, 200, trends);
      return;
    }
    if (pathname === "/api/retention") {
      if (method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed. Use POST /api/retention.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const session = await requireAdminSession(req);
      const rawBody = await readJsonBody(req);
      const body = parseOrThrow(retentionRequestSchema, rawBody);
      const result = await purgeExpiredAudits(session.orgId, body.retentionDays);
      await recordAuditEvent({
        orgId: session.orgId,
        actor: session.email,
        action: "retention.purge",
        metadata: {
          deletedCount: result.deletedCount,
          retentionDays: result.retentionDays
        }
      });
      sendJson(res, 200, result);
      return;
    }
    if (pathname === "/api/audit-log") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed. Use GET /api/audit-log.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const session = await requireAuthSession(req);
      const query = parseOrThrow(auditLogQuerySchema, {
        limit: getQueryParam(req, urlParams, "limit")
      });
      const result = await listAuditLogs(session.orgId, query.limit);
      sendJson(res, 200, { ...result, orgId: session.orgId });
      return;
    }
    if (pathname === "/api/extension/zip") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed. Use GET /api/extension/zip.", code: "METHOD_NOT_ALLOWED" });
        return;
      }
      const storeParam = getQueryParam(req, urlParams, "store");
      const storeOnly = storeParam === "1" || storeParam === "true";
      const envAppUrl = process.env.APP_URL?.trim();
      const proto = readHeader2(req, "x-forwarded-proto")?.split(",")[0] || "https";
      const host = readHeader2(req, "x-forwarded-host") || readHeader2(req, "host") || "localhost:3000";
      const derivedOrigin = envAppUrl && /^https?:\/\//i.test(envAppUrl) ? envAppUrl : `${proto}://${host}`;
      const zipBuffer = await buildExtensionZipBuffer(derivedOrigin, storeOnly);
      const filename = storeOnly ? "pagelens-webstore.zip" : "pagelens-extension.zip";
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Content-Length", String(zipBuffer.length));
      sendBuffer(res, 200, zipBuffer);
      return;
    }
    if (pathname === "/api/subscriptions") {
      if (method !== "POST") {
        sendJson(res, 405, {
          error: "Method not allowed. Use POST /api/subscriptions.",
          code: "METHOD_NOT_ALLOWED"
        });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      const rl = await enforceRateLimit("auth", clientIp, "subscribe");
      res.setHeader("X-RateLimit-Limit", String(rl.limit));
      res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
      const rawBody = await readJsonBody(req);
      const result = await createOrRenewSubscription(rawBody);
      sendJson(res, 201, result);
      return;
    }
    if (pathname === "/api/subscriptions/confirm") {
      if (method !== "POST") {
        sendJson(res, 405, {
          error: "Method not allowed. Use POST /api/subscriptions/confirm.",
          code: "METHOD_NOT_ALLOWED"
        });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      await enforceRateLimit("auth", clientIp, "subscribe-confirm");
      const rawBody = await readJsonBody(req);
      const result = await confirmSubscriptionByToken(rawBody);
      sendJson(res, 200, result);
      return;
    }
    if (pathname === "/api/subscriptions/unsubscribe") {
      if (method === "GET") {
        const token = getQueryParam(req, urlParams, "token") || "";
        const target = token ? `/?view=subscribe&action=unsubscribe&token=${encodeURIComponent(token)}` : "/?view=subscribe";
        res.statusCode = 302;
        res.setHeader("Location", target);
        res.end();
        return;
      }
      if (method !== "POST") {
        sendJson(res, 405, {
          error: "Method not allowed. Use POST /api/subscriptions/unsubscribe.",
          code: "METHOD_NOT_ALLOWED"
        });
        return;
      }
      const clientIp = extractClientIp(req.headers, req.socket?.remoteAddress);
      await enforceRateLimit("auth", clientIp, "subscribe-unsub");
      const queryToken = getQueryParam(req, urlParams, "token");
      const payload = queryToken ? { token: queryToken } : await readJsonBody(req);
      const result = await unsubscribeByToken(payload);
      sendJson(res, 200, result);
      return;
    }
    if (pathname === "/api/cron/reports") {
      if (method !== "GET" && method !== "POST") {
        sendJson(res, 405, {
          error: "Method not allowed. Use GET or POST /api/cron/reports.",
          code: "METHOD_NOT_ALLOWED"
        });
        return;
      }
      assertValidCronSecret(readHeader2(req, "authorization"));
      const hopParam = getQueryParam(req, urlParams, "hop");
      const hopRaw = hopParam ? Number(hopParam) : 0;
      const hop = Number.isFinite(hopRaw) && hopRaw >= 0 ? Math.floor(hopRaw) : 0;
      const summary = await runScheduledReportsCron({ hop });
      sendJson(res, 200, summary);
      return;
    }
    sendJson(res, 404, {
      error: `API endpoint not found: ${method} ${pathname}`,
      code: "NOT_FOUND"
    });
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === "number") {
      res.setHeader("Retry-After", String(body.retryAfterSeconds));
    }
    console.error(`[${method} ${pathname}] ${statusCode}:`, body.error);
    sendJson(res, statusCode, body);
  }
}
export {
  handler as default
};
