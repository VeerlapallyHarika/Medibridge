import {
  Bell,
  Calendar,
  CalendarClock,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Settings,
  UserCog,
  Users,
} from 'lucide-react';
import { PortalLayout, type PortalNavItem } from '@/components/layout/PortalLayout';

const DOCTOR_NAV: PortalNavItem[] = [
  { label: 'Dashboard', to: '/doctor/dashboard', icon: LayoutDashboard, end: true },
  { label: 'Appointment Requests', to: '/doctor/requests', icon: ClipboardCheck },
  { label: 'Appointments', to: '/doctor/appointments', icon: Calendar },
  { label: 'Authorized Patients', to: '/doctor/patients', icon: Users },
  { label: 'Consultation Notes', to: '/doctor/notes', icon: FileText },
  { label: 'Availability', to: '/doctor/availability', icon: CalendarClock },
  { label: 'Profile Management', to: '/doctor/profile', icon: UserCog },
  { label: 'Notifications', to: '/doctor/notifications', icon: Bell },
  { label: 'Settings', to: '/doctor/settings', icon: Settings },
];

export function DoctorPortalLayout() {
  return (
    <PortalLayout
      portalTitle="Doctor Portal"
      roleLabel="Clinician"
      navItems={DOCTOR_NAV}
      settingsPath="/doctor/settings"
    />
  );
}
