import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AuditRecord, PillarId } from '../src/types/audit.ts';

type PdfWithTable = jsPDF & { lastAutoTable?: { finalY: number } };

const INK: [number, number, number] = [36, 16, 22];
const BURGUNDY: [number, number, number] = [82, 27, 41];
const MUTED: [number, number, number] = [90, 63, 71];
const BORDER: [number, number, number] = [221, 208, 194];
const EMERALD: [number, number, number] = [5, 150, 105];
const AMBER: [number, number, number] = [180, 83, 9];
const CRIMSON: [number, number, number] = [190, 18, 60];

function scoreRgb(score: number | null): [number, number, number] {
  if (score === null) return MUTED;
  if (score >= 78) return EMERALD;
  if (score >= 58) return AMBER;
  return CRIMSON;
}

export function buildAuditReportPdfBuffer(
  audit: AuditRecord,
  scoreDrop?: { previousScore: number; currentScore: number; drop: number },
): Buffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Header band
  doc.setFillColor(...BURGUNDY);
  doc.rect(0, 0, pageWidth, 42, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(255, 249, 240);
  doc.text('PAGELENS SCHEDULED MONITORING REPORT', margin, 12);

  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  const titleLines = doc.splitTextToSize(audit.title || 'Website Audit', 132);
  doc.text(titleLines.slice(0, 2), margin, 21);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(238, 222, 226);
  const urlLine = audit.targetUrl || `Input mode: ${audit.inputMode}`;
  doc.text(doc.splitTextToSize(urlLine, 132)[0] || '', margin, 32);
  doc.text(
    `Scanned ${new Date(audit.createdAt).toUTCString()} · Rubric v${audit.scoringVersion}`,
    margin,
    37,
  );

  // Overall score badge
  doc.setFillColor(...scoreRgb(audit.overallScore));
  doc.roundedRect(156, 9, 40, 24, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text(audit.overallScore === null ? 'N/A' : String(audit.overallScore), 176, 21, { align: 'center' });
  doc.setFontSize(8.5);
  doc.text(
    audit.overallScore === null ? 'NOT SCORED' : `GRADE ${audit.overallGrade}`,
    176,
    28,
    { align: 'center' },
  );

  let y = 50;

  if (scoreDrop) {
    doc.setFillColor(255, 241, 242);
    doc.setDrawColor(...CRIMSON);
    doc.roundedRect(margin, y, 182, 13, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...CRIMSON);
    doc.text(
      `SCORE DROP WARNING: Overall score fell ${scoreDrop.drop} points (${scoreDrop.previousScore} -> ${scoreDrop.currentScore}) on Rubric v${audit.scoringVersion}.`,
      margin + 4,
      y + 8,
    );
    y += 18;
  }

  if (audit.commentarySource === 'fallback') {
    const notice =
      'AI commentary was unavailable. This text was generated from rule-based checks. Scores are not affected.';
    const noticeLines = doc.splitTextToSize(notice, 174);
    const boxH = Math.max(11, 5 + noticeLines.length * 4);
    doc.setFillColor(255, 249, 240);
    doc.setDrawColor(...AMBER);
    doc.roundedRect(margin, y, 182, boxH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...AMBER);
    doc.text(noticeLines, margin + 4, y + 6);
    y += boxH + 5;
  }

  // Executive summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...INK);
  doc.text(audit.verdictTitle || 'Audit Summary', margin, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  const summaryLines = doc.splitTextToSize(audit.executiveSummary || 'No summary provided.', 182);
  doc.text(summaryLines, margin, y);
  y += summaryLines.length * 4.5 + 5;

  // 5-Pillar Scores Table
  const pillarOrder: PillarId[] = ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'];
  const pillarRows = pillarOrder.map((id) => {
    const p = audit.pillars[id];
    const failedCount = (p.checks || []).filter((c) => c.status === 'fail').length;
    return [
      p.name,
      p.score === null ? 'N/A' : `${p.score}/100 (${p.grade})`,
      p.source.toUpperCase(),
      failedCount === 0 ? 'All applicable passed/warned' : `${failedCount} failed check(s)`,
    ];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Pillar', 'Score', 'Source', 'Check Status']],
    body: pillarRows,
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: INK,
      lineColor: BORDER,
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: BURGUNDY,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [250, 245, 238],
    },
  });

  y = ((doc as PdfWithTable).lastAutoTable?.finalY ?? y + 40) + 8;

  // Top Quick Wins
  const quickWins = (audit.quickWins || []).slice(0, 6);
  if (quickWins.length > 0) {
    if (y > 245) {
      doc.addPage();
      y = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...INK);
    doc.text('Priority Recommendations', margin, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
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

  return Buffer.from(doc.output('arraybuffer'));
}
