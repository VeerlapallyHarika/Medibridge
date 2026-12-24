import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  Download,
  Eye,
  FileText,
  FolderHeart,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { MedicalReport } from '@/types/ai';
import type { ApiError } from '@/types/common';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { downloadReportSummary } from '@/lib/reportUtils';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { cn, formatDate, formatFileSize } from '@/lib/utils';

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const REPORT_TYPE_OPTIONS = [
  'Complete Blood Count (CBC)',
  'Lipid Panel',
  'Thyroid Profile',
  'Metabolic Panel',
  'HbA1c / Glucose',
  'Urinalysis',
  'Imaging / Radiology',
  'Other',
];

export function MyReportsPage() {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [selectedReport, setSelectedReport] = useState<MedicalReport | null>(null);
  const [reportToDelete, setReportToDelete] = useState<MedicalReport | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Direct PDF upload state (uses existing patientService.uploadAndAnalyzeReport API)
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadType, setUploadType] = useState<string>('');
  const [aiConsent, setAiConsent] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      patientService.getReports({
        query: appliedQuery || undefined,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        pageSize: 50,
      }),
    [appliedQuery, statusFilter],
  );

  const allReports = useMemo(() => data?.items ?? [], [data]);
  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const report of allReports) {
      if (report.reportType) set.add(report.reportType);
    }
    return Array.from(set).sort();
  }, [allReports]);

  const filteredReports = useMemo(() => {
    if (typeFilter === 'ALL') return allReports;
    return allReports.filter((r) => (r.reportType || '') === typeFilter);
  }, [allReports, typeFilter]);

  const validateFile = (file: File | undefined) => {
    setUploadError(null);
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setUploadError('Only PDF medical reports (.pdf) are supported.');
      setUploadFile(null);
      return;
    }
    if (file.size === 0) {
      setUploadError('The selected PDF file is empty.');
      setUploadFile(null);
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setUploadError('PDF file exceeds the 15 MB upload limit.');
      setUploadFile(null);
      return;
    }
    setUploadFile(file);
  };

  const handleUpload = async () => {
    if (!uploadFile) return;
    setUploadError(null);
    setIsUploading(true);
    setUploadProgress(0);
    try {
      const created = await patientService.uploadAndAnalyzeReport(
        uploadFile,
        uploadType || undefined,
        (pct) => setUploadProgress(pct),
        aiConsent,
      );
      toast({
        variant: 'success',
        title: 'Report uploaded',
        description: `${created.fileName} is saved in your medical reports.`,
      });
      setUploadFile(null);
      setUploadType('');
      setAiConsent(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await refetch();
    } catch (err) {
      const apiErr = err as ApiError;
      setUploadError(apiErr.message || 'Unable to upload and process this report.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = async () => {
    if (!reportToDelete) return;
    setIsDeleting(true);
    try {
      await patientService.deleteReport(reportToDelete.id);
      toast({ variant: 'success', title: 'Report deleted' });
      setReportToDelete(null);
      await refetch();
    } catch {
      toast({
        variant: 'error',
        title: 'Unable to delete report',
        description: 'Please retry or check your connection.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', href: '/patient/dashboard' }, { label: 'My Reports' }]}
        title="My Medical Reports"
        description="Upload laboratory PDFs, review extracted values, and download structured summaries."
        actions={
          <Button variant="secondary" size="sm" asChild>
            <Link to="/patient/assistant">
              <Bot className="h-4 w-4" aria-hidden="true" />
              Discuss in Health Assistant
            </Link>
          </Button>
        }
      />

      {/* Upload Dropzone Card */}
      <Card
        className={cn(
          'rounded-2xl border-2 border-dashed transition-colors',
          isDragging ? 'border-teal-500 bg-teal-50/50' : 'border-slate-200 bg-white',
        )}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          validateFile(e.dataTransfer.files?.[0]);
        }}
      >
        <CardContent className="p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-200/70">
                <UploadCloud className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-navy-900">Upload a medical report PDF</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Drag and drop a PDF (max 15 MB) or choose a file to extract lab parameters and track processing status.
                </p>
                {uploadFile && (
                  <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-900">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="max-w-[260px] truncate">{uploadFile.name}</span>
                    <span className="text-teal-700">({formatFileSize(uploadFile.size)})</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => validateFile(e.target.files?.[0])}
                aria-label="Choose PDF medical report"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadFile ? 'Change PDF' : 'Choose PDF'}
              </Button>
              {uploadFile && (
                <>
                  <Select value={uploadType} onValueChange={setUploadType}>
                    <SelectTrigger className="h-9 w-48 text-xs">
                      <SelectValue placeholder="Report type (optional)" />
                    </SelectTrigger>
                    <SelectContent>
                      {REPORT_TYPE_OPTIONS.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-slate-50 px-2.5 py-1.5 text-xs text-navy-800">
                    <Checkbox
                      checked={aiConsent}
                      onCheckedChange={(checked) => setAiConsent(Boolean(checked))}
                      disabled={isUploading}
                    />
                    <span>Allow AI summary</span>
                  </label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={isUploading}
                    onClick={() => void handleUpload()}
                  >
                    Upload &amp; Analyze
                  </Button>
                </>
              )}
            </div>
          </div>

          {isUploading && (
            <div className="mt-4 space-y-1">
              <Progress value={uploadProgress} className="h-1.5" />
              <p className="text-[11px] text-muted-foreground">Uploading PDF… {uploadProgress}%</p>
            </div>
          )}

          {uploadError && (
            <Alert variant="destructive" className="mt-3 py-2.5">
              <AlertDescription className="text-xs">{uploadError}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Search & Filter Toolbar */}
      <Card className="rounded-2xl border-border/80">
        <CardContent className="p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(query);
            }}
            className="flex flex-col gap-3 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by file name, lab facility, or report type..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-9 pl-9 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 w-40 text-xs" aria-label="Filter by status">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="COMPLETED">Completed</SelectItem>
                  <SelectItem value="PARTIAL_EXTRACTION">Partial Extraction</SelectItem>
                  <SelectItem value="PROCESSING">Processing</SelectItem>
                  <SelectItem value="FAILED">Failed</SelectItem>
                </SelectContent>
              </Select>

              {availableTypes.length > 0 && (
                <Select value={typeFilter} onValueChange={setTypeFilter}>
                  <SelectTrigger className="h-9 w-44 text-xs" aria-label="Filter by report type">
                    <SelectValue placeholder="Report type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Types</SelectItem>
                    {availableTypes.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Button type="submit" variant="outline" size="sm" className="h-9">
                Apply
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Reports List */}
      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={filteredReports.length === 0}
        emptyIcon={FolderHeart}
        emptyTitle="No medical reports found"
        emptyDescription="Upload a PDF above or adjust your search filters to view your saved laboratory records."
        onRetry={() => void refetch()}
      >
        <div className="space-y-3">
          {filteredReports.map((report) => (
            <Card
              key={report.id}
              className="rounded-2xl border-border/80 transition-all hover:border-teal-300/80 hover:shadow-soft"
            >
              <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-semibold text-navy-900">
                        {report.fileName}
                      </h3>
                      <StatusBadge status={report.analysisStatus} />
                      {report.extractedMetrics.length > 0 && (
                        <Badge variant="outline" className="text-[10px] font-normal">
                          {report.extractedMetrics.length} values extracted
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {report.reportType || 'Medical Report'}
                      {report.labOrFacilityName ? ` · ${report.labOrFacilityName}` : ''}
                      {' · '}
                      {formatFileSize(report.fileSizeBytes)}
                      {' · Uploaded '}
                      {formatDate(report.uploadedAt)}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedReport(report)}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Inspect
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => downloadReportSummary(report)}
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Summary
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-red-700 hover:bg-red-50 hover:text-red-800"
                    onClick={() => setReportToDelete(report)}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </ServiceState>

      {/* Report Details Dialog */}
      <Dialog open={Boolean(selectedReport)} onOpenChange={(o) => !o && setSelectedReport(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          {selectedReport && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle>{selectedReport.fileName}</DialogTitle>
                  <StatusBadge status={selectedReport.analysisStatus} />
                </div>
                <DialogDescription>
                  Uploaded {formatDate(selectedReport.uploadedAt)} ·{' '}
                  {selectedReport.reportType || 'Diagnostic Report'}
                  {selectedReport.labOrFacilityName ? ` · ${selectedReport.labOrFacilityName}` : ''}
                  {selectedReport.reportDate ? ` · Report date: ${selectedReport.reportDate}` : ''}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-sm">
                {selectedReport.summary && (
                  <div className="rounded-xl border border-teal-200/70 bg-teal-50/40 p-3.5 text-xs leading-relaxed text-navy-900">
                    {selectedReport.summary}
                  </div>
                )}

                {selectedReport.extractedMetrics.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-border bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-slate-50 font-semibold text-navy-800">
                        <tr>
                          <th className="px-3 py-2">Parameter</th>
                          <th className="px-3 py-2">Value</th>
                          <th className="px-3 py-2">Reference Range</th>
                          <th className="px-3 py-2">Flag</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {selectedReport.extractedMetrics.map((m) => (
                          <tr key={m.id}>
                            <td className="px-3 py-2 font-medium text-navy-900">
                              {m.parameterName}
                            </td>
                            <td className="px-3 py-2 font-semibold text-navy-900">
                              {m.value} {m.unit || ''}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">
                              {m.referenceRange || '—'}
                            </td>
                            <td className="px-3 py-2">
                              <StatusBadge status={m.flag} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {selectedReport.unclearDataWarnings.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900">
                    <Label className="text-xs font-semibold text-amber-950">Extraction Notes</Label>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {selectedReport.unclearDataWarnings.map((w, i) => (
                        <li key={`warn-${i}`}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedReport.recommendedQuestionsForDoctor &&
                  selectedReport.recommendedQuestionsForDoctor.length > 0 && (
                    <div className="rounded-xl border border-border bg-slate-50/70 p-3 text-xs text-navy-800">
                      <p className="font-semibold text-navy-900">Questions for your clinician</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4">
                        {selectedReport.recommendedQuestionsForDoctor.map((q, i) => (
                          <li key={`q-${i}`}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                {selectedReport.disclaimer && (
                  <p className="border-t border-border/70 pt-2.5 text-[11px] text-muted-foreground">
                    {selectedReport.disclaimer}
                  </p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(reportToDelete)}
        onOpenChange={(o) => !o && setReportToDelete(null)}
        title="Delete medical report?"
        description={`This permanently removes "${reportToDelete?.fileName ?? ''}" and its extracted analysis from your patient portal.`}
        confirmLabel="Delete Report"
        variant="destructive"
        isLoading={isDeleting}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
