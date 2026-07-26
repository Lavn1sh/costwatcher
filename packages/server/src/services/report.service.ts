import PDFDocument from 'pdfkit';
import { Writable } from 'stream';

export class ReportService {
  /**
   * Generates a Monthly Summary PDF and pipes it to a writable stream (e.g. HTTP response).
   */
  static generatePDF(stream: Writable, data: any) {
    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(stream);

    // Header
    doc
      .fillColor('#444444')
      .fontSize(20)
      .text('CostWatcher Monthly Report', { align: 'center' })
      .fontSize(10)
      .text(`Generated on ${new Date().toLocaleString()}`, { align: 'center' })
      .moveDown(2);

    // Summary Section
    doc
      .fillColor('#000000')
      .fontSize(16)
      .text('Executive Summary', { underline: true })
      .moveDown(0.5)
      .fontSize(12)
      .text(`Total Spend: $${data.totalSpend.toFixed(2)}`)
      .text(`Forecasted Month-End Spend: $${data.forecastedSpend.toFixed(2)}`)
      .text(`Total Requests: ${data.totalRequests}`)
      .moveDown(2);

    // Top Teams
    doc
      .fontSize(16)
      .text('Top Spending Teams', { underline: true })
      .moveDown(0.5);
    
    if (data.topTeams && data.topTeams.length > 0) {
      data.topTeams.forEach((t: any) => {
        doc
          .fontSize(12)
          .text(`${t.team_name}: $${parseFloat(t.cost).toFixed(2)} (${t.request_count} reqs)`);
      });
    } else {
      doc.fontSize(12).text('No team data available.');
    }
    doc.moveDown(2);

    // Top Models
    doc
      .fontSize(16)
      .text('Top Models', { underline: true })
      .moveDown(0.5);
    
    if (data.topModels && data.topModels.length > 0) {
      data.topModels.forEach((m: any) => {
        doc
          .fontSize(12)
          .text(`${m.model}: $${parseFloat(m.cost).toFixed(2)} (${m.request_count} reqs)`);
      });
    } else {
      doc.fontSize(12).text('No model data available.');
    }

    // Footer
    doc
      .moveDown(5)
      .fontSize(10)
      .fillColor('#888888')
      .text('Powered by CostWatcher SaaS', { align: 'center' });

    doc.end();
  }
}
