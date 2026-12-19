import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, RefreshCw, ServerOff } from 'lucide-react';
import type { ApiError } from '@/types/common';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from './EmptyState';

interface ServiceStateProps {
  isLoading: boolean;
  error: ApiError | null;
  isEmpty?: boolean;
  emptyIcon?: LucideIcon;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  onRetry?: () => void;
  loadingRows?: number;
  children: React.ReactNode;
}

export function ServiceState({
  isLoading,
  error,
  isEmpty = false,
  emptyIcon,
  emptyTitle = 'No records found',
  emptyDescription = 'There are currently no records available to display.',
  emptyAction,
  onRetry,
  loadingRows = 3,
  children,
}: ServiceStateProps) {
  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading content">
        {Array.from({ length: loadingRows }).map((_, index) => (
          <div key={index} className="rounded-xl border border-border bg-white p-5 shadow-soft">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3.5 w-2/3" />
              </div>
              <Skeleton className="h-8 w-24 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    const isUnavailable = error.isServiceUnavailable;
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center rounded-xl border border-border bg-white px-6 py-10 text-center shadow-soft"
      >
        <div
          className={`mb-3 flex h-12 w-12 items-center justify-center rounded-full ${
            isUnavailable ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'
          }`}
        >
          {isUnavailable ? (
            <ServerOff className="h-6 w-6" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          )}
        </div>
        <h3 className="text-base font-semibold text-navy-900">
          {isUnavailable ? 'Healthcare service temporarily unavailable' : 'Unable to load data'}
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-muted-foreground">{error.message}</p>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry} className="mt-5">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry connection
          </Button>
        )}
      </div>
    );
  }

  if (isEmpty) {
    return (
      <EmptyState
        icon={emptyIcon}
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return <>{children}</>;
}
