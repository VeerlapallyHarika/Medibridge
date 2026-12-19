import {
  Building2,
  Calendar,
  CalendarClock,
  FolderKanban,
  LayoutDashboard,
  Settings,
  Stethoscope,
} from 'lucide-react';
import { PortalLayout, type PortalNavItem } from '@/components/layout/PortalLayout';

const HOSPITAL_ADMIN_NAV: PortalNavItem[] = [
  { label: 'Hospital Dashboard', to: '/hospital-admin/dashboard', icon: LayoutDashboard, end: true },
  { label: 'Hospital Profile', to: '/hospital-admin/profile', icon: Building2 },
  { label: 'Doctor Management', to: '/hospital-admin/doctors', icon: Stethoscope },
  { label: 'Departments', to: '/hospital-admin/departments', icon: FolderKanban },
  { label: 'Doctor Availability', to: '/hospital-admin/availability', icon: CalendarClock },
  { label: 'Appointments', to: '/hospital-admin/appointments', icon: Calendar },
  { label: 'Hospital Settings', to: '/hospital-admin/settings', icon: Settings },
];

export function HospitalAdminLayout() {
  return (
    <PortalLayout
      portalTitle="Hospital Admin Portal"
      roleLabel="Hospital Admin"
      navItems={HOSPITAL_ADMIN_NAV}
      settingsPath="/hospital-admin/settings"
    />
  );
}
