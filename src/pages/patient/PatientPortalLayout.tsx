import {
  Activity,
  Bell,
  Bot,
  Building2,
  Calendar,
  FolderHeart,
  HeartPulse,
  LayoutDashboard,
  Settings,
} from 'lucide-react';
import { PortalLayout, type PortalNavItem } from '@/components/layout/PortalLayout';

const PATIENT_NAV: PortalNavItem[] = [
  { label: 'Dashboard', to: '/patient/dashboard', icon: LayoutDashboard, end: true },
  { label: 'Health Assistant', to: '/patient/assistant', icon: Bot },
  { label: 'AI Symptom Assistant', to: '/patient/symptom-assistant', icon: Activity },
  { label: 'My Reports', to: '/patient/reports', icon: FolderHeart },
  { label: 'Find Hospitals & Doctors', to: '/patient/hospitals', icon: Building2 },
  { label: 'My Appointments', to: '/patient/appointments', icon: Calendar, end: true },
  { label: 'Health Profile', to: '/patient/health-profile', icon: HeartPulse },
  { label: 'Notifications', to: '/patient/notifications', icon: Bell },
  { label: 'Settings', to: '/patient/settings', icon: Settings },
];

export function PatientPortalLayout() {
  return (
    <PortalLayout
      portalTitle="Patient Portal"
      roleLabel="Patient"
      navItems={PATIENT_NAV}
      settingsPath="/patient/settings"
    />
  );
}
