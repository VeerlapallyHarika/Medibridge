import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, FileSearch, FolderHeart, Search, Trash2 } from 'lucide-react';
import { patientService } from '@/services/api/patientService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { MedicalReport } from '@/types/ai';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { downloadReportSummary } from './ReportAnalyzerPage';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { formatDate, formatFileSize } from '@/lib/utils';

export function MyReportsPage() {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [selectedReport, setSelectedReport] = useState<MedicalReport | null>(null);
  const [reportToDelete, setReportToDelete] = useState<MedicalReport | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () => patientService.getReports({ query: appliedQuery || undefined, pageSize: 20 }),
    [appliedQuery],
  );

  const reports = data?.items ?? [];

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
        title="My Medical Reports"
        description="Review uploaded laboratory PDFs, extracted values, and downloadable analysis summaries."
        actions={
          <Button variant="secondary" size="sm" asChild>
            <Link to="/patient/report-analyzer">
              <FileSearch className="h-4 w-4" aria-hidden="true" />
              Analyze New Report
            </Link>
          </Button>
        }
      />

      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(query);
            }}
            className="flex gap-2.5"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by file name, lab facility, or report type..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="outline">
              Filter
            </Button>
          </form>
        </CardContent>
      </Card>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={reports.length === 0}
        emptyIcon={FolderHeart}
        emptyTitle="No medical reports found"
        emptyDescription="Upload a laboratory or diagnostic PDF in the Medical Report Analyzer to keep your records organized."
        emptyAction={
          <Button variant="secondary" size="sm" asChild>
            <Link to="/patient/report-analyzer">Upload PDF Report</Link>
          </Button>
        }
        onRetry={() => void refetch()}
      >
        <div className="space-y-3">
          {reports.map((report) => (
            <Card key={report.id}>
              <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-navy-900">{report.fileName}</h3>
                    <StatusBadge status={report.analysisStatus} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {report.reportType || 'Medical Report'} &middot;{' '}
                    {formatFileSize(report.fileSizeBytes)} &middot; Uploaded{' '}
                    {formatDate(report.uploadedAt)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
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

      <Dialog open={Boolean(selectedReport)} onOpenChange={(o) => !o && setSelectedReport(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {selectedReport && (
            <>
              <DialogHeader>
                <DialogTitle>{selectedReport.fileName}</DialogTitle>
                <DialogDescription>
                  Uploaded {formatDate(selectedReport.uploadedAt)} &middot;{' '}
                  {selectedReport.reportType || 'Diagnostic Report'}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                {selectedReport.summary && (
                  <p className="rounded-lg bg-muted/40 p-3 text-navy-900">
                    {selectedReport.summary}
                  </p>
                )}
                {selectedReport.extractedMetrics.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/50 font-semibold">
                        <tr>
                          <th className="px-3 py-2">Parameter</th>
                          <th className="px-3 py-2">Value</th>
                          <th className="px-3 py-2">Reference</th>
                          <th className="px-3 py-2">Flag</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {selectedReport.extractedMetrics.map((m) => (
                          <tr key={m.id}>
                            <td className="px-3 py-2 font-medium">{m.parameterName}</td>
                            <td className="px-3 py-2">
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
