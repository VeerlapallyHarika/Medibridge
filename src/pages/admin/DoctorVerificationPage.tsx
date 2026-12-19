import { useState } from 'react';
import { Check, FileText, ShieldCheck, X } from 'lucide-react';
import { platformAdminService } from '@/services/api/platformAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { DoctorVerificationRequest } from '@/types/admin';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/utils';

export function DoctorVerificationPage() {
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [reviewItem, setReviewItem] = useState<{
    req: DoctorVerificationRequest;
    decision: 'VERIFIED' | 'REJECTED';
  } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      platformAdminService.getDoctorVerifications(
        statusFilter !== 'ALL' ? statusFilter : undefined,
      ),
    [statusFilter],
  );

  const items = data ?? [];

  const handleSubmitReview = async () => {
    if (!reviewItem) return;
    setBusy(true);
    try {
      await platformAdminService.reviewDoctorVerification(
        reviewItem.req.id,
        reviewItem.decision,
        reviewNotes.trim() || `Marked as ${reviewItem.decision}`,
      );
      toast({
        variant: 'success',
        title: `Clinician ${reviewItem.decision === 'VERIFIED' ? 'verified' : 'rejected'}`,
      });
      setReviewItem(null);
      setReviewNotes('');
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to submit verification review' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctor Verification"
        description="Verify medical licenses and board credentials for clinicians registering on MediBridge AI."
        actions={
          <div className="w-48">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PENDING">Pending Review</SelectItem>
                <SelectItem value="VERIFIED">Verified</SelectItem>
                <SelectItem value="REJECTED">Rejected</SelectItem>
                <SelectItem value="ALL">All Submissions</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={items.length === 0}
        emptyIcon={ShieldCheck}
        emptyTitle="No clinician verification requests"
        emptyDescription="Doctor registration credential checks matching this status will appear here."
        onRetry={() => void refetch()}
      >
        <div className="space-y-3">
          {items.map((req) => (
            <Card key={req.id}>
              <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-navy-900">{req.doctorName}</h3>
                    <StatusBadge status={req.status} />
                  </div>
                  <p className="text-xs font-medium text-teal-700">
                    {req.specialty} &middot; License: {req.medicalLicenseNumber} ({req.licensingAuthority})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {req.email}
                    {req.hospitalName ? ` · ${req.hospitalName}` : ''} &middot; Submitted{' '}
                    {formatDateTime(req.submittedAt)}
                  </p>
                  {req.documentUrls.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {req.documentUrls.map((url, idx) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-teal-700 hover:bg-muted"
                        >
                          <FileText className="h-3 w-3" aria-hidden="true" />
                          Credential {idx + 1}
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                {req.status === 'PENDING' && (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setReviewItem({ req, decision: 'VERIFIED' })}
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Verify License
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setReviewItem({ req, decision: 'REJECTED' })}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                      Reject
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </ServiceState>

      <Dialog open={Boolean(reviewItem)} onOpenChange={(o) => !o && setReviewItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reviewItem?.decision === 'VERIFIED' ? 'Approve Clinician License' : 'Reject Application'}
            </DialogTitle>
            <DialogDescription>
              Document license review outcome for {reviewItem?.req.doctorName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="dv-notes">Review Notes</Label>
            <Textarea
              id="dv-notes"
              rows={3}
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder="Board lookup confirmation or discrepancy notes..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewItem(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant={reviewItem?.decision === 'VERIFIED' ? 'secondary' : 'destructive'}
              isLoading={busy}
              onClick={() => void handleSubmitReview()}
            >
              Confirm Decision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
