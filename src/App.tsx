import { Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { PublicLayout } from '@/components/layout/PublicLayout';

// Public & Auth pages
import { HomePage } from '@/pages/public/HomePage';
import { AboutPage } from '@/pages/public/AboutPage';
import { HowItWorksPage } from '@/pages/public/HowItWorksPage';
import { AiFeaturesPage } from '@/pages/public/AiFeaturesPage';
import { FindHospitalsPage } from '@/pages/public/FindHospitalsPage';
import { FindDoctorsPage } from '@/pages/public/FindDoctorsPage';
import { PublicHospitalProfilePage } from '@/pages/public/PublicHospitalProfilePage';
import { PublicDoctorProfilePage } from '@/pages/public/PublicDoctorProfilePage';
import { ContactPage } from '@/pages/public/ContactPage';
import { PrivacyPolicyPage } from '@/pages/public/PrivacyPolicyPage';
import { TermsPage } from '@/pages/public/TermsPage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { PatientRegisterPage } from '@/pages/auth/PatientRegisterPage';
import { DoctorRegisterPage } from '@/pages/auth/DoctorRegisterPage';
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage';
import { NotFoundPage } from '@/pages/NotFoundPage';

// Patient Portal
import { PatientPortalLayout } from '@/pages/patient/PatientPortalLayout';
import { PatientDashboardPage } from '@/pages/patient/PatientDashboardPage';
import { MultiAgentAssistantPage } from '@/pages/patient/MultiAgentAssistantPage';
import { SymptomAssistantPage } from '@/pages/patient/SymptomAssistantPage';
import { ReportAnalyzerPage } from '@/pages/patient/ReportAnalyzerPage';
import { MyReportsPage } from '@/pages/patient/MyReportsPage';
import { PatientHospitalsPage } from '@/pages/patient/PatientHospitalsPage';
import { PatientHospitalProfilePage } from '@/pages/patient/PatientHospitalProfilePage';
import { PatientDoctorProfilePage } from '@/pages/patient/PatientDoctorProfilePage';
import { AppointmentBookingPage } from '@/pages/patient/AppointmentBookingPage';
import { AppointmentConfirmationPage } from '@/pages/patient/AppointmentConfirmationPage';
import { MyAppointmentsPage } from '@/pages/patient/MyAppointmentsPage';
import { HealthProfilePage } from '@/pages/patient/HealthProfilePage';
import { PatientNotificationsPage } from '@/pages/patient/PatientNotificationsPage';
import { PatientSettingsPage } from '@/pages/patient/PatientSettingsPage';

// Doctor Portal
import { DoctorPortalLayout } from '@/pages/doctor/DoctorPortalLayout';
import { DoctorDashboardPage } from '@/pages/doctor/DoctorDashboardPage';
import { DoctorProfileManagementPage } from '@/pages/doctor/DoctorProfileManagementPage';
import { DoctorAvailabilityPage } from '@/pages/doctor/DoctorAvailabilityPage';
import { DoctorAppointmentRequestsPage } from '@/pages/doctor/DoctorAppointmentRequestsPage';
import { DoctorAppointmentsPage } from '@/pages/doctor/DoctorAppointmentsPage';
import { AuthorizedPatientsPage } from '@/pages/doctor/AuthorizedPatientsPage';
import { AuthorizedPatientDetailsPage } from '@/pages/doctor/AuthorizedPatientDetailsPage';
import { ConsultationNotesPage } from '@/pages/doctor/ConsultationNotesPage';
import { DoctorNotificationsPage } from '@/pages/doctor/DoctorNotificationsPage';
import { DoctorSettingsPage } from '@/pages/doctor/DoctorSettingsPage';

// Hospital Admin Portal
import { HospitalAdminLayout } from '@/pages/hospital-admin/HospitalAdminLayout';
import { HospitalDashboardPage } from '@/pages/hospital-admin/HospitalDashboardPage';
import { HospitalProfilePage } from '@/pages/hospital-admin/HospitalProfilePage';
import { DoctorManagementPage } from '@/pages/hospital-admin/DoctorManagementPage';
import { DepartmentManagementPage } from '@/pages/hospital-admin/DepartmentManagementPage';
import { HospitalDoctorAvailabilityPage } from '@/pages/hospital-admin/HospitalDoctorAvailabilityPage';
import { HospitalAppointmentManagementPage } from '@/pages/hospital-admin/HospitalAppointmentManagementPage';
import { HospitalSettingsPage } from '@/pages/hospital-admin/HospitalSettingsPage';

// Platform Admin Portal
import { PlatformAdminLayout } from '@/pages/admin/PlatformAdminLayout';
import { AdminDashboardPage } from '@/pages/admin/AdminDashboardPage';
import { UserManagementPage } from '@/pages/admin/UserManagementPage';
import { HospitalVerificationPage } from '@/pages/admin/HospitalVerificationPage';
import { DoctorVerificationPage } from '@/pages/admin/DoctorVerificationPage';
import { RolePermissionManagementPage } from '@/pages/admin/RolePermissionManagementPage';
import { SecurityAuditLogsPage } from '@/pages/admin/SecurityAuditLogsPage';
import { AiActivityMonitoringPage } from '@/pages/admin/AiActivityMonitoringPage';
import { PlatformSettingsPage } from '@/pages/admin/PlatformSettingsPage';

export function App() {
  return (
    <Routes>
      {/* Public Website & Authentication */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/ai-features" element={<AiFeaturesPage />} />
        <Route path="/hospitals" element={<FindHospitalsPage />} />
        <Route path="/hospitals/:hospitalId" element={<PublicHospitalProfilePage />} />
        <Route path="/doctors" element={<FindDoctorsPage />} />
        <Route path="/doctors/:doctorId" element={<PublicDoctorProfilePage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register/patient" element={<PatientRegisterPage />} />
        <Route path="/register/doctor" element={<DoctorRegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsPage />} />
      </Route>

      {/* Patient Portal */}
      <Route element={<ProtectedRoute allowedRoles={['PATIENT']} />}>
        <Route path="/patient" element={<PatientPortalLayout />}>
          <Route index element={<Navigate to="/patient/dashboard" replace />} />
          <Route path="dashboard" element={<PatientDashboardPage />} />
          <Route path="assistant" element={<MultiAgentAssistantPage />} />
          <Route path="symptom-assistant" element={<SymptomAssistantPage />} />
          <Route path="report-analyzer" element={<ReportAnalyzerPage />} />
          <Route path="reports" element={<MyReportsPage />} />
          <Route path="hospitals" element={<PatientHospitalsPage />} />
          <Route path="hospitals/:hospitalId" element={<PatientHospitalProfilePage />} />
          <Route path="doctors" element={<Navigate to="/patient/hospitals?tab=doctors" replace />} />
          <Route path="doctors/:doctorId" element={<PatientDoctorProfilePage />} />
          <Route path="appointments/book" element={<AppointmentBookingPage />} />
          <Route path="appointments/book/:doctorId" element={<AppointmentBookingPage />} />
          <Route
            path="appointments/confirmation/:appointmentId"
            element={<AppointmentConfirmationPage />}
          />
          <Route path="appointments" element={<MyAppointmentsPage />} />
          <Route path="health-profile" element={<HealthProfilePage />} />
          <Route path="notifications" element={<PatientNotificationsPage />} />
          <Route path="settings" element={<PatientSettingsPage />} />
        </Route>
      </Route>

      {/* Doctor Portal */}
      <Route element={<ProtectedRoute allowedRoles={['DOCTOR']} />}>
        <Route path="/doctor" element={<DoctorPortalLayout />}>
          <Route index element={<Navigate to="/doctor/dashboard" replace />} />
          <Route path="dashboard" element={<DoctorDashboardPage />} />
          <Route path="profile" element={<DoctorProfileManagementPage />} />
          <Route path="availability" element={<DoctorAvailabilityPage />} />
          <Route path="requests" element={<DoctorAppointmentRequestsPage />} />
          <Route path="appointments" element={<DoctorAppointmentsPage />} />
          <Route path="patients" element={<AuthorizedPatientsPage />} />
          <Route path="patients/:patientId" element={<AuthorizedPatientDetailsPage />} />
          <Route path="notes" element={<ConsultationNotesPage />} />
          <Route path="appointments/:appointmentId/notes" element={<ConsultationNotesPage />} />
          <Route path="notifications" element={<DoctorNotificationsPage />} />
          <Route path="settings" element={<DoctorSettingsPage />} />
        </Route>
      </Route>

      {/* Hospital Admin Portal */}
      <Route element={<ProtectedRoute allowedRoles={['HOSPITAL_ADMIN']} />}>
        <Route path="/hospital-admin" element={<HospitalAdminLayout />}>
          <Route index element={<Navigate to="/hospital-admin/dashboard" replace />} />
          <Route path="dashboard" element={<HospitalDashboardPage />} />
          <Route path="profile" element={<HospitalProfilePage />} />
          <Route path="doctors" element={<DoctorManagementPage />} />
          <Route path="departments" element={<DepartmentManagementPage />} />
          <Route path="availability" element={<HospitalDoctorAvailabilityPage />} />
          <Route path="appointments" element={<HospitalAppointmentManagementPage />} />
          <Route path="settings" element={<HospitalSettingsPage />} />
        </Route>
      </Route>

      {/* Platform Admin Portal */}
      <Route element={<ProtectedRoute allowedRoles={['PLATFORM_ADMIN']} />}>
        <Route path="/admin" element={<PlatformAdminLayout />}>
          <Route index element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboardPage />} />
          <Route path="users" element={<UserManagementPage />} />
          <Route path="hospitals/verification" element={<HospitalVerificationPage />} />
          <Route path="doctors/verification" element={<DoctorVerificationPage />} />
          <Route path="roles" element={<RolePermissionManagementPage />} />
          <Route path="audit-logs" element={<SecurityAuditLogsPage />} />
          <Route path="ai-monitoring" element={<AiActivityMonitoringPage />} />
          <Route path="settings" element={<PlatformSettingsPage />} />
        </Route>
      </Route>

      {/* Fallback */}
      <Route element={<PublicLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default App;
