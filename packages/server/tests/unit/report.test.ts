import { describe, it, expect } from 'vitest';
import { PassThrough } from 'stream';
import { ReportService, ExecutiveReportData } from '../../src/services/report.service';

describe('ReportService', () => {
  it('generates a valid PDF binary stream for executive FinOps reports', async () => {
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));

    const done = new Promise<Buffer>((resolve, reject) => {
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });

    const sampleData: ExecutiveReportData = {
      organizationName: 'Acme Corp',
      scopeLabel: 'Organization-Wide',
      periodLabel: 'December 2026',
      totalSpend: 4215.5,
      forecastedSpend: 6890.0,
      totalRequests: 14250,
      cacheHitRate: 18.4,
      topTeams: [
        { team_name: 'Engineering', cost: 2800.25, request_count: 8500, budget_amount: 4500 },
        { team_name: 'Marketing', cost: 640.0, request_count: 2100, budget_amount: 600 },
      ],
      providers: [
        { provider_name: 'OpenAI', cost: 2500.0, request_count: 9000 },
        { provider_name: 'Anthropic', cost: 1715.5, request_count: 5250 },
      ],
      topModels: [
        { model: 'gpt-4o', cost: 1900.0, request_count: 6500 },
        { model: 'claude-3-5-sonnet', cost: 1715.5, request_count: 5250 },
      ],
      activeAlerts: [
        {
          severity: 'critical',
          title: 'Marketing Budget Exhausted',
          status: 'open',
          created_at: new Date().toISOString(),
        },
      ],
    };

    ReportService.generatePDF(stream, sampleData);
    const pdfBuffer = await done;

    expect(pdfBuffer.length).toBeGreaterThan(1500);
    expect(pdfBuffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });
});
