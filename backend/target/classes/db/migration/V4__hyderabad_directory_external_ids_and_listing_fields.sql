-- MediBridge V4: Stable external IDs and Hyderabad directory listing metadata
-- Additive only. Preserves V1/V2/V3 and existing data.

ALTER TABLE hospitals ADD COLUMN external_id VARCHAR(120) NULL;
ALTER TABLE hospitals ADD COLUMN branch_name VARCHAR(255) NULL;
ALTER TABLE hospitals ADD COLUMN directory_source_urls_json TEXT NULL;
ALTER TABLE hospitals ADD COLUMN listing_status VARCHAR(40) NULL;

ALTER TABLE doctor_profiles ADD COLUMN external_id VARCHAR(120) NULL;
ALTER TABLE doctor_profiles ADD COLUMN external_hospital_id VARCHAR(120) NULL;
ALTER TABLE doctor_profiles ADD COLUMN designation VARCHAR(255) NULL;
ALTER TABLE doctor_profiles ADD COLUMN experience_text VARCHAR(255) NULL;
ALTER TABLE doctor_profiles ADD COLUMN published_consultation_window VARCHAR(500) NULL;
ALTER TABLE doctor_profiles ADD COLUMN directory_status VARCHAR(60) NULL;
ALTER TABLE doctor_profiles ADD COLUMN booking_mode VARCHAR(60) NULL;
ALTER TABLE doctor_profiles ADD COLUMN medibridge_registered BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE doctor_profiles ADD COLUMN medibridge_credential_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE doctor_profiles ADD COLUMN live_medibridge_availability BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE doctor_profiles ADD COLUMN booking_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX uk_hospitals_external_id ON hospitals (external_id);
CREATE UNIQUE INDEX uk_doctor_profiles_external_id ON doctor_profiles (external_id);
CREATE INDEX idx_doctor_profiles_external_hospital_id ON doctor_profiles (external_hospital_id);
