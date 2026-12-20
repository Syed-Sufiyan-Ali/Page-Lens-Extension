// server.ts
import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

// src/types/audit.ts
var SCORING_VERSION = "2.0.0";
function scoreToGrade(score) {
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
  const title = $("title").first().text().trim() || fallbackTitle;
  const metaDescription = $('meta[name="description"]').attr("content")?.trim() || "";
  const lang = $("html").attr("lang")?.trim() || "";
  const hasViewport = $('meta[name="viewport"]').length > 0;
  const hasCanonical = $('link[rel="canonical"]').length > 0;
  const hasOpenGraph = $('meta[property="og:title"]').length > 0 || $('meta[property="og:description"]').length > 0;
  const domNodes = $("*").length;
  let maxDomDepth = 0;
  $("*").each((_, el) => {
    const depth = $(el).parents().length;
    if (depth > maxDomDepth) maxDomDepth = depth;
  });
  const scripts = $("script");
  const scriptCount = scripts.length;
  const externalScripts = scripts.filter((_, el) => Boolean($(el).attr("src"))).length;
  const stylesheetCount = $('link[rel="stylesheet"]').length;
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
    return type !== "hidden" && type !== "submit" && type !== "button" && type !== "reset";
  });
  const formInputs = inputs.length;
  let inputsMissingLabel = 0;
  inputs.each((_, el) => {
    const $el = $(el);
    const id = $el.attr("id");
    const ariaLabel = $el.attr("aria-label") || $el.attr("aria-labelledby");
    const hasWrappingLabel = $el.closest("label").length > 0;
    const hasForLabel = id ? $(`label[for="${id.replace(/"/g, '\\"')}"]`).length > 0 : false;
    if (!ariaLabel && !hasWrappingLabel && !hasForLabel) {
      inputsMissingLabel++;
    }
  });
  const links = $("a");
  const buttons = $("button");
  let emptyInteractiveCount = 0;
  links.each((_, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = ($el.attr("aria-label") || $el.attr("title") || "").trim();
    const imgAlt = $el.find("img[alt]").attr("alt")?.trim() || "";
    if (!txt && !aria && !imgAlt) emptyInteractiveCount++;
  });
  buttons.each((_, el) => {
    const $el = $(el);
    const txt = $el.text().trim();
    const aria = ($el.attr("aria-label") || $el.attr("title") || "").trim();
    if (!txt && !aria) emptyInteractiveCount++;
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
  const isSpaShell = textStats.wordCount < 15 && /<(?:div|main)[^>]+id=["'](?:root|app|__next|__nuxt)["']/i.test(html);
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
import axe from "axe-core";
import { JSDOM } from "jsdom";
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
async function runAxeOnHtml(html, opts = {}) {
  const dom = new JSDOM(html, {
    pretendToBeVisual: true,
    runScripts: "outside-only"
  });
  try {
    const { window } = dom;
    const config = {
      resultTypes: ["violations"],
      rules: {
        // JSDOM does not compute real CSS paint contrast accurately; only enable when explicitly requested.
        "color-contrast": { enabled: Boolean(opts.includeColorContrast) }
      }
    };
    const context = window.document.documentElement;
    const results = await axe.run(context, config);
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
      "[axe-core] Audit skipped due to DOM parsing issue:",
      err instanceof Error ? err.message : String(err)
    );
    return [];
  } finally {
    dom.window.close();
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
var PILLAR_IDS = [
  "uiux",
  "practicality",
  "aesthetics",
  "performance",
  "accessibility"
];
function normalizeAuditUrl(rawUrl) {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    parsed.hash = "";
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.protocol}//${host}${pathname}${parsed.search}`;
  } catch {
    return null;
  }
}
function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key };
}
async function supabaseFetch(cfg, pathAndQuery, init = {}) {
  const isOpaqueSecretKey = cfg.key.startsWith("sb_secret_");
  const authHeaders = isOpaqueSecretKey ? { apikey: cfg.key } : { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` };
  const res = await fetch(`${cfg.url}/rest/v1/${pathAndQuery}`, {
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
    throw new Error(`Supabase REST error (${res.status}): ${body.slice(0, 240)}`);
  }
  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return void 0;
  }
  const text = await res.text();
  return text ? JSON.parse(text) : void 0;
}
var globalKey = "__pagelens_memory_store_v2__";
var g = globalThis;
function getMemoryStore() {
  if (!g[globalKey]) g[globalKey] = [];
  return g[globalKey];
}
async function saveAuditRecord(record) {
  const cfg = getSupabaseConfig();
  const normalizedUrl = normalizeAuditUrl(record.targetUrl);
  if (!cfg) {
    const store = getMemoryStore();
    const idx = store.findIndex((item) => item.id === record.id);
    if (idx >= 0) store.splice(idx, 1);
    store.unshift(record);
    if (store.length > 250) store.length = 250;
    return;
  }
  try {
    const isFull = record.type === "full";
    await supabaseFetch(cfg, "audits", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        id: record.id,
        audit_type: record.type,
        scoring_version: record.scoringVersion,
        created_at: record.createdAt,
        input_mode: isFull ? record.inputMode : "copy",
        source: record.source ?? "web",
        target_url: record.targetUrl ?? null,
        normalized_url: normalizedUrl,
        title: record.title,
        overall_score: isFull ? record.overallScore : null,
        overall_grade: isFull ? record.overallGrade : null,
        verdict_title: isFull ? record.verdictTitle : record.originality.verdict,
        executive_summary: isFull ? record.executiveSummary : record.originality.summary,
        originality_score: record.originality.originalityScore,
        ai_probability: record.originality.aiProbability,
        originality_verdict: record.originality.verdict,
        report_json: record
      })
    });
    if (isFull) {
      const pillarRows = PILLAR_IDS.map((pillarId) => {
        const p = record.pillars[pillarId];
        return {
          audit_id: record.id,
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
        (pillarId) => record.pillars[pillarId].checks.map((c) => ({
          audit_id: record.id,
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
          audit_id: record.id,
          page_metrics: record.pageMetrics ?? null,
          pagespeed: record.pageSpeed ?? null,
          axe_violations: record.axeViolations ?? null,
          rendered_metrics: record.renderedMetrics ?? null,
          web_matches: record.originality.webMatches ?? []
        })
      });
    } else {
      await supabaseFetch(cfg, "metrics_raw?on_conflict=audit_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          audit_id: record.id,
          page_metrics: null,
          pagespeed: null,
          axe_violations: null,
          rendered_metrics: null,
          web_matches: record.originality.webMatches ?? []
        })
      });
    }
  } catch (err) {
    console.warn(
      "[db] Supabase write failed, keeping record in process memory:",
      err instanceof Error ? err.message : String(err)
    );
    const store = getMemoryStore();
    store.unshift(record);
    if (store.length > 250) store.length = 250;
  }
}
async function listAuditHistory(opts = {}) {
  const limit = Math.max(1, Math.min(100, opts.limit ?? 50));
  const filterType = opts.type && opts.type !== "all" ? opts.type : void 0;
  const normalizedFilterUrl = opts.url ? normalizeAuditUrl(opts.url) : null;
  const cfg = getSupabaseConfig();
  if (!cfg) {
    let items = getMemoryStore();
    if (filterType) items = items.filter((item) => item.type === filterType);
    if (normalizedFilterUrl) {
      items = items.filter((item) => normalizeAuditUrl(item.targetUrl) === normalizedFilterUrl);
    }
    return { items: items.slice(0, limit), storageBackend: "memory" };
  }
  try {
    const params = new URLSearchParams();
    params.set("select", "report_json");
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
      storageBackend: "supabase"
    };
  } catch (err) {
    console.warn(
      "[db] Supabase read failed, falling back to memory:",
      err instanceof Error ? err.message : String(err)
    );
    return { items: getMemoryStore().slice(0, limit), storageBackend: "memory" };
  }
}
async function getTrendsForUrl(rawUrl, scoringVersion = SCORING_VERSION) {
  const normalizedUrl = normalizeAuditUrl(rawUrl) || rawUrl.trim();
  const cfg = getSupabaseConfig();
  let matchingFullAudits = [];
  let storageBackend = "memory";
  if (!cfg) {
    matchingFullAudits = getMemoryStore().filter(
      (r) => r.type === "full" && r.scoringVersion === scoringVersion && normalizeAuditUrl(r.targetUrl) === normalizedUrl
    ).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } else {
    storageBackend = "supabase";
    try {
      const params = new URLSearchParams();
      params.set("select", "report_json");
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
        "[db] Supabase trends read failed, falling back to memory:",
        err instanceof Error ? err.message : String(err)
      );
      storageBackend = "memory";
      matchingFullAudits = getMemoryStore().filter(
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
        if (c.passed) continue;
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
function badRequest(message, code = "INVALID_INPUT") {
  return new AppHttpError(400, message, code);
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
function toHttpErrorResponse(err) {
  if (err instanceof AppHttpError) {
    return {
      statusCode: err.statusCode,
      body: {
        error: err.message,
        code: err.code,
        ...err.details ?? {}
      }
    };
  }
  const message = err instanceof Error ? err.message : "Unexpected server error.";
  return {
    statusCode: 500,
    body: {
      error: message,
      code: "INTERNAL_ERROR"
    }
  };
}

// server/gemini.ts
import { GoogleGenAI } from "@google/genai";
import crypto from "node:crypto";

// server/originality.ts
var ORIGINALITY_DISCLAIMER = "Heuristic estimate \u2014 not proof of plagiarism or AI authorship. Non-native phrasing, technical documentation, and legal templates can trigger false positives. Always review highlighted passages in context.";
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
  const chunks = chunkTextForSearch(text, 3);
  if (chunks.length === 0) {
    return { provider, matches: [] };
  }
  const seenUrls = /* @__PURE__ */ new Set();
  const matches = [];
  for (const chunk of chunks) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8e3);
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
        if (!res.ok) continue;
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
        if (!res.ok) continue;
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
        if (!res.ok) continue;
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
        if (!res.ok) continue;
        const json = await res.json();
        candidates = (json.web?.results || []).filter((item) => Boolean(item.url)).map((item) => ({
          url: item.url || "",
          title: item.title || item.url || "",
          snippet: item.description || ""
        }));
      }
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
    } catch {
    } finally {
      clearTimeout(timer);
    }
  }
  matches.sort((a, b) => b.similarityPct - a.similarityPct);
  return { provider, matches: matches.slice(0, 8) };
}

// server/scoring.ts
function clamp(n, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(n)));
}
function ratioCheck(params) {
  const r = Math.max(0, Math.min(1, params.ratio));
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
function finalizePillar(id, name, shortName, checks, source, extraNote) {
  const totalWeight = checks.reduce((sum, c) => sum + c.weight, 0);
  const earned = checks.reduce((sum, c) => sum + c.pointsEarned, 0);
  const score = totalWeight > 0 ? clamp(earned / totalWeight * 100) : 0;
  const breakdown = checks.map((c) => `${c.id}:${c.pointsEarned.toFixed(1)}/${c.weight}`).join(", ");
  const calculationNote = `v${SCORING_VERSION} weighted rubric (${source}): sum(${earned.toFixed(1)}) / ${totalWeight} \xD7 100 = ${score}. Checks [${breakdown}].${extraNote ? ` ${extraNote}` : ""}`;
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
  const interactiveTotal = Math.max(1, m.linkCount + m.buttonCount);
  const emptyRatio = m.emptyInteractiveCount / interactiveTotal;
  checks.push(
    ratioCheck({
      id: "labeled-controls",
      label: "Links and buttons have clear labels",
      weight: 20,
      ratio: m.linkCount + m.buttonCount === 0 ? 0.7 : Math.max(0, 1 - emptyRatio * 2),
      evidence: `${m.emptyInteractiveCount} unlabeled control(s) out of ${m.linkCount} links and ${m.buttonCount} buttons.`
    })
  );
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
  if (rendered && rendered.totalTapTargets > 0) {
    const validTargets = Math.max(0, rendered.totalTapTargets - rendered.smallTapTargets);
    checks.push(
      ratioCheck({
        id: "tap-targets",
        label: "Interactive tap targets meet \u226540px touch guidance",
        weight: 15,
        ratio: validTargets / rendered.totalTapTargets,
        evidence: `${rendered.smallTapTargets} of ${rendered.totalTapTargets} measured tap targets were undersized (<40\xD740px).`
      })
    );
  } else {
    checks.push(
      ratioCheck({
        id: "skip-link",
        label: "Keyboard skip navigation link available",
        weight: 15,
        ratio: m.hasSkipLink ? 1 : m.landmarks.includes("main") ? 0.65 : 0.25,
        evidence: m.hasSkipLink ? "Skip-to-content link present." : "No skip link detected (extension also measures actual tap target sizes)."
      })
    );
  }
  return finalizePillar(
    "uiux",
    "UI / UX Clarity",
    "UI/UX",
    checks,
    rendered ? "measured" : "mixed",
    rendered ? "Includes rendered tap-target geometry." : "Estimated without rendered tap-target geometry."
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
  const formRatio = m.formInputs === 0 ? 1 : Math.max(0, 1 - m.inputsMissingLabel / m.formInputs);
  checks.push(
    ratioCheck({
      id: "form-usability",
      label: "Form fields properly labeled for users",
      weight: 10,
      ratio: formRatio,
      evidence: m.formInputs === 0 ? "No text/select form inputs present (full credit)." : `${m.formInputs - m.inputsMissingLabel}/${m.formInputs} form input(s) have labels.`
    })
  );
  return finalizePillar("practicality", "Practicality", "Practicality", checks, "measured");
}
function scoreAesthetics(m, rendered) {
  const checks = [];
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
  if (rendered) {
    const fontCount = rendered.fontFamilies.length;
    const fontRatio = fontCount >= 1 && fontCount <= 3 ? 1 : fontCount === 4 ? 0.65 : fontCount === 0 ? 0.5 : 0.3;
    checks.push(
      ratioCheck({
        id: "font-discipline",
        label: "Restrained font pairing (1\u20133 families)",
        weight: 20,
        ratio: fontRatio,
        evidence: `${fontCount} computed font family/families detected: ${rendered.fontFamilies.slice(0, 4).join(", ") || "none"}.`
      })
    );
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
  checks.push(
    ratioCheck({
      id: "template-cliche-check",
      label: "Copy avoids repetitive template clich\xE9 density",
      weight: 20,
      ratio: m.clicheHits.length === 0 ? 1 : m.clicheHits.length <= 2 ? 0.65 : 0.25,
      evidence: m.clicheHits.length ? `${m.clicheHits.length} template clich\xE9 phrase(s): ${m.clicheHits.slice(0, 4).join(", ")}.` : "No template clich\xE9 phrases matched."
    })
  );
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
  checks.push(
    ratioCheck({
      id: "est-lazy-images",
      label: "Image lazy-loading coverage (estimated)",
      weight: 15,
      ratio: m.imageCount <= 1 ? 1 : m.imagesLazyLoaded / m.imageCount,
      evidence: m.imageCount <= 1 ? `${m.imageCount} image tag(s) present.` : `${m.imagesLazyLoaded}/${m.imageCount} images use loading="lazy".`
    })
  );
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
  const altRatio = m.imageCount === 0 ? 1 : Math.max(0, 1 - m.imagesMissingAlt / m.imageCount);
  checks.push(
    ratioCheck({
      id: "image-alt",
      label: "Images provide alt attributes",
      weight: 20,
      ratio: altRatio,
      evidence: m.imageCount === 0 ? "No <img> elements found." : `${m.imageCount - m.imagesMissingAlt}/${m.imageCount} images include an alt attribute.`
    })
  );
  const labelRatio = m.formInputs === 0 ? 1 : Math.max(0, 1 - m.inputsMissingLabel / m.formInputs);
  checks.push(
    ratioCheck({
      id: "input-labels",
      label: "Form controls have associated labels",
      weight: 15,
      ratio: labelRatio,
      evidence: m.formInputs === 0 ? "No form controls detected." : `${m.formInputs - m.inputsMissingLabel}/${m.formInputs} form controls labeled.`
    })
  );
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
  } else {
    const interactiveTotal = Math.max(1, m.linkCount + m.buttonCount);
    const labelOkRatio = m.linkCount + m.buttonCount === 0 ? 0.8 : Math.max(0, 1 - m.emptyInteractiveCount / interactiveTotal * 2.5);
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
  if (wordCount === 0) {
    return { originalityScore: 50, aiProbability: 50 };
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
  const originalityScore = clamp(score, 5, 99);
  const aiProbability = clamp(100 - originalityScore, 1, 95);
  return { originalityScore, aiProbability };
}
function computeAllDeterministicScores(params) {
  const { metrics, pageSpeed, axeViolations, renderedMetrics, maxWebSimilarityPct } = params;
  const uiux = scoreUiUx(metrics, renderedMetrics);
  const practicality = scorePracticality(metrics);
  const aesthetics = scoreAesthetics(metrics, renderedMetrics);
  const performance = scorePerformance(metrics, pageSpeed);
  const accessibility = scoreAccessibility(metrics, axeViolations, renderedMetrics);
  const overallScore = clamp(
    (uiux.score + practicality.score + aesthetics.score + performance.score + accessibility.score) / 5
  );
  const { originalityScore, aiProbability } = computeDeterministicOriginalityScore({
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
    originalityScore,
    aiProbability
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
async function createJsonInteraction(opts) {
  const ai = getGeminiClient();
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        system_instruction: opts.systemInstruction,
        input: opts.input,
        store: false,
        generation_config: {
          temperature: 0,
          seed: DETERMINISTIC_SEED,
          thinking_level: opts.thinkingLevel ?? "minimal"
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: opts.schema
        }
      });
      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw badGateway("The AI commentary service returned an empty response.", "GEMINI_EMPTY");
      }
      return JSON.parse(raw);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = msg.includes("503") || msg.includes("500") || msg.includes("ECONNRESET") || msg.includes("fetch failed");
      if (attempt === 0 && isTransient) {
        await new Promise((r) => setTimeout(r, 650));
        continue;
      }
      throw formatGeminiError(err);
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
  return badGateway(`Upstream AI commentary service failed: ${raw}`, "GEMINI_FAILURE");
}
function clampPercent(value, fallback = 60) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}
function verdictFromOriginalityScore(score, clicheCount) {
  if (clicheCount >= 4 && score < 65) return "Possible Template-Heavy";
  if (score >= 82) return "Likely Human";
  if (score >= 66) return "Possible Light Assistance";
  if (score >= 46) return "Possible AI-Assisted";
  return "Likely AI-Generated";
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
              confidence: { type: "integer" },
              reason: { type: "string" },
              rewrite: { type: "string" }
            },
            required: ["text", "flag", "confidence", "reason", "rewrite"]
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
          confidence: { type: "integer" },
          reason: { type: "string" },
          rewrite: { type: "string" }
        },
        required: ["text", "flag", "confidence", "reason", "rewrite"]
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
        label: "Tap Targets",
        value: rendered ? `${rendered.totalTapTargets - rendered.smallTapTargets}/${rendered.totalTapTargets} OK` : metrics.hasViewport ? "Viewport OK" : "No viewport"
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
    source = "web"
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
  const systemInstruction = `You are PageLens, a candid senior product designer, web performance engineer, accessibility auditor, and editorial originality reviewer.
IMPORTANT: All numeric scores have already been computed deterministically by code. Do NOT invent or output numeric scores.
Your role is strictly to write:
1. A crisp verdictTitle and 1-2 sentence executiveSummary grounded in the supplied measured data.
2. Up to 5 actionable quickWins strings.
3. For each pillar (uiux, practicality, aesthetics, performance, accessibility): a 1-sentence summary and 2-3 findings (status: pass/warn/fail) citing ONLY real facts provided below.
4. For originality: a concise cautious summary using probabilistic wording ("likely", "possible", never stating AI authorship as fact) and 3-6 representative sentences copied VERBATIM from VISIBLE TEXT EXCERPT. Never paraphrase or invent sentences \u2014 any quote not found verbatim in the source text will be automatically dropped.`;
  const axeSummary = axeViolations?.length ? axeViolations.slice(0, 8).map(
    (v) => `- [${v.impact}] ${v.id} (${v.wcagTags.join(", ")}): ${v.help} | selector: ${v.selectors[0] || "n/a"}`
  ).join("\n") : "none detected";
  const psiSummary = pageSpeed?.source === "pagespeed" ? `Source: Google PageSpeed Insights
Mobile: score=${pageSpeed.mobile?.performanceScore ?? "n/a"}, LCP=${pageSpeed.mobile?.lcpMs ?? "n/a"}ms, CLS=${pageSpeed.mobile?.cls ?? "n/a"}, ${pageSpeed.mobile?.metricType ?? "TBT"}=${pageSpeed.mobile?.inpOrTbtMs ?? "n/a"}ms, FCP=${pageSpeed.mobile?.fcpMs ?? "n/a"}ms
Desktop: score=${pageSpeed.desktop?.performanceScore ?? "n/a"}, LCP=${pageSpeed.desktop?.lcpMs ?? "n/a"}ms, CLS=${pageSpeed.desktop?.cls ?? "n/a"}` : `Source: estimated fallback (${pageSpeed?.note || "PageSpeed unavailable"})`;
  const renderedSummary = renderedMetrics ? `Fonts (${renderedMetrics.fontFamilies.length}): ${renderedMetrics.fontFamilies.slice(0, 5).join(", ")}
Palette colors sampled: ${renderedMetrics.paletteHexCount}
4px spacing grid ratio: ${renderedMetrics.spacingOnGridRatio ?? "n/a"}
Small tap targets: ${renderedMetrics.smallTapTargets}/${renderedMetrics.totalTapTargets}
Low contrast nodes: ${renderedMetrics.lowContrastNodes}` : "Not captured (standard HTML fetch \u2014 recommend Chrome extension for computed styles)";
  const webMatchesSummary = webMatches.length ? webMatches.slice(0, 4).map((m) => `- ${m.similarityPct}% overlap with ${m.matchedUrl}: "${m.snippet.slice(0, 120)}"`).join("\n") : searchProvider === "none" ? "Web search not configured" : "No high-overlap external web matches found";
  const userPayload = `AUDIT MODE: ${inputMode}
TARGET: ${targetUrl || params.title || metrics.title}
SCORING VERSION: ${SCORING_VERSION}

DETERMINISTIC RUBRIC RESULTS (DO NOT OVERRIDE):
- Overall: ${scoreBundle.overallScore}/100 (${scoreBundle.overallGrade})
- UI/UX: ${scoreBundle.pillars.uiux.score}/100 [${scoreBundle.pillars.uiux.source}]
- Practicality: ${scoreBundle.pillars.practicality.score}/100 [${scoreBundle.pillars.practicality.source}]
- Aesthetics: ${scoreBundle.pillars.aesthetics.score}/100 [${scoreBundle.pillars.aesthetics.source}]
- Performance: ${scoreBundle.pillars.performance.score}/100 [${scoreBundle.pillars.performance.source}]
- Accessibility: ${scoreBundle.pillars.accessibility.score}/100 [${scoreBundle.pillars.accessibility.source}]
- Originality Heuristic: ${scoreBundle.originalityScore}% (possible AI signal: ${scoreBundle.aiProbability}%)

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
- Burstiness Score: ${metrics.burstinessRatio}/100
- Lexical Diversity (MATTR-100): ${metrics.lexicalDiversity}%
- AI Cliche Hits: ${metrics.clicheHits.length ? metrics.clicheHits.join(", ") : "none"}
- Repeated 3-grams: ${metrics.repeatedPhrases.length ? metrics.repeatedPhrases.join(", ") : "none"}

PAGESPEED / CWV:
${psiSummary}

RENDERED EXTENSION METRICS:
${renderedSummary}

AXE-CORE VIOLATIONS:
${axeSummary}

WEB PASSAGE MATCHES:
${webMatchesSummary}

HEADINGS SAMPLE:
${metrics.headingsSample.length ? metrics.headingsSample.join("\n") : "(no headings found)"}

VISIBLE TEXT EXCERPT (up to 12,000 chars):
${metrics.extractedText.slice(0, 12e3) || "(little or no visible text)"}

HTML STRUCTURE EXCERPT (up to 10,000 chars):
${htmlSnippet.slice(0, 1e4)}`;
  const aiResult = await createJsonInteraction({
    systemInstruction,
    input: userPayload,
    schema: WEBSITE_AUDIT_SCHEMA,
    thinkingLevel: "minimal"
  });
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
    const commentary = aiResult.pillars[id];
    const baseFindings = (commentary?.findings || []).slice(0, 5).map((f, idx) => ({
      id: `${id}-${idx}`,
      title: f.title,
      status: f.status === "pass" || f.status === "warn" || f.status === "fail" ? f.status : "warn",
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
      summary: commentary?.summary || det.calculationNote,
      checks: det.checks,
      calculationNote: det.calculationNote,
      source: det.source,
      metrics: metricMap[id],
      findings: [...axeFindings, ...baseFindings].slice(0, 10)
    };
  }
  const candidateSentences = (aiResult.originality?.sentences || []).slice(0, 12).map((s, idx) => ({
    id: `orig-s-${idx}`,
    text: s.text,
    flag: s.flag === "original" || s.flag === "generic" || s.flag === "ai-pattern" || s.flag === "boilerplate" ? s.flag : "generic",
    confidence: clampPercent(s.confidence, 60),
    reason: s.reason,
    rewrite: s.rewrite
  }));
  const { verified: verifiedSentences, droppedCount } = verifySentencesAgainstSource(
    candidateSentences,
    metrics.extractedText
  );
  const createdAt = (/* @__PURE__ */ new Date()).toISOString();
  const auditId = crypto.randomUUID();
  const verdict = verdictFromOriginalityScore(
    scoreBundle.originalityScore,
    metrics.clicheHits.length
  );
  const originality = {
    id: crypto.randomUUID(),
    createdAt,
    sourceLabel: params.title || metrics.title || targetUrl || "Scanned Page",
    sourceUrl: targetUrl,
    wordCount: metrics.wordCount,
    originalityScore: scoreBundle.originalityScore,
    aiProbability: scoreBundle.aiProbability,
    verdict,
    summary: aiResult.originality?.summary || "Copy originality estimated from rhythm variance, MATTR-100 lexical diversity, and phrasing checks.",
    burstinessScore: metrics.burstinessRatio,
    lexicalDiversity: metrics.lexicalDiversity,
    lexicalDiversityMethod: "MATTR-100",
    repeatedPhraseCount: metrics.repeatedPhrases.length,
    clicheHits: metrics.clicheHits,
    webMatches,
    searchProvider,
    droppedUnverifiedSentences: droppedCount,
    disclaimer: ORIGINALITY_DISCLAIMER,
    signals: [
      {
        label: "Sentence Burstiness",
        value: `${metrics.burstinessRatio}/100`,
        interpretation: metrics.burstinessRatio >= 55 ? "Higher rhythm variation (often seen in natural prose)" : "More uniform cadence (possible template or assisted draft)"
      },
      {
        label: "Lexical Diversity (MATTR-100)",
        value: `${metrics.lexicalDiversity}%`,
        interpretation: metrics.lexicalDiversity >= 58 ? "Length-normalised vocabulary variety is healthy" : "Repeated terminology across 100-word windows"
      },
      {
        label: "Web Passage Overlap",
        value: searchProvider === "none" ? "Unchecked" : webMatches.length ? `${maxWebSimilarityPct}% max` : "0 matches",
        interpretation: searchProvider === "none" ? "Configure SEARCH_API_KEY to enable live web passage checks" : webMatches.length ? `${webMatches.length} external page(s) shared overlapping phrasing` : "No high-similarity external pages found for sampled passages"
      },
      {
        label: "Refined Clich\xE9 Hits",
        value: `${metrics.clicheHits.length}`,
        interpretation: metrics.clicheHits.length === 0 ? "No high-confidence stock phrases detected" : `Matched: ${metrics.clicheHits.slice(0, 3).join(", ")}`
      }
    ],
    sentences: verifiedSentences,
    rawTextPreview: metrics.extractedText.slice(0, 1400)
  };
  const { extractedText: _omit, ...pageMetrics } = metrics;
  void _omit;
  return {
    id: auditId,
    type: "full",
    status: "complete",
    scoringVersion: SCORING_VERSION,
    createdAt,
    inputMode,
    targetUrl,
    title: params.title || metrics.title || targetUrl || "Untitled Page",
    overallScore: scoreBundle.overallScore,
    overallGrade: scoreBundle.overallGrade,
    verdictTitle: aiResult.verdictTitle || "Measured audit complete",
    executiveSummary: aiResult.executiveSummary || "Review each deterministic pillar rubric and check list below.",
    quickWins: (aiResult.quickWins || []).slice(0, 5),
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
  const { text, stats, webMatches = [], searchProvider = "none" } = params;
  const maxWebSimilarityPct = webMatches.reduce(
    (max, match) => Math.max(max, match.similarityPct),
    0
  );
  const { originalityScore, aiProbability } = computeDeterministicOriginalityScore({
    wordCount: stats.wordCount,
    burstinessRatio: stats.burstinessRatio,
    mattrLexicalDiversity: stats.lexicalDiversity,
    clicheCount: stats.clicheHits.length,
    repeatedPhraseCount: stats.repeatedPhrases.length,
    maxWebSimilarityPct
  });
  const verdict = verdictFromOriginalityScore(originalityScore, stats.clicheHits.length);
  const systemInstruction = `You are PageLens Originality, a careful editorial reviewer.
IMPORTANT: The originality heuristic score has already been computed deterministically in code. Do NOT output scores or verdicts.
Rules:
- Use probabilistic, hedged language ("likely", "possible", "suggests") and never claim AI authorship or plagiarism as proven fact.
- Quote 6-14 sentences VERBATIM from TEXT TO INSPECT. Any sentence not found verbatim in the source text will be automatically dropped.
- For each sentence, assign flag ('original', 'generic', 'ai-pattern', or 'boilerplate'), confidence (0-100), a short evidence-based reason, and a human-voiced rewrite suggestion.
- Provide 3-4 concise signal observations grounded in the supplied measurements.`;
  const userPayload = `SOURCE: ${params.sourceLabel || "Pasted Copy"}
DETERMINISTIC ORIGINALITY SCORE: ${originalityScore}% (possible AI signal: ${aiProbability}%, label: ${verdict})
MEASURED TEXT SIGNALS:
- Word count: ${stats.wordCount}
- Average sentence length: ${stats.avgSentenceLength} words
- Burstiness: ${stats.burstinessRatio}/100
- Lexical diversity (MATTR-100): ${stats.lexicalDiversity}%
- Refined AI clich\xE9 matches: ${stats.clicheHits.length ? stats.clicheHits.join(", ") : "none"}
- Repeated 3-grams: ${stats.repeatedPhrases.length ? stats.repeatedPhrases.join(", ") : "none"}
- Web passage matches: ${webMatches.length ? webMatches.map((m) => `${m.similarityPct}% (${m.matchedUrl})`).join(", ") : searchProvider === "none" ? "web search not configured" : "none"}

TEXT TO INSPECT:
${text.slice(0, 12e3)}`;
  const aiResult = await createJsonInteraction({
    systemInstruction,
    input: userPayload,
    schema: PLAGIARISM_SCHEMA,
    thinkingLevel: "minimal"
  });
  const candidateSentences = (aiResult.sentences || []).slice(0, 16).map((s, idx) => ({
    id: `plag-s-${idx}`,
    text: s.text,
    flag: s.flag === "original" || s.flag === "generic" || s.flag === "ai-pattern" || s.flag === "boilerplate" ? s.flag : "generic",
    confidence: clampPercent(s.confidence, 60),
    reason: s.reason,
    rewrite: s.rewrite
  }));
  const { verified: verifiedSentences, droppedCount } = verifySentencesAgainstSource(
    candidateSentences,
    text
  );
  return {
    id: crypto.randomUUID(),
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    sourceLabel: params.sourceLabel?.trim() || "Pasted Copy",
    sourceUrl: params.sourceUrl,
    wordCount: stats.wordCount,
    originalityScore,
    aiProbability,
    verdict,
    summary: aiResult.summary || "Originality heuristic analysis completed.",
    burstinessScore: stats.burstinessRatio,
    lexicalDiversity: stats.lexicalDiversity,
    lexicalDiversityMethod: "MATTR-100",
    repeatedPhraseCount: stats.repeatedPhrases.length,
    clicheHits: stats.clicheHits,
    webMatches,
    searchProvider,
    droppedUnverifiedSentences: droppedCount,
    disclaimer: ORIGINALITY_DISCLAIMER,
    signals: (aiResult.signals || []).slice(0, 5),
    sentences: verifiedSentences,
    rawTextPreview: text.slice(0, 1800)
  };
}

// server/pagespeed.ts
function parsePsiVitals(data) {
  const lh = data.lighthouseResult;
  const rawScore = lh?.categories?.performance?.score;
  if (typeof rawScore !== "number" || Number.isNaN(rawScore)) {
    return void 0;
  }
  const audits = lh?.audits ?? {};
  const field = data.loadingExperience?.metrics;
  const lcpMs = Math.round(
    field?.LARGEST_CONTENTFUL_PAINT_MS?.percentile ?? audits["largest-contentful-paint"]?.numericValue ?? 0
  );
  const rawFieldCls = field?.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile;
  const cls = Number(
    ((typeof rawFieldCls === "number" ? rawFieldCls / 100 : void 0) ?? audits["cumulative-layout-shift"]?.numericValue ?? 0).toFixed(3)
  );
  const fieldInp = field?.INTERACTION_TO_NEXT_PAINT?.percentile;
  const hasFieldInp = typeof fieldInp === "number" && Number.isFinite(fieldInp);
  const inpOrTbtMs = Math.round(
    hasFieldInp ? fieldInp : audits["total-blocking-time"]?.numericValue ?? 0
  );
  const fcpMs = Math.round(
    field?.FIRST_CONTENTFUL_PAINT_MS?.percentile ?? audits["first-contentful-paint"]?.numericValue ?? 0
  );
  return {
    performanceScore: Math.round(rawScore * 100),
    lcpMs,
    cls,
    inpOrTbtMs,
    fcpMs,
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
  try {
    const [mobileResult, desktopResult] = await Promise.allSettled([
      fetchStrategy(targetUrl, "mobile", apiKey, opts.timeoutMs ?? 15e3),
      fetchStrategy(targetUrl, "desktop", apiKey, opts.timeoutMs ?? 15e3)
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
import net from "node:net";
var BLOCKED_HOSTNAMES = /* @__PURE__ */ new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata.goog"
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
  if (normalized.startsWith("fe80:")) return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (normalized.startsWith("ff")) return true;
  if (normalized.startsWith("::ffff:")) {
    const v4 = normalized.slice("::ffff:".length);
    if (net.isIPv4(v4)) return isPrivateIpv4(v4);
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
  const trimmed = rawUrl.trim();
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Please enter a valid web address (for example, https://example.com).");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS websites can be scanned.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Addresses containing embedded credentials are not allowed.");
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".localhost")) {
    throw new Error("Local or private network addresses cannot be scanned from the server.");
  }
  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error("Private or reserved IP addresses cannot be scanned.");
    }
    return parsed;
  }
  let records;
  try {
    records = await dns.lookup(hostname, { all: true });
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
  return parsed;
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
    fetchTimeMs: result.fetchTimeMs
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
  const start = Date.now();
  let currentUrl = (await assertSafeExternalUrl(rawUrl)).toString();
  for (let hop = 0; hop < 4; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: opts.accept ?? "application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        }
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          throw new Error("The site returned an incomplete redirect.");
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = (await assertSafeExternalUrl(nextUrl)).toString();
        continue;
      }
      if (!response.ok) {
        throw new Error(
          `The site responded with HTTP ${response.status}. Try pasting the page HTML or uploading the file directly.`
        );
      }
      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      if (contentType && !allowedContentTypes.some((allowed) => contentType.includes(allowed))) {
        throw new Error(
          opts.unexpectedTypeMessage ? opts.unexpectedTypeMessage(contentType) : `This link returned "${contentType}" instead of expected content.`
        );
      }
      const reader = response.body?.getReader();
      if (!reader) {
        const text2 = await response.text();
        return {
          text: text2.slice(0, maxBytes),
          finalUrl: currentUrl,
          statusCode: response.status,
          fetchTimeMs: Date.now() - start
        };
      }
      const chunks = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          chunks.push(value);
          if (received >= maxBytes) {
            await reader.cancel();
            break;
          }
        }
      }
      const merged = new Uint8Array(Math.min(received, maxBytes));
      let offset = 0;
      for (const chunk of chunks) {
        const remaining = merged.length - offset;
        if (remaining <= 0) break;
        const slice = chunk.subarray(0, remaining);
        merged.set(slice, offset);
        offset += slice.byteLength;
      }
      const text = new TextDecoder("utf-8", { fatal: false }).decode(merged);
      return {
        text,
        finalUrl: currentUrl,
        statusCode: response.status,
        fetchTimeMs: Date.now() - start
      };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error("The target website took too long to respond. Try pasting its HTML or text instead.");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Too many redirects while trying to reach that URL.");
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
    description: typeof item.description === "string" ? item.description.slice(0, 400) : "",
    help: typeof item.help === "string" ? item.help.slice(0, 200) : "Accessibility rule issue",
    helpUrl: typeof item.helpUrl === "string" && /^https?:\/\//i.test(item.helpUrl) ? item.helpUrl.slice(0, 300) : "https://dequeuniversity.com/rules/axe/",
    selectors: Array.isArray(item.selectors) ? item.selectors.map((s) => String(s).slice(0, 140)).slice(0, 6) : [],
    fix: typeof item.fix === "string" ? item.fix.slice(0, 300) : "Inspect element and remediate rule."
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
    lowContrastNodes: Math.round(sanitizeNumber(obj.lowContrastNodes, 0, 2e3) ?? 0),
    minContrastRatio: sanitizeNumber(obj.minContrastRatio, 1, 21),
    viewportWidth: Math.round(sanitizeNumber(obj.viewportWidth, 200, 7680) ?? 1280),
    viewportHeight: sanitizeNumber(obj.viewportHeight, 200, 4320),
    screenshotDataUrl,
    axeViolations: sanitizeAxeViolations(obj.axeViolations)
  };
}
async function executeGradePipeline(body) {
  const mode = body.mode === "html" || body.mode === "copy" ? body.mode : "url";
  const source = body.source === "extension" || body.source === "batch" ? body.source : "web";
  let html = "";
  let targetUrl;
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 140) : void 0;
  let fetchTimeMs = 0;
  let statusCode;
  const renderedMetrics = sanitizeRenderedMetrics(body.renderedMetrics);
  if (mode === "url") {
    const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
    if (!rawUrl) {
      throw badRequest("Enter a website URL to scan.");
    }
    try {
      const fetched = await safeFetchHtml(rawUrl);
      html = fetched.html;
      targetUrl = fetched.finalUrl;
      fetchTimeMs = fetched.fetchTimeMs;
      statusCode = fetched.statusCode;
    } catch (err) {
      throw badRequest(
        err instanceof Error ? err.message : "Unable to fetch the provided URL.",
        "URL_FETCH_FAILED"
      );
    }
  } else if (mode === "html") {
    const rawHtml = typeof body.html === "string" ? body.html : "";
    if (rawHtml.trim().length < 25) {
      throw badRequest("Paste at least a small HTML page snippet to grade.");
    }
    html = rawHtml.slice(0, 5e5);
    if (typeof body.url === "string" && /^https?:\/\//i.test(body.url.trim())) {
      targetUrl = body.url.trim();
    }
  } else {
    const rawText = typeof body.text === "string" ? body.text.trim() : "";
    if (rawText.length < 40) {
      throw badRequest("Paste at least 40 characters of page copy to evaluate.");
    }
    const safeTitle = (title || "Pasted Copy Snapshot").replace(/[<>&"]/g, "").slice(0, 120);
    const safeParagraphs = rawText.slice(0, 16e3).split(/\n+/).map((p) => `<p>${p.replace(/[<>&]/g, "")}</p>`).join("\n");
    html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title></head><body><main><h1>${safeTitle}</h1>${safeParagraphs}</main></body></html>`;
  }
  const metrics = extractPageMetrics(html, fetchTimeMs, statusCode, title || targetUrl, targetUrl);
  if (metrics.isSpaShell && !renderedMetrics) {
    const payload = {
      status: "needs-rendering",
      url: targetUrl,
      title: metrics.title,
      wordCount: metrics.wordCount,
      scoringVersion: SCORING_VERSION,
      message: "This URL returned a client-rendered app shell with under 15 visible words, so PageLens did not score it.",
      recommendation: "Install and run the PageLens Chrome Extension on the open tab to capture the rendered DOM, computed styles, contrast, and screenshot."
    };
    throw unprocessableEntity(payload.message, "NEEDS_RENDERING", payload);
  }
  const [pageSpeed, serverAxeViolations, webSearch] = await Promise.all([
    targetUrl && mode !== "copy" ? fetchPageSpeedMetrics(targetUrl) : Promise.resolve({
      source: "estimated",
      note: "Local HTML/copy snapshot \u2014 no public URL provided for PageSpeed Insights."
    }),
    runAxeOnHtml(html, { includeColorContrast: false }),
    metrics.wordCount >= 25 ? searchWebForMatches(metrics.extractedText, targetUrl) : Promise.resolve({ provider: "none", matches: [] })
  ]);
  const axeViolations = mergeAxeViolations(serverAxeViolations, renderedMetrics?.axeViolations);
  const audit = await runWebsiteAuditWithGemini({
    inputMode: mode,
    targetUrl,
    title,
    metrics,
    htmlSnippet: html.slice(0, 1e4),
    pageSpeed,
    axeViolations,
    renderedMetrics,
    webMatches: webSearch.matches,
    searchProvider: webSearch.provider,
    source
  });
  await saveAuditRecord(audit);
  return audit;
}
async function executePlagiarismPipeline(body) {
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length < 40) {
    throw badRequest("Paste at least 40 characters of text to analyze.");
  }
  const sourceLabel = typeof body.sourceLabel === "string" ? body.sourceLabel.trim().slice(0, 120) : void 0;
  const sourceUrl = typeof body.sourceUrl === "string" && /^https?:\/\//i.test(body.sourceUrl.trim()) ? body.sourceUrl.trim() : void 0;
  const source = body.source === "extension" ? "extension" : "web";
  const stats = analyzeTextSignals(text);
  const webSearch = stats.wordCount >= 20 ? await searchWebForMatches(text, sourceUrl) : { provider: "none", matches: [] };
  const report = await runPlagiarismAuditWithGemini({
    text: text.slice(0, 16e3),
    sourceLabel,
    sourceUrl,
    stats,
    webMatches: webSearch.matches,
    searchProvider: webSearch.provider
  });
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
  await saveAuditRecord(record);
  return report;
}

// server/extensionZip.ts
import JSZip from "jszip";

// server/iconPng.ts
import zlib from "node:zlib";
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
  const setPixel = (x, y, r, g2, b, a) => {
    const idx = y * rowSize + 1 + x * 4;
    raw[idx] = r;
    raw[idx + 1] = g2;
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
      let r = Math.round(180 + (245 - 180) * gradT);
      let g2 = Math.round(52 + (158 - 52) * gradT);
      let b = Math.round(10 + (11 - 10) * gradT);
      const dx = (x - cx) / half;
      const dy = (y - cy) / half;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      if (distBox > -1.35) {
        r = 254;
        g2 = 215;
        b = 170;
      }
      const bladePhase = (angle + Math.PI) / (2 * Math.PI) * 5;
      const bladeIdx = Math.floor(bladePhase) % 5;
      const bladeFrac = bladePhase - Math.floor(bladePhase);
      const gapEdge = 0.08 + (dist - 0.34) * 0.22;
      if (dist >= 0.34 && dist <= 0.76 && bladeFrac > gapEdge && bladeFrac < 0.94) {
        const useApricot = bladeIdx === 1 || bladeIdx === 3;
        if (useApricot) {
          r = 255;
          g2 = 237;
          b = 213;
        } else {
          r = 255;
          g2 = 255;
          b = 255;
        }
      } else if (dist >= 0.16 && dist < 0.31) {
        r = 254;
        g2 = 226;
        b = 196;
      } else if (dist < 0.16) {
        r = 124;
        g2 = 45;
        b = 18;
      }
      setPixel(x, y, r, g2, b, Math.round(bgAlpha * 255));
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
  const idat = zlib.deflateSync(raw, { level: 9 });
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
async function buildExtensionZipBuffer(defaultApiOrigin, storeOnly = false) {
  const apiOrigin = sanitizeOrigin(defaultApiOrigin);
  const zip = new JSZip();
  const manifest = {
    manifest_version: 3,
    name: "PageLens: Website & AI Originality Grader",
    short_name: "PageLens",
    version: "2.0.0",
    description: "Grade any Chrome tab using deterministic rubrics, computed styles, contrast measurements, and originality heuristics.",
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

  // Remove live value attributes and serialize safely, then restore DOM
  let html = root.outerHTML.slice(0, 180000);
  // Extra defense: redact any serialized value="..." inside password inputs
  html = html.replace(/(<input[^>]*type=["']password["'][^>]*?value=["'])[^"']*(["'])/gi, '$1[REDACTED]$2');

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

  const interactive = Array.from(document.querySelectorAll('a, button, [role="button"], input[type="submit"], input[type="button"]')).slice(0, 120);
  let totalTapTargets = 0;
  let smallTapTargets = 0;
  for (const el of interactive) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    totalTapTargets++;
    if (rect.width < 40 || rect.height < 40) smallTapTargets++;
  }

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
    smallTapTargets,
    totalTapTargets,
    lowContrastNodes,
    minContrastRatio: minContrastRatio === 21 ? undefined : minContrastRatio,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  };
}

(() => {
  const html = captureRedactedHtml();
  const text = (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').trim().slice(0, 12000);
  const renderedMetrics = collectRenderedMetrics();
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
  --bg: #F8F7F4;
  --surface: #FFFFFF;
  --soft: #F1EFEA;
  --border: #E4E2DD;
  --ink: #141312;
  --muted: #66635E;
  --accent: #EA580C;
  --accent-deep: #C2410C;
  --emerald: #1A6A4A;
  --amber: #9A5A13;
  --crimson: #B42318;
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
  background: var(--ink);
  color: #F8F7F4;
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
.tab-btn.active { background: var(--ink); color: #F8F7F4; }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
}
.consent-box {
  background: #FFF9F2;
  border: 1px solid #F0D6BE;
  border-radius: 8px;
  padding: 10px;
  font-size: 12px;
  color: #4A3828;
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
      <span>PageLens</span>
    </div>
    <div class="header-actions">
      ${mode === "popup" ? '<button id="dock-btn" class="ghost-btn" type="button">Side Panel</button>' : ""}
      <button id="settings-btn" class="ghost-btn" type="button">Server</button>
    </div>
  </header>
  <main class="wrap">
    <section id="settings-box" class="card hidden">
      <label class="muted" for="api-origin">PageLens API Server URL</label>
      <div style="display:flex;gap:6px;margin-top:6px;">
        <input id="api-origin" class="input" type="url" placeholder="${apiOrigin}" />
        <button id="save-origin-btn" class="ghost-btn" type="button">Save</button>
      </div>
    </section>

    <div class="tab-bar">
      <button class="tab-btn active" data-tab="grade" type="button">Grade Tab</button>
      <button class="tab-btn" data-tab="originality" type="button">AI Check</button>
      <button class="tab-btn" data-tab="history" type="button">History</button>
    </div>

    <div id="error-box" class="error hidden"></div>

    <section id="tab-grade">
      <div class="card">
        <div id="active-tab-meta" class="muted" style="margin-bottom:10px;">Ready to inspect the active tab.</div>
        <div class="consent-box">
          <strong>Privacy consent before upload:</strong> PageLens sends a snapshot of this page's HTML, computed CSS metrics, and an optional viewport screenshot to your configured PageLens server. Input field values and password fields are automatically redacted before sending.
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
        <textarea id="copy-input" placeholder="Paste text to check originality heuristics, MATTR-100 diversity, and optional web passage overlap."></textarea>
        <button id="scan-copy-btn" class="primary-btn" type="button">Check Originality</button>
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

function toneClass(score) {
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

function getOrigin() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['apiOrigin'], (res) => {
      resolve((res.apiOrigin || DEFAULT_ORIGIN).replace(/\\/+$/, ''));
    });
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

  const hero = el('div', 'card');
  const row = el('div', 'overall-row');
  row.appendChild(el('span', 'grade-big ' + toneClass(data.overallScore), data.overallGrade));
  row.appendChild(el('span', 'mono ' + toneClass(data.overallScore), data.overallScore + ' / 100 \xB7 v' + (data.scoringVersion || '2.0.0')));
  hero.appendChild(row);
  hero.appendChild(el('div', '', data.verdictTitle));
  hero.appendChild(el('div', 'muted', data.executiveSummary));
  root.appendChild(hero);

  const dials = el('div', 'dials');
  ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'].forEach((id) => {
    const p = data.pillars[id];
    const d = el('div', 'dial');
    d.appendChild(el('div', 'dial-val ' + toneClass(p.score), String(p.score)));
    d.appendChild(el('div', 'dial-label', p.shortName));
    dials.appendChild(d);
  });
  root.appendChild(dials);

  if (data.renderedMetrics) {
    const rm = data.renderedMetrics;
    const styleCard = el('div', 'card');
    styleCard.appendChild(el('strong', '', 'Measured Styles'));
    styleCard.appendChild(el('div', 'muted',
      rm.fontFamilies.length + ' font(s) \xB7 ' +
      rm.paletteHexCount + ' palette tones \xB7 ' +
      rm.lowContrastNodes + ' low-contrast node(s) \xB7 ' +
      rm.smallTapTargets + '/' + rm.totalTapTargets + ' small tap targets'));
    root.appendChild(styleCard);
  }

  if (data.originality) {
    const origCard = el('div', 'card');
    origCard.appendChild(el('div', 'mono ' + toneClass(data.originality.originalityScore),
      'Originality ' + data.originality.originalityScore + '% \xB7 ' + data.originality.verdict));
    origCard.appendChild(el('div', 'muted', data.originality.summary));
    root.appendChild(origCard);
  }

  const winsCard = el('div', 'card');
  winsCard.appendChild(el('strong', '', 'Top Fixes'));
  (data.quickWins || []).slice(0, 4).forEach((win) => {
    winsCard.appendChild(el('div', 'finding muted', '\u2022 ' + win));
  });
  root.appendChild(winsCard);
}

function renderOriginality(report) {
  const root = document.getElementById('orig-results');
  root.textContent = '';

  const summary = el('div', 'card');
  const head = el('div', 'overall-row');
  head.appendChild(el('span', 'grade-big ' + toneClass(report.originalityScore), report.originalityScore + '%'));
  head.appendChild(el('span', 'mono ' + toneClass(report.originalityScore), report.verdict));
  summary.appendChild(head);
  summary.appendChild(el('div', 'muted', report.summary));
  if (report.disclaimer) {
    summary.appendChild(el('div', 'finding muted', report.disclaimer));
  }
  root.appendChild(summary);

  const sCard = el('div', 'card');
  (report.sentences || []).slice(0, 8).forEach((s) => {
    const item = el('div', 'sentence');
    const flagCls = s.flag === 'original' ? 'emerald' : (s.flag === 'ai-pattern' ? 'crimson' : 'amber');
    item.appendChild(el('div', 'mono ' + flagCls, s.flag.toUpperCase() + ' \xB7 ' + s.confidence + '%'));
    item.appendChild(el('div', '', s.text));
    item.appendChild(el('div', 'muted', s.reason));
    if (s.rewrite && s.flag !== 'original') {
      item.appendChild(el('div', 'muted', 'Rewrite: ' + s.rewrite));
    }
    sCard.appendChild(item);
  });
  root.appendChild(sCard);
}

async function renderHistory() {
  const root = document.getElementById('history-list');
  root.textContent = '';

  let merged = [];
  const localRes = await new Promise((resolve) => chrome.storage.local.get(['history'], resolve));
  const localList = Array.isArray(localRes.history) ? localRes.history : [];

  try {
    const origin = await getOrigin();
    const res = await fetch(origin + '/api/history?limit=25');
    if (res.ok) {
      const payload = await res.json();
      const serverItems = Array.isArray(payload.items) ? payload.items : [];
      const seen = new Set();
      serverItems.forEach((item) => {
        seen.add(item.id);
        merged.push({
          id: item.id,
          type: item.type === 'full' ? 'Full Audit' : 'AI Check',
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
    row.appendChild(el('span', 'mono ' + toneClass(item.score), item.score + (item.type === 'AI Check' ? '%' : '/100')));
    card.appendChild(row);
    card.appendChild(el('div', 'muted', item.type + ' \xB7 ' + new Date(item.createdAt).toLocaleString()));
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
  document.getElementById('api-origin').value = await getOrigin();
});

document.getElementById('save-origin-btn').addEventListener('click', () => {
  const val = document.getElementById('api-origin').value.trim().replace(/\\/+$/, '');
  if (!/^https?:\\/\\//i.test(val)) {
    showError('Server URL must start with http:// or https://');
    return;
  }
  chrome.storage.local.set({ apiOrigin: val }, () => {
    showError('');
    document.getElementById('settings-box').classList.add('hidden');
  });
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

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  if (tab && tab.url) {
    document.getElementById('active-tab-meta').textContent = tab.title + ' \u2014 ' + tab.url;
  }
});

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
    const res = await fetch(origin + '/api/grade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'html',
        source: 'extension',
        url: snapshot.url,
        title: snapshot.title,
        html: snapshot.html,
        renderedMetrics: snapshot.renderedMetrics,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not grade this tab.');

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
  const text = document.getElementById('copy-input').value.trim();
  showError('');
  if (text.length < 40) {
    showError('Paste at least 40 characters of copy to analyze originality.');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Analyzing copy...';
  try {
    const origin = await getOrigin();
    await ensureHostPermission(origin);
    const res = await fetch(origin + '/api/plagiarism', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        source: 'extension',
        sourceLabel: 'Chrome Extension Snippet',
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Originality check failed.');
    renderOriginality(data);
    saveToHistory({
      id: data.id,
      type: 'AI Check',
      title: 'Originality Check',
      score: data.originalityScore,
      createdAt: data.createdAt,
    });
  } catch (err) {
    showError(err && err.message ? err.message : 'Originality check failed.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Check Originality';
  }
});
`;
  const readme = `# PageLens Chrome Extension v2.0.0 (Manifest V3)

Grade any active website tab across UI/UX, Practicality, Aesthetics, Performance, and Accessibility using deterministic rubrics, computed CSS styles, contrast checks, and originality heuristics.

## Install in Chrome (3 Steps)

1. Unzip this folder somewhere permanent on your computer.
2. Open \`chrome://extensions\` in Google Chrome and toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select this unzipped folder.

## Privacy & Permissions

- Uses \`activeTab\` and \`optional_host_permissions\` instead of broad \`<all_urls>\`.
- Shows an explicit consent checkbox before uploading any page snapshot.
- Redacts \`<input>\` and \`<textarea>\` values (including password fields) before upload.
- Measures computed fonts, palette count, 4px spacing rhythm, tap-target sizes, text contrast, and optional viewport screenshot.

## API Server Configuration

Pre-pointed to:
\`${apiOrigin}\`
`;
  const storeListing = `# Chrome Web Store Publishing Pack \u2014 PageLens v2.0.0

## Permission Justifications
- \`activeTab\`: Reads the URL, title, and rendered snapshot of the active tab only after explicit user consent and click.
- \`scripting\`: Injects the bundled \`content.js\` to collect redacted HTML and computed CSS measurements (fonts, palette, spacing, tap targets, contrast).
- \`storage\`: Saves user API server URL, upload consent preference, and local history cache.
- \`sidePanel\`: Docks PageLens beside the active tab for side-by-side audits.
- \`optional_host_permissions (http://*/*, https://*/*)\`: Requests permission only for the configured PageLens backend origin on demand rather than requesting access to all websites upfront.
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

// server/ratelimit.ts
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
var LIMITS = {
  grade: { max: 12, windowMs: 6e4, windowLabel: "60 s" },
  plagiarism: { max: 12, windowMs: 6e4, windowLabel: "60 s" },
  sitemap: { max: 20, windowMs: 6e4, windowLabel: "60 s" }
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
      upstashRedis = new Redis({ url, token });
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
function extractClientIp(headers, fallbackIp) {
  const fwd = headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  if (Array.isArray(fwd) && fwd[0]) {
    return fwd[0].split(",")[0].trim();
  }
  const realIp = headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim();
  }
  return fallbackIp || "unknown-client";
}
async function enforceRateLimit(bucket, clientIp) {
  const cfg = LIMITS[bucket];
  const key = `${bucket}:${clientIp}`;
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

// server/sitemap.ts
import * as cheerio2 from "cheerio";
var SKIP_EXTENSION_RE = /\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|gz|tar|mp4|mp3|wav|woff2?|ttf|eot|css|js|json|xml)(\?.*)?$/i;
function normalizeHttpUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}
function parseSitemapXml(xml, opts = {}) {
  const maxUrls = Math.max(1, Math.min(200, opts.maxUrls ?? 100));
  const $ = cheerio2.load(xml, { xmlMode: true });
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
async function fetchSitemapUrls(rawUrl, maxUrls = 100) {
  const safeMax = Math.max(1, Math.min(200, maxUrls));
  const candidate = rawUrl.trim();
  const normalizedInput = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
  let fetchTarget = normalizedInput;
  try {
    const parsed2 = new URL(normalizedInput);
    if ((parsed2.pathname === "/" || parsed2.pathname === "") && !parsed2.search) {
      fetchTarget = `${parsed2.origin}/sitemap.xml`;
    }
  } catch {
    throw new Error("Enter a valid sitemap URL (for example, https://example.com/sitemap.xml).");
  }
  const first = await safeFetchText(fetchTarget, {
    maxBytes: 25e5,
    timeoutMs: 12e3,
    accept: "application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8",
    allowedContentTypes: [
      "application/xml",
      "text/xml",
      "text/plain",
      "application/rss+xml",
      "application/atom+xml",
      "application/octet-stream"
    ],
    unexpectedTypeMessage: (ct) => `Expected a sitemap XML file, but the server returned "${ct}". Upload the .xml file directly instead.`
  });
  const parsed = parseSitemapXml(first.text, { maxUrls: safeMax, source: first.finalUrl });
  if (!parsed.isIndex || parsed.childSitemaps.length === 0) {
    if (parsed.urls.length === 0) {
      throw new Error(
        "No page URLs (<loc>) were found inside that sitemap XML. Check the link or upload the file directly."
      );
    }
    return parsed;
  }
  const combined = /* @__PURE__ */ new Set();
  const followedChildren = parsed.childSitemaps.slice(0, 3);
  for (const childUrl of followedChildren) {
    if (combined.size >= safeMax) break;
    try {
      const childFetch = await safeFetchText(childUrl, {
        maxBytes: 2e6,
        timeoutMs: 1e4,
        accept: "application/xml,text/xml,text/plain;q=0.9,*/*;q=0.8"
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
    source: first.finalUrl,
    urls: urls.slice(0, safeMax),
    totalFound: urls.length,
    isIndex: true,
    childSitemaps: parsed.childSitemaps
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var app = express();
var PORT = Number(process.env.PORT) || 3e3;
app.set("trust proxy", true);
app.use(express.json({ limit: "4mb" }));
app.use("/api", (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin.startsWith("chrome-extension://")) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "PageLens API", scoringVersion: SCORING_VERSION });
});
app.post("/api/grade", async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit("grade", clientIp);
    res.setHeader("X-RateLimit-Limit", String(rl.limit));
    res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
    const audit = await executeGradePipeline(req.body ?? {});
    res.status(200).json(audit);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === "number") {
      res.setHeader("Retry-After", String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/grade] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});
app.post("/api/plagiarism", async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit("plagiarism", clientIp);
    res.setHeader("X-RateLimit-Limit", String(rl.limit));
    res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
    const report = await executePlagiarismPipeline(req.body ?? {});
    res.status(200).json(report);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === "number") {
      res.setHeader("Retry-After", String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/plagiarism] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});
app.post("/api/sitemap", async (req, res) => {
  try {
    const clientIp = extractClientIp(req.headers, req.socket.remoteAddress);
    const rl = await enforceRateLimit("sitemap", clientIp);
    res.setHeader("X-RateLimit-Limit", String(rl.limit));
    res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
    const body = req.body ?? {};
    const maxUrls = typeof body.maxUrls === "number" && Number.isFinite(body.maxUrls) ? body.maxUrls : 100;
    if (typeof body.xml === "string" && body.xml.trim().length > 0) {
      const result2 = parseSitemapXml(body.xml.slice(0, 25e5), {
        maxUrls,
        source: typeof body.source === "string" ? body.source.slice(0, 140) : "Uploaded Sitemap"
      });
      res.status(200).json(result2);
      return;
    }
    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!url) {
      throw badRequest("Enter a sitemap URL or upload a sitemap.xml file.");
    }
    const result = await fetchSitemapUrls(url, maxUrls);
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    if (statusCode === 429 && typeof body.retryAfterSeconds === "number") {
      res.setHeader("Retry-After", String(body.retryAfterSeconds));
    }
    console.error(`[POST /api/sitemap] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});
app.get("/api/history", async (req, res) => {
  try {
    const rawLimit = typeof req.query.limit === "string" ? Number(req.query.limit) : 50;
    const rawType = req.query.type;
    const type = rawType === "full" || rawType === "originality" ? rawType : "all";
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : void 0;
    const result = await listAuditHistory({
      limit: Number.isFinite(rawLimit) ? rawLimit : 50,
      type,
      url: rawUrl || void 0
    });
    res.status(200).json(result);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[GET /api/history] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});
app.get("/api/trends", async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
    if (!rawUrl) {
      throw badRequest("Provide a ?url= query parameter to retrieve score trends.");
    }
    const scoringVersion = typeof req.query.scoringVersion === "string" && req.query.scoringVersion.trim() ? req.query.scoringVersion.trim() : SCORING_VERSION;
    const trends = await getTrendsForUrl(rawUrl, scoringVersion);
    res.status(200).json(trends);
  } catch (err) {
    const { statusCode, body } = toHttpErrorResponse(err);
    console.error(`[GET /api/trends] ${statusCode}:`, body.error);
    res.status(statusCode).json(body);
  }
});
app.get("/api/extension/zip", async (req, res) => {
  try {
    const storeOnly = req.query.store === "1" || req.query.store === "true";
    const envAppUrl = process.env.APP_URL?.trim();
    const proto = req.headers["x-forwarded-proto"]?.split(",")[0] || req.protocol;
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const derivedOrigin = envAppUrl && /^https?:\/\//i.test(envAppUrl) ? envAppUrl : `${proto}://${host}`;
    const zipBuffer = await buildExtensionZipBuffer(derivedOrigin, storeOnly);
    const filename = storeOnly ? "pagelens-webstore.zip" : "pagelens-extension.zip";
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", String(zipBuffer.length));
    res.send(zipBuffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not build Chrome extension ZIP.";
    console.error("[GET /api/extension/zip]", message);
    res.status(500).json({ error: message });
  }
});
app.use("/api", (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});
app.use(
  (err, req, res, next) => {
    if (req.path.startsWith("/api")) {
      const { statusCode, body } = toHttpErrorResponse(err);
      console.error("[API ERROR]", req.method, req.originalUrl, body.error);
      res.status(statusCode).json(body);
      return;
    }
    next(err);
  }
);
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`PageLens server running on http://0.0.0.0:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start PageLens server:", err);
  process.exit(1);
});
