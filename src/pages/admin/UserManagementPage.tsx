import { useState } from 'react';
import { Search, Users } from 'lucide-react';
import { platformAdminService } from '@/services/api/platformAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { UserAccountSummary } from '@/types/admin';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { formatDate } from '@/lib/utils';

export function UserManagementPage() {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [targetUser, setTargetUser] = useState<UserAccountSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const { data, isLoading, error, refetch } = useApiQuery(
    () =>
      platformAdminService.getUsers({
        query: appliedQuery || undefined,
        role: roleFilter !== 'ALL' ? roleFilter : undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        pageSize: 25,
      }),
    [appliedQuery, roleFilter, statusFilter],
  );

  const users = data?.items ?? [];

  const handleToggleStatus = async () => {
    if (!targetUser) return;
    const nextStatus = targetUser.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    setBusy(true);
    try {
      await platformAdminService.updateUserStatus(targetUser.id, nextStatus);
      toast({ variant: 'success', title: `Account marked as ${nextStatus}` });
      setTargetUser(null);
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to update user status' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="User Management"
        description="Search platform accounts across roles, review status, and manage account access."
      />

      <Card>
        <CardContent className="p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(query);
            }}
            className="flex flex-wrap gap-3"
          >
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by name or email..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <div className="w-44">
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="All Roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Roles</SelectItem>
                  <SelectItem value="PATIENT">Patient</SelectItem>
                  <SelectItem value="DOCTOR">Doctor</SelectItem>
                  <SelectItem value="HOSPITAL_ADMIN">Hospital Admin</SelectItem>
                  <SelectItem value="PLATFORM_ADMIN">Platform Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-44">
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="PENDING_VERIFICATION">Pending Verification</SelectItem>
                  <SelectItem value="SUSPENDED">Suspended</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" variant="outline">
              Apply
            </Button>
          </form>
        </CardContent>
      </Card>

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={users.length === 0}
        emptyIcon={Users}
        emptyTitle="No user accounts match the current filters"
        emptyDescription="Registered patients, clinicians, and administrators appear here once queried from the backend."
        onRetry={() => void refetch()}
      >
        <div className="overflow-x-auto rounded-xl border border-border bg-white shadow-soft">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Joined</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-navy-900">{u.fullName}</p>
                    <p className="text-xs text-muted-foreground">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant="outline">{u.role.replace('_', ' ')}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={u.status} />
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {formatDate(u.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      variant={u.status === 'SUSPENDED' ? 'outline' : 'ghost'}
                      size="sm"
                      className={u.status === 'SUSPENDED' ? '' : 'text-red-700 hover:bg-red-50'}
                      onClick={() => setTargetUser(u)}
                    >
                      {u.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ServiceState>

      <ConfirmDialog
        open={Boolean(targetUser)}
        onOpenChange={(o) => !o && setTargetUser(null)}
        title={
          targetUser?.status === 'SUSPENDED' ? 'Reactivate user account?' : 'Suspend user account?'
        }
        description={`Confirm status change for ${targetUser?.fullName ?? ''} (${targetUser?.email ?? ''}).`}
        confirmLabel={targetUser?.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend Account'}
        variant={targetUser?.status === 'SUSPENDED' ? 'default' : 'destructive'}
        isLoading={busy}
        onConfirm={() => void handleToggleStatus()}
      />
    </div>
  );
}
