import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AuditRecord, PillarId } from '../types/audit';

type PdfWithTable = jsPDF & { lastAutoTable?: { finalY: number } };

const INK: [number, number, number] = [20, 19, 18];
const MUTED: [number, number, number] = [87, 83, 78];
const BORDER: [number, number, number] = [228, 226, 221];
const SOFT_BG: [number, number, number] = [248, 247, 244];
const ACCENT: [number, number, number] = [234, 88, 12];
const EMERALD: [number, number, number] = [21, 128, 61];
const AMBER: [number, number, number] = [154, 90, 19];
const CRIMSON: [number, number, number] = [180, 35, 24];

function scoreRgb(score: number | null): [number, number, number] {
  if (score === null) return MUTED;
  if (score >= 78) return EMERALD;
  if (score >= 58) return AMBER;
  return CRIMSON;
}

function severityRgb(severity: string): [number, number, number] {
  if (severity === 'critical' || severity === 'high') return CRIMSON;
  if (severity === 'medium') return AMBER;
  if (severity === 'low') return [71, 85, 105];
  return MUTED;
}

function lastY(doc: jsPDF, fallback: number): number {
  return (doc as PdfWithTable).lastAutoTable?.finalY ?? fallback;
}

function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y + needed > pageHeight - 18) {
    doc.addPage();
    return 18;
  }
  return y;
}

function drawSectionHeading(doc: jsPDF, title: string, subtitle: string, y: number): number {
  const startY = ensureSpace(doc, y, 22);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(14, startY, 196, startY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...INK);
  doc.text(title, 14, startY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  const lines = doc.splitTextToSize(subtitle, 182);
  doc.text(lines, 14, startY + 12);
  return startY + 12 + lines.length * 4 + 2;
}

export function exportAuditAsPdf(audit: AuditRecord): string {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // --- Cover Header Band ---
  doc.setFillColor(...INK);
  doc.rect(0, 0, pageWidth, 44, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(255, 154, 102);
  doc.text('PAGELENS TECHNICAL AUDIT REPORT', margin, 13);

  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  const titleLines = doc.splitTextToSize(audit.title || 'Website Audit', 132);
  doc.text(titleLines.slice(0, 2), margin, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(214, 211, 204);
  const urlLine = audit.targetUrl || `Input mode: ${audit.inputMode}`;
  doc.text(doc.splitTextToSize(urlLine, 132)[0] || '', margin, 34);
  doc.text(
    `Scanned ${new Date(audit.createdAt).toLocaleString()} · Rubric v${audit.scoringVersion}`,
    margin,
    39,
  );

  // Overall Score Box
  const overallColor = scoreRgb(audit.overallScore);
  doc.setFillColor(...overallColor);
  doc.roundedRect(156, 10, 40, 24, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(255, 255, 255);
  doc.text(audit.overallScore === null ? 'N/A' : String(audit.overallScore), 176, 22, { align: 'center' });
  doc.setFontSize(8.5);
  doc.text(
    audit.overallScore === null ? 'NOT SCORED' : `GRADE ${audit.overallGrade}`,
    176,
    29,
    { align: 'center' },
  );

  let y = 52;

  if (audit.commentarySource === 'fallback') {
    const noticeText =
      'AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.';
    const noticeLines = doc.splitTextToSize(noticeText, 174);
    const noticeH = Math.max(11, 5 + noticeLines.length * 4);
    doc.setFillColor(255, 249, 240);
    doc.setDrawColor(...AMBER);
    doc.roundedRect(margin, y, 182, noticeH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...AMBER);
    doc.text(noticeLines, margin + 4, y + 6);
    y += noticeH + 5;
  }

  // Executive Summary Card
  doc.setFillColor(...SOFT_BG);
  doc.setDrawColor(...BORDER);
  const summaryLines = doc.splitTextToSize(audit.executiveSummary, 174);
  const boxH = Math.max(18, 12 + summaryLines.length * 4.1);
  doc.roundedRect(margin, y, 182, boxH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...INK);
  doc.text(audit.verdictTitle || 'Audit Summary', margin + 4, y + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text(summaryLines, margin + 4, y + 11.5);
  y += boxH + 7;

  // --- Executive 4-Diagnostic KPI Strip (if available) ---
  const diag = audit.diagnostics;
  if (diag) {
    const cards = [
      {
        label: 'Rendering Speed',
        val: `${diag.renderingSpeed.score}/100`,
        sub: `LCP ${(diag.renderingSpeed.lcpMs / 1000).toFixed(2)}s · ${diag.renderingSpeed.source}`,
        color: scoreRgb(diag.renderingSpeed.score),
      },
      {
        label: 'Rendering Quality',
        val: `${diag.renderingQuality.score}/100`,
        sub: `Grade ${diag.renderingQuality.grade} · ${diag.renderingQuality.source}`,
        color: scoreRgb(diag.renderingQuality.score),
      },
      {
        label: 'RAM Consumption',
        val: diag.memory.usedJsHeapMb
          ? `${diag.memory.usedJsHeapMb.toFixed(1)} MB`
          : `~${diag.memory.estimatedTotalMb.toFixed(1)} MB`,
        sub: `${diag.memory.pressureLevel} pressure`,
        color: scoreRgb(diag.memory.score),
      },
      {
        label: 'Security Posture',
        val: `${diag.security.score}/100`,
        sub: `${diag.security.riskLevel} risk · ${diag.security.counts.critical + diag.security.counts.high} high/crit`,
        color: scoreRgb(diag.security.score),
      },
    ];
    const cardW = 43.25;
    const gap = 3;
    cards.forEach((c, idx) => {
      const cx = margin + idx * (cardW + gap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(cx, y, cardW, 20, 1.2, 1.2, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...MUTED);
      doc.text(c.label, cx + 3.2, y + 5.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...c.color);
      doc.text(c.val, cx + 3.2, y + 12.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(...MUTED);
      doc.text(c.sub, cx + 3.2, y + 17);
    });
    y += 27;
  }

  // --- 5-Pillar Scores & Vector Bar Chart ---
  y = drawSectionHeading(
    doc,
    'Five-Pillar Rubric Scores',
    'Deterministic weighted rubric scores derived from measured DOM, PageSpeed Insights, axe-core, and extension data.',
    y,
  );

  const pillarIds: PillarId[] = ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'];
  pillarIds.forEach((id) => {
    const p = audit.pillars[id];
    const barColor = scoreRgb(p.score);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(p.name, margin, y + 3.8);

    doc.setFillColor(239, 236, 230);
    doc.roundedRect(62, y, 102, 4.5, 1, 1, 'F');
    if (p.score !== null) {
      doc.setFillColor(...barColor);
      doc.roundedRect(62, y, Math.max(2, (102 * p.score) / 100), 4.5, 1, 1, 'F');
    }

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...barColor);
    doc.text(p.score === null ? 'N/A' : `${p.score} (${p.grade})`, 168, y + 3.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text(p.source, 196, y + 3.6, { align: 'right' });

    y += 7.5;
  });
  y += 2;

  autoTable(doc, {
    startY: y,
    head: [['Pillar', 'Score', 'Source', 'Key Summary']],
    body: pillarIds.map((id) => {
      const p = audit.pillars[id];
      return [p.name, p.score === null ? 'N/A' : `${p.score}/100 (${p.grade})`, p.source, p.summary];
    }),
    theme: 'grid',
    headStyles: { fillColor: INK, textColor: [255, 255, 255], fontSize: 8 },
    bodyStyles: { fontSize: 7.5, textColor: INK, cellPadding: 2.4 },
    columnStyles: {
      0: { cellWidth: 32, fontStyle: 'bold' },
      1: { cellWidth: 24 },
      2: { cellWidth: 20 },
      3: { cellWidth: 106 },
    },
    margin: { left: margin, right: margin },
  });
  y = lastY(doc, y) + 7;

  // --- Technical Diagnostics Sections ---
  if (diag) {
    // 1. Rendering Speed
    y = drawSectionHeading(doc, 'Real-Time Rendering Speed', diag.renderingSpeed.summary, y);
    autoTable(doc, {
      startY: y,
      head: [['Stage / Metric', 'Measured Value', 'Target', 'Status']],
      body: [
        ...diag.renderingSpeed.checks.map((c) => [
          c.label,
          c.value,
          c.target,
          c.status.toUpperCase(),
        ]),
        [
          'TTFB (First Byte)',
          `${diag.renderingSpeed.ttfbMs} ms`,
          '<= 800 ms',
          diag.renderingSpeed.ttfbMs <= 800 ? 'PASS' : 'WARN',
        ],
      ],
      theme: 'striped',
      headStyles: { fillColor: INK, textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 7.5, cellPadding: 2.2 },
      columnStyles: {
        0: { cellWidth: 68, fontStyle: 'bold' },
        1: { cellWidth: 42 },
        2: { cellWidth: 38 },
        3: { cellWidth: 34 },
      },
      didParseCell: (hook) => {
        if (hook.section === 'body' && hook.column.index === 3) {
          const val = String(hook.cell.raw);
          hook.cell.styles.textColor =
            val === 'PASS' ? EMERALD : val === 'WARN' ? AMBER : CRIMSON;
          hook.cell.styles.fontStyle = 'bold';
        }
      },
      margin: { left: margin, right: margin },
    });
    y = lastY(doc, y) + 5;

    // 2. Rendering Quality
    y = drawSectionHeading(doc, 'Rendering Quality & Asset Sharpness', diag.renderingQuality.summary, y);
    autoTable(doc, {
      startY: y,
      head: [['Quality Check', 'Value', 'Target', 'Status']],
      body: diag.renderingQuality.checks.map((c) => [
        c.label,
        c.value,
        c.target,
        c.status === 'not-applicable' ? 'N/A' : c.status.toUpperCase(),
      ]),
      theme: 'striped',
      headStyles: { fillColor: INK, textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 7.5, cellPadding: 2.2 },
      didParseCell: (hook) => {
        if (hook.section === 'body' && hook.column.index === 3) {
          const val = String(hook.cell.raw);
          hook.cell.styles.textColor =
            val === 'PASS' ? EMERALD : val === 'WARN' ? AMBER : val === 'N/A' ? MUTED : CRIMSON;
          hook.cell.styles.fontStyle = 'bold';
        }
      },
      margin: { left: margin, right: margin },
    });
    y = lastY(doc, y) + 5;

    // 3. RAM Consumption
    y = drawSectionHeading(doc, 'RAM Consumption & Memory Footprint', diag.memory.summary, y);
    autoTable(doc, {
      startY: y,
      head: [['Subsystem', 'Est. RAM (MB)', 'Share', 'Observed Detail']],
      body: diag.memory.breakdown.map((seg) => [
        seg.label,
        `${seg.mb.toFixed(2)} MB`,
        `${seg.sharePct}%`,
        seg.detail,
      ]),
      theme: 'grid',
      headStyles: { fillColor: INK, textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 7.5, cellPadding: 2.2 },
      columnStyles: {
        0: { cellWidth: 48, fontStyle: 'bold' },
        1: { cellWidth: 28 },
        2: { cellWidth: 18 },
        3: { cellWidth: 88 },
      },
      margin: { left: margin, right: margin },
    });
    y = lastY(doc, y) + 5;

    // 4. Cyber Threat Vulnerabilities & Security Headers
    y = drawSectionHeading(
      doc,
      'Passive Security & Vulnerability Posture',
      `${diag.security.summary} (Risk Level: ${diag.security.riskLevel} · Source: ${diag.security.source})`,
      y,
    );

    if (diag.security.vulnerabilities.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [['Severity', 'Finding', 'OWASP / CWE', 'Evidence & Remediation']],
        body: diag.security.vulnerabilities.map((v) => [
          v.severity.toUpperCase(),
          v.title,
          v.reference,
          `${v.evidence}\nFix: ${v.fix}`,
        ]),
        theme: 'grid',
        headStyles: { fillColor: INK, textColor: [255, 255, 255], fontSize: 7.8 },
        bodyStyles: { fontSize: 7.2, cellPadding: 2.2 },
        columnStyles: {
          0: { cellWidth: 18, fontStyle: 'bold' },
          1: { cellWidth: 42, fontStyle: 'bold' },
          2: { cellWidth: 28 },
          3: { cellWidth: 94 },
        },
        didParseCell: (hook) => {
          if (hook.section === 'body' && hook.column.index === 0) {
            hook.cell.styles.textColor = severityRgb(String(hook.cell.raw).toLowerCase());
          }
        },
        margin: { left: margin, right: margin },
      });
      y = lastY(doc, y) + 4;
    }

    autoTable(doc, {
      startY: y,
      head: [['Security Header', 'Status', 'Observed Value / Note']],
      body: diag.security.headers.map((h) => [
        h.name,
        h.status.toUpperCase(),
        h.value,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [68, 64, 60], textColor: [255, 255, 255], fontSize: 7.5 },
      bodyStyles: { fontSize: 7.1, cellPadding: 2 },
      columnStyles: {
        0: { cellWidth: 58, fontStyle: 'bold' },
        1: { cellWidth: 26 },
        2: { cellWidth: 98 },
      },
      didParseCell: (hook) => {
        if (hook.section === 'body' && hook.column.index === 1) {
          const val = String(hook.cell.raw);
          hook.cell.styles.textColor =
            val === 'PASS' ? EMERALD : val === 'WARN' ? AMBER : val === 'FAIL' ? CRIMSON : MUTED;
          hook.cell.styles.fontStyle = 'bold';
        }
      },
      margin: { left: margin, right: margin },
    });
    y = lastY(doc, y) + 6;
  }

  // --- Writing Style Signals Summary ---
  const styleScoreText =
    audit.originality.originalityScore === null
      ? 'Style Score: N/A (too little text)'
      : `Style Score: ${audit.originality.originalityScore}%`;
  const maxOverlapPct = audit.originality.webMatches?.length
    ? Math.max(...audit.originality.webMatches.map((m) => m.similarityPct))
    : 0;
  y = drawSectionHeading(
    doc,
    'Writing Style Signals',
    `${styleScoreText} · Verdict: ${audit.originality.verdict}`,
    y,
  );
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...INK);
  const scopeNote =
    audit.originality.writingStyleNote ||
    'These describe writing style. They cannot tell who or what wrote the text.';
  const scopeLines = doc.splitTextToSize(scopeNote, 182);
  doc.text(scopeLines, margin, y);
  y += scopeLines.length * 4 + 2;

  autoTable(doc, {
    startY: y,
    head: [['Writing Style Signal', 'Measurement']],
    body: [
      ['Sentence variety', `${audit.originality.burstinessScore}/100`],
      [
        `Vocabulary variety (${audit.originality.lexicalDiversityMethod || 'MATTR-100'})`,
        `${audit.originality.lexicalDiversity}%`,
      ],
      ['Stock phrases', `${audit.originality.clicheHits.length} matched`],
      ['Repeated phrases', `${audit.originality.repeatedPhraseCount} repeated 3-word phrase(s)`],
      [
        'Web overlap',
        audit.originality.webMatches?.length
          ? `${audit.originality.webMatches.length} match(es), max ${maxOverlapPct}%`
          : '0 matches above 30% threshold',
      ],
    ],
    theme: 'striped',
    headStyles: { fillColor: INK, textColor: [255, 255, 255], fontSize: 7.8 },
    bodyStyles: { fontSize: 7.4, textColor: INK, cellPadding: 2.1 },
    columnStyles: { 0: { cellWidth: 74, fontStyle: 'bold' }, 1: { cellWidth: 108 } },
    margin: { left: margin, right: margin },
  });
  y = lastY(doc, y) + 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  const disclaimerLines = doc.splitTextToSize(
    audit.originality.disclaimer ||
      'These describe writing style. They cannot tell who or what wrote the text.',
    182,
  );
  doc.text(disclaimerLines, margin, y);
  y += disclaimerLines.length * 3.8 + 4;

  // --- Priority Quick Wins ---
  if (audit.quickWins.length > 0) {
    y = drawSectionHeading(
      doc,
      'Priority Quick Fixes',
      'Highest-impact improvements ranked from measured audit signals.',
      y,
    );
    autoTable(doc, {
      startY: y,
      head: [['#', 'Recommended Action']],
      body: audit.quickWins.map((win, idx) => [String(idx + 1), win]),
      theme: 'plain',
      headStyles: { fillColor: ACCENT, textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8, textColor: INK, cellPadding: 2.4 },
      columnStyles: { 0: { cellWidth: 10, fontStyle: 'bold' }, 1: { cellWidth: 172 } },
      margin: { left: margin, right: margin },
    });
  }

  // --- Footer page numbers across every page ---
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    const pageH = doc.internal.pageSize.getHeight();
    doc.setDrawColor(...BORDER);
    doc.line(margin, pageH - 12, 196, pageH - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text('Generated by PageLens · Defensive Passive Audit & Measured Web Diagnostics', margin, pageH - 7.5);
    doc.text(`Page ${i} of ${totalPages}`, 196, pageH - 7.5, { align: 'right' });
  }

  const slug = audit.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'pagelens';
  const filename = `${slug}-pagelens-report.pdf`;
  doc.save(filename);
  return filename;
}
