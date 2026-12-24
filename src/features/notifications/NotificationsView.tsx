import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Bot,
  Calendar,
  Check,
  CheckCheck,
  FileText,
  Info,
} from 'lucide-react';
import type { NotificationItem } from '@/types/admin';
import { useApiQuery } from '@/hooks/useApiQuery';
import { ServiceState } from '@/components/common/ServiceState';
import { PageHeader } from '@/components/common/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { cn, formatDateTime } from '@/lib/utils';

interface NotificationsViewProps {
  fetchNotifications: (unreadOnly?: boolean) => Promise<NotificationItem[]>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

function categoryIcon(category: string) {
  const upper = category.toUpperCase();
  if (upper.includes('APPOINTMENT')) return Calendar;
  if (upper.includes('REPORT')) return FileText;
  if (upper.includes('ASSISTANT') || upper.includes('AI')) return Bot;
  return Info;
}

function isSameLocalDay(iso: string, ref: Date): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

export function NotificationsView({
  fetchNotifications,
  markRead,
  markAllRead,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [actionBusy, setActionBusy] = useState(false);
  const { toast } = useToast();

  const { data, isLoading, error, refetch, setData } = useApiQuery(
    () => fetchNotifications(filter === 'UNREAD'),
    [filter],
  );

  const notifications = useMemo(() => data ?? [], [data]);
  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const grouped = useMemo(() => {
    const today = new Date();
    const todayList: NotificationItem[] = [];
    const earlierList: NotificationItem[] = [];
    for (const item of notifications) {
      if (isSameLocalDay(item.createdAt, today)) todayList.push(item);
      else earlierList.push(item);
    }
    const sections: { label: string; items: NotificationItem[] }[] = [];
    if (todayList.length > 0) sections.push({ label: 'Today', items: todayList });
    if (earlierList.length > 0) sections.push({ label: 'Earlier', items: earlierList });
    return sections;
  }, [notifications]);

  const handleMarkRead = async (id: string) => {
    try {
      await markRead(id);
      setData((prev) =>
        prev
          ? prev
              .map((n) => (n.id === id ? { ...n, read: true } : n))
              .filter((n) => (filter === 'UNREAD' ? !n.read : true))
          : prev,
      );
    } catch {
      toast({
        variant: 'error',
        title: 'Unable to update notification',
        description: 'Please try again in a moment.',
      });
    }
  };

  const handleMarkAllRead = async () => {
    setActionBusy(true);
    try {
      await markAllRead();
      toast({ variant: 'success', title: 'All notifications marked as read' });
      await refetch();
    } catch {
      toast({
        variant: 'error',
        title: 'Action failed',
        description: 'Could not mark notifications as read.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', href: '/patient/dashboard' },
          { label: 'Notifications' },
        ]}
        title="Notifications"
        description="Real-time alerts for appointments, report processing, and clinical updates."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleMarkAllRead()}
            isLoading={actionBusy}
            disabled={unreadCount === 0}
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            Mark all as read
          </Button>
        }
      />

      <Tabs value={filter} onValueChange={(v) => setFilter(v as 'ALL' | 'UNREAD')}>
        <TabsList className="rounded-xl bg-slate-100 p-1">
          <TabsTrigger
            value="ALL"
            className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-teal-800 data-[state=active]:shadow-soft"
          >
            All Notifications
          </TabsTrigger>
          <TabsTrigger
            value="UNREAD"
            className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-teal-800 data-[state=active]:shadow-soft"
          >
            Unread Only{unreadCount > 0 ? ` (${unreadCount})` : ''}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={notifications.length === 0}
        emptyIcon={Bell}
        emptyTitle={filter === 'UNREAD' ? 'No unread notifications' : 'No notifications yet'}
        emptyDescription="Updates about your appointments, reports, and account security will appear here."
        onRetry={() => void refetch()}
      >
        <div className="space-y-6">
          {grouped.map((section) => (
            <section key={section.label} className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {section.label}
              </h2>
              <div className="space-y-2.5">
                {section.items.map((item) => {
                  const Icon = categoryIcon(item.category);
                  return (
                    <Card
                      key={item.id}
                      className={cn(
                        'rounded-2xl transition-colors',
                        item.read
                          ? 'border-border/80 bg-white'
                          : 'border-l-4 border-border/80 border-l-teal-600 bg-teal-50/25',
                      )}
                    >
                      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                          <div
                            className={cn(
                              'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                              item.read
                                ? 'bg-slate-100 text-slate-500'
                                : 'bg-teal-100 text-teal-700',
                            )}
                          >
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {!item.read && (
                                <span
                                  className="h-2 w-2 rounded-full bg-teal-600"
                                  aria-label="Unread indicator"
                                />
                              )}
                              <Badge variant="outline" className="text-[10px] font-medium">
                                {item.category.replace(/_/g, ' ')}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {formatDateTime(item.createdAt)}
                              </span>
                            </div>
                            <h3 className="text-sm font-semibold text-navy-900">{item.title}</h3>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {item.message}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {item.actionUrl && (
                            <Button variant="outline" size="sm" asChild>
                              <Link to={item.actionUrl}>Open</Link>
                            </Button>
                          )}
                          {!item.read && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleMarkRead(item.id)}
                            >
                              <Check className="h-4 w-4" aria-hidden="true" />
                              Mark read
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </ServiceState>
    </div>
  );
}
