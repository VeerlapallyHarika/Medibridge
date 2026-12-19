-- MediBridge AI Core Relational Schema (MySQL 8 / Flyway V1)

CREATE TABLE users (
    id VARCHAR(36) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    phone VARCHAR(40),
    role VARCHAR(32) NOT NULL,
    account_status VARCHAR(32) NOT NULL,
    verification_status VARCHAR(32) NOT NULL,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    avatar_url VARCHAR(500),
    hospital_id VARCHAR(36),
    last_login_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_users PRIMARY KEY (id),
    CONSTRAINT uk_users_email UNIQUE (email)
);
CREATE INDEX idx_users_role ON users (role);
CREATE INDEX idx_users_status ON users (account_status);
CREATE INDEX idx_users_hospital ON users (hospital_id);

CREATE TABLE user_settings (
    user_id VARCHAR(36) NOT NULL,
    email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
    appointment_reminders BOOLEAN NOT NULL DEFAULT TRUE,
    ai_report_alerts BOOLEAN NOT NULL DEFAULT TRUE,
    share_reports_with_booked_doctors BOOLEAN NOT NULL DEFAULT TRUE,
    new_request_alerts BOOLEAN NOT NULL DEFAULT TRUE,
    cancellation_alerts BOOLEAN NOT NULL DEFAULT TRUE,
    default_appointment_duration_minutes INT NOT NULL DEFAULT 30,
    auto_accept_returning_patients BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_user_settings PRIMARY KEY (user_id),
    CONSTRAINT fk_user_settings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE refresh_tokens (
    id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    token_hash VARCHAR(128) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_refresh_tokens PRIMARY KEY (id),
    CONSTRAINT uk_refresh_tokens_hash UNIQUE (token_hash),
    CONSTRAINT fk_refresh_tokens_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);

CREATE TABLE password_reset_tokens (
    id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    token_hash VARCHAR(128) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_password_reset_tokens PRIMARY KEY (id),
    CONSTRAINT uk_password_reset_hash UNIQUE (token_hash),
    CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE hospitals (
    id VARCHAR(36) NOT NULL,
    name VARCHAR(255) NOT NULL,
    facility_type VARCHAR(40) NOT NULL,
    address_line VARCHAR(255) NOT NULL,
    city VARCHAR(120) NOT NULL,
    state VARCHAR(120) NOT NULL,
    postal_code VARCHAR(32),
    country VARCHAR(100),
    phone VARCHAR(40) NOT NULL,
    email VARCHAR(255),
    website VARCHAR(255),
    emergency_available BOOLEAN NOT NULL DEFAULT FALSE,
    telehealth_supported BOOLEAN NOT NULL DEFAULT FALSE,
    verification_status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    accreditation_number VARCHAR(120),
    description TEXT,
    specialties_json TEXT,
    bed_capacity INT,
    operating_hours VARCHAR(255),
    review_notes TEXT,
    submitted_by_email VARCHAR(255),
    document_urls_json TEXT,
    reviewed_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_hospitals PRIMARY KEY (id)
);
CREATE INDEX idx_hospitals_city ON hospitals (city);
CREATE INDEX idx_hospitals_verification ON hospitals (verification_status);

CREATE TABLE hospital_settings (
    hospital_id VARCHAR(36) NOT NULL,
    auto_confirm_appointments BOOLEAN NOT NULL DEFAULT FALSE,
    allow_telehealth BOOLEAN NOT NULL DEFAULT TRUE,
    default_slot_duration_minutes INT NOT NULL DEFAULT 30,
    cancellation_window_hours INT NOT NULL DEFAULT 24,
    notify_on_new_appointment_request BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_hospital_settings PRIMARY KEY (hospital_id),
    CONSTRAINT fk_hospital_settings_hospital FOREIGN KEY (hospital_id) REFERENCES hospitals (id) ON DELETE CASCADE
);

CREATE TABLE hospital_departments (
    id VARCHAR(36) NOT NULL,
    hospital_id VARCHAR(36) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    head_doctor_name VARCHAR(255),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_hospital_departments PRIMARY KEY (id),
    CONSTRAINT fk_dept_hospital FOREIGN KEY (hospital_id) REFERENCES hospitals (id) ON DELETE CASCADE
);
CREATE INDEX idx_dept_hospital ON hospital_departments (hospital_id);

CREATE TABLE patient_profiles (
    id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    date_of_birth DATE,
    gender VARCHAR(32),
    blood_group VARCHAR(16),
    height_cm DOUBLE,
    weight_kg DOUBLE,
    allergies_json TEXT,
    chronic_conditions_json TEXT,
    current_medications_json TEXT,
    surgical_history TEXT,
    emergency_contact_name VARCHAR(255),
    emergency_contact_phone VARCHAR(40),
    emergency_contact_relation VARCHAR(80),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_patient_profiles PRIMARY KEY (id),
    CONSTRAINT uk_patient_profiles_user UNIQUE (user_id),
    CONSTRAINT fk_patient_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE doctor_profiles (
    id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    specialty VARCHAR(150) NOT NULL,
    sub_specialties_json TEXT,
    qualifications VARCHAR(255) NOT NULL,
    medical_license_number VARCHAR(120) NOT NULL,
    licensing_authority VARCHAR(255) NOT NULL,
    years_of_experience INT NOT NULL DEFAULT 0,
    city VARCHAR(120),
    bio TEXT,
    languages_json TEXT,
    consultation_modes_json TEXT,
    consultation_fee DECIMAL(10, 2),
    currency VARCHAR(8) DEFAULT '$',
    accepting_new_patients BOOLEAN NOT NULL DEFAULT TRUE,
    verification_status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    review_notes TEXT,
    document_urls_json TEXT,
    reviewed_at TIMESTAMP NULL,
    requested_hospital_name VARCHAR(255),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_doctor_profiles PRIMARY KEY (id),
    CONSTRAINT uk_doctor_profiles_user UNIQUE (user_id),
    CONSTRAINT fk_doctor_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_doctor_specialty ON doctor_profiles (specialty);
CREATE INDEX idx_doctor_city ON doctor_profiles (city);
CREATE INDEX idx_doctor_verification ON doctor_profiles (verification_status);

CREATE TABLE doctor_hospitals (
    id VARCHAR(36) NOT NULL,
    doctor_id VARCHAR(36) NOT NULL,
    hospital_id VARCHAR(36) NOT NULL,
    department_id VARCHAR(36),
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_doctor_hospitals PRIMARY KEY (id),
    CONSTRAINT uk_doctor_hospital UNIQUE (doctor_id, hospital_id),
    CONSTRAINT fk_dh_doctor FOREIGN KEY (doctor_id) REFERENCES doctor_profiles (id) ON DELETE CASCADE,
    CONSTRAINT fk_dh_hospital FOREIGN KEY (hospital_id) REFERENCES hospitals (id) ON DELETE CASCADE,
    CONSTRAINT fk_dh_department FOREIGN KEY (department_id) REFERENCES hospital_departments (id) ON DELETE SET NULL
);
CREATE INDEX idx_dh_hospital ON doctor_hospitals (hospital_id);

CREATE TABLE doctor_availability (
    id VARCHAR(36) NOT NULL,
    doctor_id VARCHAR(36) NOT NULL,
    hospital_id VARCHAR(36),
    day_of_week VARCHAR(16) NOT NULL,
    start_time VARCHAR(8) NOT NULL,
    end_time VARCHAR(8) NOT NULL,
    slot_duration_minutes INT NOT NULL DEFAULT 30,
    consultation_mode VARCHAR(16) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_doctor_availability PRIMARY KEY (id),
    CONSTRAINT fk_avail_doctor FOREIGN KEY (doctor_id) REFERENCES doctor_profiles (id) ON DELETE CASCADE,
    CONSTRAINT fk_avail_hospital FOREIGN KEY (hospital_id) REFERENCES hospitals (id) ON DELETE SET NULL
);
CREATE INDEX idx_avail_doctor_day ON doctor_availability (doctor_id, day_of_week);

CREATE TABLE doctor_availability_exceptions (
    id VARCHAR(36) NOT NULL,
    doctor_id VARCHAR(36) NOT NULL,
    exception_date DATE NOT NULL,
    available BOOLEAN NOT NULL DEFAULT FALSE,
    reason VARCHAR(255),
    custom_start_time VARCHAR(8),
    custom_end_time VARCHAR(8),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_doctor_avail_exceptions PRIMARY KEY (id),
    CONSTRAINT fk_avail_ex_doctor FOREIGN KEY (doctor_id) REFERENCES doctor_profiles (id) ON DELETE CASCADE
);
CREATE INDEX idx_avail_ex_doctor_date ON doctor_availability_exceptions (doctor_id, exception_date);

CREATE TABLE appointments (
    id VARCHAR(36) NOT NULL,
    reference_code VARCHAR(32) NOT NULL,
    patient_id VARCHAR(36) NOT NULL,
    doctor_id VARCHAR(36) NOT NULL,
    hospital_id VARCHAR(36),
    department_id VARCHAR(36),
    scheduled_at TIMESTAMP NOT NULL,
    duration_minutes INT NOT NULL DEFAULT 30,
    consultation_mode VARCHAR(16) NOT NULL,
    status VARCHAR(24) NOT NULL,
    reason_for_visit TEXT NOT NULL,
    symptoms_summary TEXT,
    attached_report_ids_json TEXT,
    notes_for_doctor TEXT,
    cancellation_reason TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_appointments PRIMARY KEY (id),
    CONSTRAINT uk_appointments_ref UNIQUE (reference_code),
    CONSTRAINT fk_appt_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles (id) ON DELETE CASCADE,
    CONSTRAINT fk_appt_doctor FOREIGN KEY (doctor_id) REFERENCES doctor_profiles (id) ON DELETE CASCADE,
    CONSTRAINT fk_appt_hospital FOREIGN KEY (hospital_id) REFERENCES hospitals (id) ON DELETE SET NULL,
    CONSTRAINT fk_appt_department FOREIGN KEY (department_id) REFERENCES hospital_departments (id) ON DELETE SET NULL
);
CREATE INDEX idx_appt_patient_sched ON appointments (patient_id, scheduled_at);
CREATE INDEX idx_appt_doctor_sched ON appointments (doctor_id, scheduled_at);
CREATE INDEX idx_appt_hospital_status ON appointments (hospital_id, status);

CREATE TABLE consultation_notes (
    id VARCHAR(36) NOT NULL,
    appointment_id VARCHAR(36) NOT NULL,
    patient_id VARCHAR(36) NOT NULL,
    doctor_id VARCHAR(36) NOT NULL,
    subjective TEXT NOT NULL,
    objective TEXT NOT NULL,
    assessment TEXT NOT NULL,
    plan TEXT NOT NULL,
    follow_up_recommended BOOLEAN NOT NULL DEFAULT FALSE,
    follow_up_date DATE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_consultation_notes PRIMARY KEY (id),
    CONSTRAINT fk_note_appointment FOREIGN KEY (appointment_id) REFERENCES appointments (id) ON DELETE CASCADE,
    CONSTRAINT fk_note_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles (id) ON DELETE CASCADE,
    CONSTRAINT fk_note_doctor FOREIGN KEY (doctor_id) REFERENCES doctor_profiles (id) ON DELETE CASCADE
);
CREATE INDEX idx_notes_doctor_patient ON consultation_notes (doctor_id, patient_id);

CREATE TABLE symptom_assessments (
    id VARCHAR(36) NOT NULL,
    patient_id VARCHAR(36) NOT NULL,
    primary_symptoms TEXT NOT NULL,
    duration VARCHAR(120) NOT NULL,
    severity VARCHAR(24) NOT NULL,
    urgency_level VARCHAR(32) NOT NULL,
    emergency_alert_triggered BOOLEAN NOT NULL DEFAULT FALSE,
    emergency_guidance TEXT,
    summary TEXT NOT NULL,
    explainable_factors_json TEXT,
    recommended_specialties_json TEXT,
    recommended_next_steps_json TEXT,
    questions_for_doctor_json TEXT,
    uncertainty_notes TEXT,
    disclaimer TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_symptom_assessments PRIMARY KEY (id),
    CONSTRAINT fk_sa_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles (id) ON DELETE CASCADE
);
CREATE INDEX idx_sa_patient_created ON symptom_assessments (patient_id, created_at);

CREATE TABLE medical_reports (
    id VARCHAR(36) NOT NULL,
    patient_id VARCHAR(36) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    storage_path VARCHAR(500) NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    report_type VARCHAR(150),
    lab_or_facility_name VARCHAR(255),
    report_date DATE,
    analysis_status VARCHAR(32) NOT NULL,
    summary TEXT,
    findings_json TEXT,
    unclear_data_warnings_json TEXT,
    recommended_questions_json TEXT,
    disclaimer TEXT,
    uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_medical_reports PRIMARY KEY (id),
    CONSTRAINT fk_mr_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles (id) ON DELETE CASCADE
);
CREATE INDEX idx_mr_patient_uploaded ON medical_reports (patient_id, uploaded_at);

CREATE TABLE extracted_report_values (
    id VARCHAR(36) NOT NULL,
    report_id VARCHAR(36) NOT NULL,
    parameter_name VARCHAR(255) NOT NULL,
    metric_value VARCHAR(120) NOT NULL,
    unit VARCHAR(64),
    reference_range VARCHAR(120),
    flag VARCHAR(24) NOT NULL,
    plain_language_note TEXT,
    CONSTRAINT pk_extracted_report_values PRIMARY KEY (id),
    CONSTRAINT fk_erv_report FOREIGN KEY (report_id) REFERENCES medical_reports (id) ON DELETE CASCADE
);
CREATE INDEX idx_erv_report ON extracted_report_values (report_id);

CREATE TABLE consent_records (
    id VARCHAR(36) NOT NULL,
    patient_id VARCHAR(36) NOT NULL,
    doctor_id VARCHAR(36) NOT NULL,
    appointment_id VARCHAR(36),
    consent_scope VARCHAR(255) NOT NULL,
    shared_report_ids_json TEXT,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    granted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMP NULL,
    CONSTRAINT pk_consent_records PRIMARY KEY (id),
    CONSTRAINT fk_cr_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles (id) ON DELETE CASCADE,
    CONSTRAINT fk_cr_doctor FOREIGN KEY (doctor_id) REFERENCES doctor_profiles (id) ON DELETE CASCADE,
    CONSTRAINT fk_cr_appointment FOREIGN KEY (appointment_id) REFERENCES appointments (id) ON DELETE SET NULL
);
CREATE INDEX idx_cr_patient_doctor ON consent_records (patient_id, doctor_id, active);

CREATE TABLE notifications (
    id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(32) NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    action_url VARCHAR(255),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_notifications PRIMARY KEY (id),
    CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX idx_notif_user_read ON notifications (user_id, is_read, created_at);

CREATE TABLE audit_events (
    id VARCHAR(36) NOT NULL,
    actor_id VARCHAR(36),
    actor_email VARCHAR(255) NOT NULL,
    actor_role VARCHAR(32) NOT NULL,
    action VARCHAR(120) NOT NULL,
    resource_type VARCHAR(80) NOT NULL,
    resource_id VARCHAR(64),
    ip_address VARCHAR(64),
    severity VARCHAR(24) NOT NULL,
    outcome VARCHAR(24) NOT NULL,
    details TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_audit_events PRIMARY KEY (id)
);
CREATE INDEX idx_audit_created ON audit_events (created_at);
CREATE INDEX idx_audit_severity_outcome ON audit_events (severity, outcome);

CREATE TABLE ai_activity_logs (
    id VARCHAR(36) NOT NULL,
    session_id VARCHAR(64) NOT NULL,
    feature_type VARCHAR(40) NOT NULL,
    user_role VARCHAR(32) NOT NULL,
    urgency_or_status VARCHAR(40) NOT NULL,
    emergency_flagged BOOLEAN NOT NULL DEFAULT FALSE,
    unclear_data_flagged BOOLEAN NOT NULL DEFAULT FALSE,
    latency_ms BIGINT,
    model_version VARCHAR(64),
    disclaimer_displayed BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_ai_activity_logs PRIMARY KEY (id)
);
CREATE INDEX idx_ai_logs_feature ON ai_activity_logs (feature_type, created_at);

CREATE TABLE role_permissions (
    role_name VARCHAR(32) NOT NULL,
    description VARCHAR(500) NOT NULL,
    permissions_json TEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_role_permissions PRIMARY KEY (role_name)
);

CREATE TABLE platform_settings (
    id INT NOT NULL,
    symptom_assistant_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    report_analyzer_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    require_doctor_verification_before_booking BOOLEAN NOT NULL DEFAULT TRUE,
    require_hospital_verification_before_listing BOOLEAN NOT NULL DEFAULT TRUE,
    max_report_upload_size_mb INT NOT NULL DEFAULT 15,
    audit_retention_days INT NOT NULL DEFAULT 365,
    maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
    emergency_banner_text TEXT,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_platform_settings PRIMARY KEY (id)
);

CREATE TABLE contact_inquiries (
    id VARCHAR(36) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    organization VARCHAR(255),
    topic VARCHAR(40) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_contact_inquiries PRIMARY KEY (id)
);
