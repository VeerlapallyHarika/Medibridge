-- Default platform governance configuration (no demo users, hospitals, or clinical records)

INSERT INTO platform_settings (
    id,
    symptom_assistant_enabled,
    report_analyzer_enabled,
    require_doctor_verification_before_booking,
    require_hospital_verification_before_listing,
    max_report_upload_size_mb,
    audit_retention_days,
    maintenance_mode,
    emergency_banner_text
) VALUES (
    1,
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    15,
    365,
    FALSE,
    'MediBridge AI is an informational healthcare navigation tool. For medical emergencies, call local emergency services immediately.'
);

INSERT INTO role_permissions (role_name, description, permissions_json) VALUES
('PATIENT', 'Standard patient portal access with self-owned records and consent control',
 '[{"key":"PATIENT_DASHBOARD_VIEW","label":"View Patient Dashboard","category":"Patient Portal","enabled":true},{"key":"SYMPTOM_ASSISTANT_USE","label":"Use AI Symptom Assistant","category":"AI Tools","enabled":true},{"key":"REPORT_ANALYZER_USE","label":"Upload & Analyze Medical Reports","category":"AI Tools","enabled":true},{"key":"APPOINTMENT_BOOK","label":"Book & Manage Appointments","category":"Care Access","enabled":true}]'),
('DOCTOR', 'Verified clinician access scoped to authorized patients and schedules',
 '[{"key":"DOCTOR_SCHEDULE_MANAGE","label":"Manage Availability Rules","category":"Scheduling","enabled":true},{"key":"DOCTOR_REQUEST_REVIEW","label":"Approve or Decline Bookings","category":"Scheduling","enabled":true},{"key":"AUTHORIZED_PATIENT_READ","label":"View Authorized Patient Details","category":"Clinical","enabled":true},{"key":"CONSULTATION_NOTES_WRITE","label":"Create & Update Consultation Notes","category":"Clinical","enabled":true}]'),
('HOSPITAL_ADMIN', 'Hospital administrator scoped strictly to assigned hospital facility',
 '[{"key":"HOSPITAL_PROFILE_EDIT","label":"Manage Hospital Profile","category":"Facility","enabled":true},{"key":"HOSPITAL_DEPARTMENTS_MANAGE","label":"Manage Hospital Departments","category":"Facility","enabled":true},{"key":"HOSPITAL_DOCTORS_MANAGE","label":"Invite & Assign Hospital Doctors","category":"Staffing","enabled":true},{"key":"HOSPITAL_APPOINTMENTS_MANAGE","label":"Coordinate Hospital Appointments","category":"Operations","enabled":true}]'),
('PLATFORM_ADMIN', 'Global governance, credential verification, RBAC, and audit oversight',
 '[{"key":"USER_ACCOUNT_MANAGE","label":"Manage Platform User Status","category":"Governance","enabled":true},{"key":"PROVIDER_VERIFICATION_REVIEW","label":"Verify Hospitals & Doctors","category":"Compliance","enabled":true},{"key":"AUDIT_LOGS_VIEW","label":"Inspect Security Audit Logs","category":"Security","enabled":true},{"key":"AI_ACTIVITY_MONITOR","label":"Monitor AI Safety Telemetry","category":"AI Governance","enabled":true}]');
