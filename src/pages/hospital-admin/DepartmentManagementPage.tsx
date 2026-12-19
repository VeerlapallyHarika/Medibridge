import { useState } from 'react';
import { FolderKanban, Plus, Trash2 } from 'lucide-react';
import { hospitalAdminService } from '@/services/api/hospitalAdminService';
import { useApiQuery } from '@/hooks/useApiQuery';
import { PageHeader } from '@/components/common/PageHeader';
import { ServiceState } from '@/components/common/ServiceState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';

export function DepartmentManagementPage() {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [headDoctorName, setHeadDoctorName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const { data, isLoading, error, refetch } = useApiQuery(
    () => hospitalAdminService.getDepartments(),
    [],
  );

  const departments = data ?? [];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await hospitalAdminService.saveDepartment({
        name: name.trim(),
        headDoctorName: headDoctorName.trim() || undefined,
        description: description.trim() || undefined,
        active: true,
      });
      toast({ variant: 'success', title: 'Department created' });
      setName('');
      setHeadDoctorName('');
      setDescription('');
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to create department' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await hospitalAdminService.deleteDepartment(id);
      toast({ variant: 'success', title: 'Department deleted' });
      await refetch();
    } catch {
      toast({ variant: 'error', title: 'Unable to delete department' });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Department Management"
        description="Organize hospital clinical departments and assign department heads."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-lg">Create Clinical Department</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="dept-name">Department Name</Label>
                <Input
                  id="dept-name"
                  placeholder="e.g., Cardiology, Pediatrics"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dept-head">Department Head (Optional)</Label>
                <Input
                  id="dept-head"
                  placeholder="Dr. ..."
                  value={headDoctorName}
                  onChange={(e) => setHeadDoctorName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dept-desc">Description</Label>
                <Textarea
                  id="dept-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <Button type="submit" variant="secondary" isLoading={saving} disabled={!name.trim()}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Department
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="lg:col-span-7">
          <ServiceState
            isLoading={isLoading}
            error={error}
            isEmpty={departments.length === 0}
            emptyIcon={FolderKanban}
            emptyTitle="No departments configured"
            emptyDescription="Create departments on the left to organize your clinicians and schedules."
            onRetry={() => void refetch()}
          >
            <div className="space-y-3">
              {departments.map((dept) => (
                <Card key={dept.id}>
                  <CardContent className="flex items-start justify-between gap-4 p-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold text-navy-900">{dept.name}</h3>
                        <Badge variant={dept.active ? 'success' : 'muted'}>
                          {dept.active ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      {dept.headDoctorName && (
                        <p className="text-xs font-medium text-teal-700">
                          Head: {dept.headDoctorName}
                        </p>
                      )}
                      {dept.description && (
                        <p className="text-xs text-muted-foreground">{dept.description}</p>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${dept.name}`}
                      onClick={() => void handleDelete(dept.id)}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>
          </ServiceState>
        </div>
      </div>
    </div>
  );
}
