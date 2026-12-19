import {
  Activity,
  Building2,
  KeyRound,
  LayoutDashboard,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { PortalLayout, type PortalNavItem } from '@/components/layout/PortalLayout';

const ADMIN_NAV: PortalNavItem[] = [
  { label: 'Admin Dashboard', to: '/admin/dashboard', icon: LayoutDashboard, end: true },
  { label: 'User Management', to: '/admin/users', icon: Users },
  { label: 'Hospital Verification', to: '/admin/hospitals/verification', icon: Building2 },
  { label: 'Doctor Verification', to: '/admin/doctors/verification', icon: ShieldCheck },
  { label: 'Roles & Permissions', to: '/admin/roles', icon: KeyRound },
  { label: 'Security Audit Logs', to: '/admin/audit-logs', icon: ScrollText },
  { label: 'AI Activity Monitoring', to: '/admin/ai-monitoring', icon: Activity },
  { label: 'Platform Settings', to: '/admin/settings', icon: Settings },
];

export function PlatformAdminLayout() {
  return (
    <PortalLayout
      portalTitle="Platform Admin Portal"
      roleLabel="Platform Admin"
      navItems={ADMIN_NAV}
      settingsPath="/admin/settings"
    />
  );
}
