import PDFDocument from 'pdfkit';
import { Writable } from 'stream';

export interface ExecutiveReportData {
  organizationName: string;
  scopeLabel: string;
  periodLabel: string;
  totalSpend: number;
  forecastedSpend: number;
  totalRequests: number;
  cacheHitRate: number;
  topTeams: {
    team_name: string;
    cost: number | string;
    request_count: number | string;
    budget_amount?: number | string | null;
  }[];
  providers: {
    provider_name: string;
    cost: number | string;
    request_count: number | string;
  }[];
  topModels: {
    model: string;
    cost: number | string;
    request_count: number | string;
  }[];
  activeAlerts: {
    severity: string;
    title: string;
    status: string;
    created_at: string | Date;
  }[];
}

const COLORS = {
  navy: '#0f172a',
  slateDark: '#1e293b',
  slateMuted: '#64748b',
  border: '#e2e8f0',
  surfaceLight: '#f8fafc',
  zebra: '#f1f5f9',
  emerald: '#10b981',
  blue: '#3b82f6',
  amber: '#f59e0b',
  red: '#ef4444',
  white: '#ffffff',
  text: '#0f172a',
};

function fmtCurrency(val: number): string {
  return `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtPercent(part: number, total: number): string {
  if (total <= 0) return '0.0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

export class ReportService {
  /**
   * Generates a styled, executive-grade Monthly FinOps PDF report and pipes it to a writable stream.
   */
  static generatePDF(stream: Writable, data: ExecutiveReportData) {
    const doc = new PDFDocument({
      size: 'LETTER',
      margin: 42,
      bufferPages: true,
      info: {
        Title: `CostWatcher FinOps Report — ${data.organizationName}`,
        Author: 'CostWatcher',
      },
    });
    doc.pipe(stream);

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const margin = 42;
    const contentWidth = pageWidth - margin * 2;

    const ensureSpace = (neededHeight: number) => {
      if (doc.y + neededHeight > pageHeight - 64) {
        doc.addPage();
        doc.y = margin;
      }
    };

    const drawSectionHeading = (title: string, subtitle?: string) => {
      ensureSpace(44);
      const y = doc.y;
      doc.rect(margin, y + 2, 4, 15).fill(COLORS.emerald);
      doc
        .fillColor(COLORS.navy)
        .font('Helvetica-Bold')
        .fontSize(13)
        .text(title, margin + 12, y, { width: contentWidth - 12 });
      if (subtitle) {
        doc
          .fillColor(COLORS.slateMuted)
          .font('Helvetica')
          .fontSize(8.5)
          .text(subtitle, margin + 12, doc.y + 1, { width: contentWidth - 12 });
      }
      doc.moveDown(0.7);
    };

    // -------------------------------------------------------------------------
    // 1. HEADER BANNER
    // -------------------------------------------------------------------------
    doc.rect(0, 0, pageWidth, 104).fill(COLORS.navy);
    doc.rect(0, 104, pageWidth, 4).fill(COLORS.emerald);

    doc
      .fillColor(COLORS.emerald)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text('COSTWATCHER FINOPS REPORT', margin, 22, { characterSpacing: 1.2 });

    doc
      .fillColor(COLORS.white)
      .font('Helvetica-Bold')
      .fontSize(21)
      .text(data.organizationName || 'Organization Spend Summary', margin, 38, { width: contentWidth - 180 });

    doc
      .fillColor('#cbd5e1')
      .font('Helvetica')
      .fontSize(9.5)
      .text(`${data.periodLabel}  •  Scope: ${data.scopeLabel}`, margin, 68);

    // Right metadata block in header
    const generatedLabel = new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    doc
      .fillColor('#94a3b8')
      .font('Helvetica')
      .fontSize(8.5)
      .text('GENERATED', pageWidth - margin - 140, 32, { width: 140, align: 'right' });
    doc
      .fillColor(COLORS.white)
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .text(generatedLabel, pageWidth - margin - 140, 45, { width: 140, align: 'right' });

    doc.y = 128;

    // -------------------------------------------------------------------------
    // 2. KPI SUMMARY CARDS (4-column row)
    // -------------------------------------------------------------------------
    const kpiCards = [
      {
        label: 'MONTH-TO-DATE SPEND',
        value: fmtCurrency(data.totalSpend),
        sub: data.periodLabel,
        accent: COLORS.emerald,
      },
      {
        label: 'FORECASTED MONTH-END',
        value: fmtCurrency(data.forecastedSpend),
        sub: 'Linear + SES trajectory',
        accent: COLORS.blue,
      },
      {
        label: 'TOTAL REQUESTS',
        value: Number(data.totalRequests || 0).toLocaleString('en-US'),
        sub: 'Proxied API calls',
        accent: COLORS.slateDark,
      },
      {
        label: 'CACHE HIT RATE',
        value: `${Number(data.cacheHitRate || 0).toFixed(1)}%`,
        sub: 'Served at $0.00 cost',
        accent: COLORS.amber,
      },
    ];

    const gap = 10;
    const cardW = (contentWidth - gap * 3) / 4;
    const cardH = 68;
    const kpiY = doc.y;

    kpiCards.forEach((card, idx) => {
      const x = margin + idx * (cardW + gap);
      doc
        .roundedRect(x, kpiY, cardW, cardH, 6)
        .fillAndStroke(COLORS.surfaceLight, COLORS.border);
      doc.rect(x, kpiY, cardW, 3).fill(card.accent);

      doc
        .fillColor(COLORS.slateMuted)
        .font('Helvetica-Bold')
        .fontSize(7)
        .text(card.label, x + 10, kpiY + 12, { width: cardW - 20 });

      doc
        .fillColor(COLORS.navy)
        .font('Helvetica-Bold')
        .fontSize(15)
        .text(card.value, x + 10, kpiY + 26, { width: cardW - 20 });

      doc
        .fillColor(COLORS.slateMuted)
        .font('Helvetica')
        .fontSize(7.5)
        .text(card.sub, x + 10, kpiY + 48, { width: cardW - 20 });
    });

    doc.y = kpiY + cardH + 22;

    // -------------------------------------------------------------------------
    // 3. TEAM SPEND & BUDGET UTILIZATION (with horizontal visual bars)
    // -------------------------------------------------------------------------
    if (data.topTeams && data.topTeams.length > 0) {
      drawSectionHeading(
        'Team Spend & Monthly Budget Utilization',
        'Comparison of actual spend against configured monthly team limits'
      );

      const maxTeamCost = Math.max(
        1,
        ...data.topTeams.map((t) => Math.max(Number(t.cost || 0), Number(t.budget_amount || 0)))
      );

      data.topTeams.forEach((team) => {
        ensureSpace(38);
        const cost = Number(team.cost || 0);
        const budget = team.budget_amount ? Number(team.budget_amount) : 0;
        const reqs = Number(team.request_count || 0);
        const utilPct = budget > 0 ? (cost / budget) * 100 : null;
        const barFillColor =
          utilPct !== null
            ? utilPct >= 100
              ? COLORS.red
              : utilPct >= 80
                ? COLORS.amber
                : COLORS.emerald
            : COLORS.blue;

        const rowY = doc.y;
        doc
          .fillColor(COLORS.navy)
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .text(team.team_name, margin, rowY, { width: 220 });

        const rightText =
          budget > 0
            ? `${fmtCurrency(cost)} / ${fmtCurrency(budget)} (${utilPct!.toFixed(0)}%)  •  ${reqs.toLocaleString()} reqs`
            : `${fmtCurrency(cost)} (${fmtPercent(cost, data.totalSpend)})  •  ${reqs.toLocaleString()} reqs`;

        doc
          .fillColor(COLORS.slateMuted)
          .font('Helvetica')
          .fontSize(8.5)
          .text(rightText, margin + 200, rowY + 1, { width: contentWidth - 200, align: 'right' });

        // Visual progress / spend bar
        const barY = rowY + 15;
        const barH = 7;
        doc.roundedRect(margin, barY, contentWidth, barH, 3.5).fill(COLORS.zebra);
        const fillRatio = budget > 0 ? Math.min(1, cost / budget) : Math.min(1, cost / maxTeamCost);
        if (fillRatio > 0) {
          doc.roundedRect(margin, barY, Math.max(6, contentWidth * fillRatio), barH, 3.5).fill(barFillColor);
        }

        doc.y = barY + barH + 12;
      });
      doc.moveDown(0.5);
    }

    // Helper for clean zebra-striped tables
    const drawTable = (
      columns: { header: string; width: number; align?: 'left' | 'right' }[],
      rows: string[][]
    ) => {
      ensureSpace(46);
      const headerY = doc.y;
      const rowH = 22;

      doc.rect(margin, headerY, contentWidth, rowH).fill(COLORS.slateDark);
      let cursorX = margin + 8;
      columns.forEach((col) => {
        doc
          .fillColor(COLORS.white)
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .text(col.header, cursorX, headerY + 7, { width: col.width - 16, align: col.align || 'left' });
        cursorX += col.width;
      });
      doc.y = headerY + rowH;

      rows.forEach((cells, idx) => {
        ensureSpace(rowH + 4);
        const rY = doc.y;
        if (idx % 2 === 1) {
          doc.rect(margin, rY, contentWidth, rowH).fill(COLORS.surfaceLight);
        }
        doc
          .moveTo(margin, rY + rowH)
          .lineTo(margin + contentWidth, rY + rowH)
          .lineWidth(0.5)
          .strokeColor(COLORS.border)
          .stroke();

        let cx = margin + 8;
        columns.forEach((col, cIdx) => {
          doc
            .fillColor(cIdx === 0 ? COLORS.navy : COLORS.slateDark)
            .font(cIdx === 0 ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(8.5)
            .text(cells[cIdx] ?? '', cx, rY + 7, { width: col.width - 16, align: col.align || 'left' });
          cx += col.width;
        });
        doc.y = rY + rowH;
      });

      doc.moveDown(1);
    };

    // -------------------------------------------------------------------------
    // 4. PROVIDER BREAKDOWN TABLE
    // -------------------------------------------------------------------------
    if (data.providers && data.providers.length > 0) {
      drawSectionHeading('Provider Spend Breakdown', 'Cost and request volume across connected AI providers');
      drawTable(
        [
          { header: 'Provider', width: contentWidth * 0.42 },
          { header: 'Requests', width: contentWidth * 0.18, align: 'right' },
          { header: 'Share', width: contentWidth * 0.18, align: 'right' },
          { header: 'Total Cost', width: contentWidth * 0.22, align: 'right' },
        ],
        data.providers.map((p) => {
          const cost = Number(p.cost || 0);
          return [
            p.provider_name,
            Number(p.request_count || 0).toLocaleString('en-US'),
            fmtPercent(cost, data.totalSpend),
            fmtCurrency(cost),
          ];
        })
      );
    }

    // -------------------------------------------------------------------------
    // 5. TOP MODELS TABLE
    // -------------------------------------------------------------------------
    drawSectionHeading('Top Models by Cost', 'Highest-spend LLM models in the current billing period');
    if (data.topModels && data.topModels.length > 0) {
      drawTable(
        [
          { header: 'Model', width: contentWidth * 0.46 },
          { header: 'Requests', width: contentWidth * 0.16, align: 'right' },
          { header: 'Share', width: contentWidth * 0.16, align: 'right' },
          { header: 'Total Cost', width: contentWidth * 0.22, align: 'right' },
        ],
        data.topModels.map((m) => {
          const cost = Number(m.cost || 0);
          return [
            m.model || 'unknown',
            Number(m.request_count || 0).toLocaleString('en-US'),
            fmtPercent(cost, data.totalSpend),
            fmtCurrency(cost),
          ];
        })
      );
    } else {
      doc
        .fillColor(COLORS.slateMuted)
        .font('Helvetica')
        .fontSize(9)
        .text('No model usage recorded for this period yet.', margin, doc.y);
      doc.moveDown(1);
    }

    // -------------------------------------------------------------------------
    // 6. ACTIVE ALERTS SUMMARY
    // -------------------------------------------------------------------------
    if (data.activeAlerts && data.activeAlerts.length > 0) {
      drawSectionHeading('Recent Active Alerts & Anomalies', 'Open or acknowledged alerts requiring attention');
      data.activeAlerts.forEach((a) => {
        ensureSpace(34);
        const y = doc.y;
        const sev = (a.severity || 'info').toLowerCase();
        const badgeColor =
          sev === 'critical' || sev === 'high'
            ? COLORS.red
            : sev === 'warning' || sev === 'medium'
              ? COLORS.amber
              : COLORS.blue;

        doc.roundedRect(margin, y, contentWidth, 26, 4).fillAndStroke(COLORS.surfaceLight, COLORS.border);
        doc.rect(margin, y, 4, 26).fill(badgeColor);

        doc
          .fillColor(badgeColor)
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .text(sev.toUpperCase(), margin + 12, y + 9, { width: 58 });

        doc
          .fillColor(COLORS.navy)
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .text(a.title, margin + 72, y + 8, { width: contentWidth - 175 });

        doc
          .fillColor(COLORS.slateMuted)
          .font('Helvetica')
          .fontSize(8)
          .text(
            `${a.status.toUpperCase()} • ${new Date(a.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
            pageWidth - margin - 105,
            y + 9,
            { width: 95, align: 'right' }
          );

        doc.y = y + 32;
      });
    }

    // -------------------------------------------------------------------------
    // 7. FOOTERS WITH PAGE NUMBERS ON EVERY PAGE
    // -------------------------------------------------------------------------
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const footerY = pageHeight - 36;
      doc
        .moveTo(margin, footerY - 6)
        .lineTo(pageWidth - margin, footerY - 6)
        .lineWidth(0.5)
        .strokeColor(COLORS.border)
        .stroke();

      doc
        .fillColor(COLORS.slateMuted)
        .font('Helvetica')
        .fontSize(8)
        .text('CostWatcher FinOps • Confidential Internal Report', margin, footerY, {
          width: contentWidth / 2,
          lineBreak: false,
        });

      doc
        .fillColor(COLORS.slateMuted)
        .font('Helvetica')
        .fontSize(8)
        .text(`Page ${i + 1} of ${range.count}`, margin + contentWidth / 2, footerY, {
          width: contentWidth / 2,
          align: 'right',
          lineBreak: false,
        });
    }

    doc.end();
  }
}
