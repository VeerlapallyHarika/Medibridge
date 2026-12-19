import { useEffect, useState } from 'react';
import { KeyRound, Save } from 'lucide-react';
import { platformAdminService } from '@/services/api/platformAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import type { RolePermissionConfig } from '@/types/admin';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/components/ui/toast';

export function RolePermissionManagementPage() {
  const { toast } = useToast();
  const [roles, setRoles] = useState<RolePermissionConfig[]>([]);
  const [savingRole, setSavingRole] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useApiQuery(
    () => platformAdminService.getRolesAndPermissions(),
    [],
  );

  useEffect(() => {
    if (data) setRoles(data);
  }, [data]);

  const togglePermission = (roleName: string, key: string, checked: boolean) => {
    setRoles((prev) =>
      prev.map((r) =>
        r.role === roleName
          ? {
              ...r,
              permissions: r.permissions.map((p) =>
                p.key === key ? { ...p, enabled: checked } : p,
              ),
            }
          : r,
      ),
    );
  };

  const handleSaveRole = async (roleConfig: RolePermissionConfig) => {
    setSavingRole(roleConfig.role);
    try {
      const enabledKeys = roleConfig.permissions.filter((p) => p.enabled).map((p) => p.key);
      await platformAdminService.updateRolePermissions(roleConfig.role, enabledKeys);
      toast({ variant: 'success', title: `Updated permissions for ${roleConfig.role}` });
    } catch {
      toast({ variant: 'error', title: 'Unable to save role permissions' });
    } finally {
      setSavingRole(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Role & Permission Management"
        description="Inspect and configure granular capability flags across platform roles."
      />

      <ServiceState
        isLoading={isLoading}
        error={error}
        isEmpty={roles.length === 0}
        emptyIcon={KeyRound}
        emptyTitle="No role configurations returned"
        emptyDescription="Role permission matrices will appear here once loaded from the Spring Boot RBAC endpoint."
        onRetry={() => void refetch()}
      >
        <div className="grid gap-6 lg:grid-cols-2">
          {roles.map((roleConfig) => (
            <Card key={roleConfig.role}>
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-lg">{roleConfig.role.replace('_', ' ')}</CardTitle>
                    <Badge variant="outline">{roleConfig.permissions.length} permissions</Badge>
                  </div>
                  <CardDescription className="mt-1">{roleConfig.description}</CardDescription>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  isLoading={savingRole === roleConfig.role}
                  onClick={() => void handleSaveRole(roleConfig)}
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  Save
                </Button>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {roleConfig.permissions.map((perm) => (
                  <label
                    key={perm.key}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm hover:bg-muted/30"
                  >
                    <div>
                      <p className="font-medium text-navy-900">{perm.label}</p>
                      <p className="text-xs text-muted-foreground">
                        {perm.category} &middot; <code>{perm.key}</code>
                      </p>
                    </div>
                    <Checkbox
                      checked={perm.enabled}
                      onCheckedChange={(c) =>
                        togglePermission(roleConfig.role, perm.key, Boolean(c))
                      }
                    />
                  </label>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </ServiceState>
    </div>
  );
}
