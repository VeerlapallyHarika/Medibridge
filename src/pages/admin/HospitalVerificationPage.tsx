import { useState } from 'react';
import { Building2, Check, FileText, X } from 'lucide-react';
import { platformAdminService } from '@/services/api/platformAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { HospitalVerificationRequest } from '@/types/admin';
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

export function HospitalVerificationPage() {
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [reviewItem, setReviewItem] = useState<{
    req: HospitalVerificationRequest;
    decision: 'VERIFIED' | 'REJECTED';
  } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      platformAdminService.getHospitalVerifications(
        statusFilter !== 'ALL' ? statusFilter : undefined,
      ),
    [statusFilter],
  );

  const items = data ?? [];

  const handleSubmitReview = async () => {
    if (!reviewItem) return;
    setBusy(true);
    try {
      await platformAdminService.reviewHospitalVerification(
        reviewItem.req.id,
        reviewItem.decision,
        reviewNotes.trim() || `Marked as ${reviewItem.decision}`,
      );
      toast({
        variant: 'success',
        title: `Hospital ${reviewItem.decision === 'VERIFIED' ? 'verified' : 'rejected'}`,
      });
      setReviewItem(null);
      setReviewNotes('');
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to submit verification decision' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Verification"
        description="Review facility accreditation numbers and compliance documentation before listing."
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
        emptyIcon={Building2}
        emptyTitle="No hospital verification requests"
        emptyDescription="Hospital onboarding submissions matching this status will appear here."
        onRetry={() => void refetch()}
      >
        <div className="space-y-3">
          {items.map((req) => (
            <Card key={req.id}>
              <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-navy-900">{req.hospitalName}</h3>
                    <StatusBadge status={req.status} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {req.city}, {req.state} &middot; Accreditation: {req.accreditationNumber}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Submitted by {req.submittedByEmail} on {formatDateTime(req.submittedAt)}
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
                          Document {idx + 1}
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
                      Verify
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
              {reviewItem?.decision === 'VERIFIED' ? 'Verify Hospital' : 'Reject Hospital Verification'}
            </DialogTitle>
            <DialogDescription>
              Record compliance review notes for {reviewItem?.req.hospitalName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="hv-notes">Audit Review Notes</Label>
            <Textarea
              id="hv-notes"
              rows={3}
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              placeholder="Accreditation check reference or missing document details..."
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
              Confirm {reviewItem?.decision === 'VERIFIED' ? 'Verification' : 'Rejection'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
