import type { MedicalReport } from '@/types/ai';

export function downloadReportSummary(report: MedicalReport) {
  const lines: string[] = [
    'MediBridge AI — Medical Report Analysis Summary',
    `Generated: ${new Date().toISOString()}`,
    `File: ${report.fileName}`,
    `Report Type: ${report.reportType || 'Not specified'}`,
    `Facility: ${report.labOrFacilityName || 'Not specified'}`,
    `Report Date: ${report.reportDate || 'Not specified'}`,
    `Analysis Status: ${report.analysisStatus}`,
    '',
    'SUMMARY:',
    report.summary || 'No summary returned.',
    '',
    'EXTRACTED PARAMETERS:',
    ...(report.extractedMetrics.length > 0
      ? report.extractedMetrics.map(
          (m) =>
            `- ${m.parameterName}: ${m.value} ${m.unit || ''} (Ref: ${m.referenceRange || 'N/A'}) [${m.flag}]`,
        )
      : ['- No structured parameters extracted.']),
    '',
    'FINDINGS (extraction-based unless an AI explanation was validated):',
    ...(report.findings.length > 0
      ? report.findings.map((f) => `- ${f.title}: ${f.explanation}`)
      : ['- No additional findings recorded.']),
    '',
    'UNCLEAR DATA WARNINGS:',
    ...(report.unclearDataWarnings.length > 0
      ? report.unclearDataWarnings.map((w) => `- ${w}`)
      : ['- None reported.']),
    '',
    'CLINICAL DISCLAIMER:',
    report.disclaimer ||
      'This summary is informational only and does not constitute a medical diagnosis.',
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${report.fileName.replace(/\.pdf$/i, '')}-analysis-summary.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
