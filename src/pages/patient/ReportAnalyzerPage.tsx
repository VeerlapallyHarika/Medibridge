import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSearch,
  FileText,
  HelpCircle,
  UploadCloud,
  X,
} from 'lucide-react';
import { patientService } from '@/services/api/patientService';
import type { MedicalReport } from '@/types/ai';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { MedicalDisclaimerBanner } from '@/components/common/MedicalDisclaimerBanner';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/components/ui/toast';
import { cn, formatDate, formatFileSize } from '@/lib/utils';

const MAX_PDF_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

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

export function ReportAnalyzerPage() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [reportType, setReportType] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [analyzedReport, setAnalyzedReport] = useState<MedicalReport | null>(null);
  const [aiConsentGranted, setAiConsentGranted] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { toast } = useToast();

  const validateAndSelectFile = (file: File | undefined) => {
    setValidationError(null);
    setApiError(null);
    if (!file) return;

    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setValidationError('Only PDF medical reports (.pdf) are supported.');
      setSelectedFile(null);
      return;
    }

    if (file.size === 0) {
      setValidationError('The selected PDF file appears to be empty.');
      setSelectedFile(null);
      return;
    }

    if (file.size > MAX_PDF_SIZE_BYTES) {
      setValidationError('File exceeds the 15 MB maximum upload limit.');
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  };

  const handleAnalyze = async () => {
    if (!selectedFile) {
      setValidationError('Please select a valid PDF medical report first.');
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setApiError(null);

    try {
      const report = await patientService.uploadAndAnalyzeReport(
        selectedFile,
        reportType.trim() || undefined,
        (percent) => setUploadProgress(percent),
        aiConsentGranted,
      );
      setAnalyzedReport(report);
      toast({
        variant: 'success',
        title: 'Report analysis completed',
        description: `Extracted details from ${report.fileName}.`,
      });
    } catch (err) {
      const parsed = err as ApiError;
      setApiError(parsed.message || 'Unable to upload and analyze the selected report.');
    } finally {
      setIsUploading(false);
    }
  };

  const allRangesParsed = analyzedReport
    ? analyzedReport.extractedMetrics.length > 0 &&
      analyzedReport.extractedMetrics.every(
        (m) => Boolean(m.referenceRange && m.referenceRange.trim().length > 0) && m.flag !== 'UNCLEAR',
      )
    : false;
  const outOfRangeCount = allRangesParsed
    ? (analyzedReport?.extractedMetrics.filter((m) => m.flag === 'HIGH' || m.flag === 'LOW' || m.flag === 'CRITICAL').length ?? 0)
    : null;
  const aiNotUsed = analyzedReport?.unclearDataWarnings.some((w) =>
    /AI explanation was not (requested|generated|available)/i.test(w),
  ) ?? false;
  const aiExplanationUsed =
    !aiNotUsed &&
    (analyzedReport?.summary?.startsWith('AI-generated explanation (grounded in extracted report values only):') ?? false);
  const isPartialExtraction =
    analyzedReport?.analysisStatus === 'PARTIAL_EXTRACTION' || analyzedReport?.analysisStatus === 'FAILED';
  const missingFieldMetrics =
    analyzedReport?.extractedMetrics.filter(
      (m) => !m.referenceRange || m.referenceRange.trim().length === 0 || m.flag === 'UNCLEAR',
    ) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Medical Report Analyzer"
        description="Upload laboratory or diagnostic PDFs to review extracted parameters, plain-language explanations, and unclear-data warnings."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link to="/patient/reports">View My Reports</Link>
          </Button>
        }
      />

      <MedicalDisclaimerBanner compact />

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Upload PDF Medical Report</CardTitle>
          <CardDescription>
            Accepted format: PDF up to 15 MB. Scanned or low-contrast reports will surface
            unclear-data warnings when values cannot be verified.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div
            role="button"
            tabIndex={0}
            aria-label="Drag and drop PDF file or click to browse"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              validateAndSelectFile(e.dataTransfer.files[0]);
            }}
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors',
              isDragging
                ? 'border-teal-500 bg-teal-50/50'
                : 'border-navy-200 bg-muted/20 hover:border-teal-400 hover:bg-muted/40',
            )}
          >
            <UploadCloud className="mb-3 h-10 w-10 text-teal-600" aria-hidden="true" />
            <p className="text-sm font-semibold text-navy-900">
              Drag and drop your PDF report here, or click to select
            </p>
            <p className="mt-1 text-xs text-muted-foreground">PDF only &middot; Maximum 15 MB</p>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => validateAndSelectFile(e.target.files?.[0])}
            />
          </div>

          {selectedFile && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50/40 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-navy-900">{selectedFile.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatFileSize(selectedFile.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                disabled={isUploading}
                className="rounded-md p-1 text-muted-foreground hover:bg-white hover:text-navy-900"
                aria-label="Remove selected file"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="report-type">Report Category (Optional)</Label>
              <Input
                id="report-type"
                placeholder="e.g., Complete Blood Count, Lipid Panel, Thyroid"
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
                disabled={isUploading}
              />
            </div>
            <div className="space-y-3">
              <label className="flex items-start gap-2 text-xs text-navy-800">
                <Checkbox
                  checked={aiConsentGranted}
                  onCheckedChange={(checked) => setAiConsentGranted(Boolean(checked))}
                  disabled={isUploading}
                />
                <span>
                  I consent to MediBridge AI processing extracted report data for a plain-language explanation (only minimum necessary data; not a diagnosis).
                </span>
              </label>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void handleAnalyze()}
                isLoading={isUploading}
                disabled={!selectedFile}
              >
                <FileSearch className="h-4 w-4" aria-hidden="true" />
                Upload &amp; Analyze Report
              </Button>
            </div>
          </div>

          {isUploading && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Uploading and extracting structured clinical data...</span>
                <span>{uploadProgress}%</span>
              </div>
              <Progress value={uploadProgress} />
            </div>
          )}

          {validationError && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Invalid File</AlertTitle>
              <AlertDescription>{validationError}</AlertDescription>
            </Alert>
          )}

          {apiError && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Analysis Unavailable</AlertTitle>
              <AlertDescription>{apiError}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {analyzedReport && (
        <div className="space-y-5">
          {isPartialExtraction && (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Partial Extraction — Verify Before Use</AlertTitle>
              <AlertDescription>
                <p>
                  Some report fields could not be fully extracted or confidently compared. Review the
                  original PDF before making decisions.
                </p>
                {missingFieldMetrics.length > 0 ? (
                  <p className="mt-1">
                    <span className="font-medium">Fields requiring verification:</span>{' '}
                    {missingFieldMetrics
                      .map((m) => `${m.parameterName} (reference range missing or unclear)`)
                      .join('; ')}
                    .
                  </p>
                ) : analyzedReport.extractedMetrics.length === 0 ? (
                  <p className="mt-1">
                    No structured lab parameters were confidently extracted; all values require manual
                    verification.
                  </p>
                ) : null}
                {outOfRangeCount === null && analyzedReport.extractedMetrics.length > 0 && (
                  <p className="mt-1">
                    Out-of-range counts are not shown because not all values and reference ranges were
                    successfully parsed and compared.
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {analyzedReport.unclearDataWarnings.length > 0 && (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Unclear-Data Warnings</AlertTitle>
              <AlertDescription>
                <ul className="mt-1 list-disc space-y-1 pl-4">
                  {analyzedReport.unclearDataWarnings.map((warning, idx) => (
                    <li key={idx}>{warning}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          <Card className="shadow-card">
            <CardHeader className="flex flex-col gap-3 border-b border-border/70 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>{analyzedReport.fileName}</CardTitle>
                  <StatusBadge status={analyzedReport.analysisStatus} />
                </div>
                <CardDescription className="mt-1">
                  {analyzedReport.reportType || 'Medical Report'}
                  {analyzedReport.labOrFacilityName
                    ? ` · ${analyzedReport.labOrFacilityName}`
                    : ''}
                  {analyzedReport.reportDate
                    ? ` · Report Date: ${formatDate(analyzedReport.reportDate)}`
                    : ''}
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadReportSummary(analyzedReport)}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Download Summary
              </Button>
            </CardHeader>

            <CardContent className="space-y-6 pt-5">
              {analyzedReport.summary && (
                <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-navy-900">
                  {analyzedReport.summary}
                </div>
              )}

              <div>
                <h3 className="mb-3 text-sm font-semibold text-navy-900">
                  Extracted Values, Units &amp; Reference Ranges
                </h3>
                {analyzedReport.extractedMetrics.length > 0 ? (
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase text-muted-foreground">
                        <tr>
                          <th className="px-4 py-3">Parameter</th>
                          <th className="px-4 py-3">Value</th>
                          <th className="px-4 py-3">Unit</th>
                          <th className="px-4 py-3">Reference Range</th>
                          <th className="px-4 py-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-white">
                        {analyzedReport.extractedMetrics.map((metric) => (
                          <tr key={metric.id}>
                            <td className="px-4 py-3 font-medium text-navy-900">
                              <p>{metric.parameterName}</p>
                              {metric.plainLanguageNote && (
                                <p className="mt-0.5 text-xs font-normal text-muted-foreground">
                                  {metric.plainLanguageNote}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 font-semibold text-navy-900">
                              {metric.value}
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">
                              {metric.unit || '—'}
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">
                              {metric.referenceRange || 'Not provided'}
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge status={metric.flag} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No structured numeric lab parameters were extracted from this document.
                  </p>
                )}
              </div>

              {analyzedReport.findings.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-navy-900">
                    {aiExplanationUsed ? 'AI-Generated Explanation (Validated)' : 'Extraction Findings (No AI Explanation)'}
                  </h3>
                  {!aiExplanationUsed && (
                    <p className="text-xs text-muted-foreground">
                      These findings are based on local document extraction only. No validated AI explanation was received for this report.
                    </p>
                  )}
                  <div className="grid gap-3 md:grid-cols-2">
                    {analyzedReport.findings.map((finding, idx) => (
                      <div key={idx} className="rounded-xl border border-border p-4 text-sm">
                        <div className="flex items-center gap-2">
                          {finding.attentionRequired ? (
                            <AlertTriangle
                              className="h-4 w-4 shrink-0 text-amber-600"
                              aria-hidden="true"
                            />
                          ) : (
                            <CheckCircle2
                              className="h-4 w-4 shrink-0 text-teal-600"
                              aria-hidden="true"
                            />
                          )}
                          <h4 className="font-semibold text-navy-900">{finding.title}</h4>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                          {finding.explanation}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {analyzedReport.recommendedQuestionsForDoctor &&
                analyzedReport.recommendedQuestionsForDoctor.length > 0 && (
                  <div className="rounded-xl border border-border bg-muted/20 p-4">
                    <h3 className="text-sm font-semibold text-navy-900">
                      Questions to Discuss with Your Doctor
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-navy-800">
                      {analyzedReport.recommendedQuestionsForDoctor.map((q, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <HelpCircle
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600"
                            aria-hidden="true"
                          />
                          <span>{q}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
