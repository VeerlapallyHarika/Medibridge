import { Badge, type BadgeProps } from '@/components/ui/badge';

const STATUS_MAP: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  // Appointment statuses
  REQUESTED: { label: 'Requested', variant: 'info' },
  PENDING_HOSPITAL_CONFIRMATION: { label: 'Pending Hospital Confirmation', variant: 'warning' },
  CONFIRMED: { label: 'Confirmed', variant: 'success' },
  COMPLETED: { label: 'Completed', variant: 'secondary' },
  CANCELLED: { label: 'Cancelled', variant: 'muted' },
  DECLINED: { label: 'Declined', variant: 'destructive' },
  RESCHEDULED: { label: 'Rescheduled', variant: 'warning' },
  NO_SHOW: { label: 'No Show', variant: 'destructive' },

  // Verification / account statuses
  PENDING: { label: 'Pending Review', variant: 'warning' },
  PENDING_VERIFICATION: { label: 'Pending Verification', variant: 'warning' },
  VERIFIED: { label: 'Verified', variant: 'success' },
  ACTIVE: { label: 'Active', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'destructive' },
  SUSPENDED: { label: 'Suspended', variant: 'destructive' },

  // AI Urgency / Severity
  SELF_CARE_MONITOR: { label: 'Self-Care & Monitor', variant: 'secondary' },
  ROUTINE_CARE: { label: 'Routine Care', variant: 'info' },
  PROMPT_CARE: { label: 'Prompt Care Recommended', variant: 'warning' },
  URGENT_CARE: { label: 'Urgent Care', variant: 'destructive' },
  EMERGENCY: { label: 'Emergency Screening Alert', variant: 'destructive' },
  MILD: { label: 'Mild', variant: 'secondary' },
  MODERATE: { label: 'Moderate', variant: 'warning' },
  SEVERE: { label: 'Severe', variant: 'destructive' },
  CRITICAL: { label: 'Critical', variant: 'destructive' },

  // Metric flags & report statuses
  NORMAL: { label: 'Within Range', variant: 'success' },
  LOW: { label: 'Below Range', variant: 'warning' },
  HIGH: { label: 'Above Range', variant: 'warning' },
  UNCLEAR: { label: 'Unclear / Verify', variant: 'muted' },
  PROCESSING: { label: 'Processing', variant: 'info' },
  PARTIAL_EXTRACTION: { label: 'Partial Extraction', variant: 'warning' },
  FAILED: { label: 'Failed', variant: 'destructive' },
};

export function StatusBadge({ status, className }: { status?: string | null; className?: string }) {
  if (!status) return null;
  const config = STATUS_MAP[status.toUpperCase()] ?? {
    label: status.replace(/_/g, ' '),
    variant: 'outline' as const,
  };
  return (
    <Badge variant={config.variant} className={className}>
      {config.label}
    </Badge>
  );
}
