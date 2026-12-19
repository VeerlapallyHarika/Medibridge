-- MediBridge V3: Real-world hospital/doctor directory metadata and directory-only doctor support
-- Additive only. Preserves V1/V2 schema and existing data.

ALTER TABLE hospitals ADD COLUMN source_name VARCHAR(255) NULL;
ALTER TABLE hospitals ADD COLUMN source_url VARCHAR(500) NULL;
ALTER TABLE hospitals ADD COLUMN last_verified_at TIMESTAMP NULL;

ALTER TABLE doctor_profiles MODIFY COLUMN user_id VARCHAR(36) NULL;
ALTER TABLE doctor_profiles MODIFY COLUMN medical_license_number VARCHAR(120) NULL;
ALTER TABLE doctor_profiles MODIFY COLUMN licensing_authority VARCHAR(255) NULL;
ALTER TABLE doctor_profiles MODIFY COLUMN qualifications VARCHAR(255) NULL;
ALTER TABLE doctor_profiles ADD COLUMN display_name VARCHAR(255) NULL;
ALTER TABLE doctor_profiles ADD COLUMN telehealth_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE doctor_profiles ADD COLUMN listing_type VARCHAR(32) NOT NULL DEFAULT 'REGISTERED';
ALTER TABLE doctor_profiles ADD COLUMN claim_status VARCHAR(32) NOT NULL DEFAULT 'CLAIMED';
ALTER TABLE doctor_profiles ADD COLUMN source_name VARCHAR(255) NULL;
ALTER TABLE doctor_profiles ADD COLUMN source_url VARCHAR(500) NULL;
ALTER TABLE doctor_profiles ADD COLUMN last_verified_at TIMESTAMP NULL;
ALTER TABLE doctor_profiles ADD COLUMN public_contact_phone VARCHAR(40) NULL;
ALTER TABLE doctor_profiles ADD COLUMN public_contact_email VARCHAR(255) NULL;
ALTER TABLE doctor_profiles ADD COLUMN public_contact_website VARCHAR(255) NULL;
ALTER TABLE doctor_profiles ADD COLUMN verified_at TIMESTAMP NULL;

CREATE INDEX idx_doctor_profiles_listing_type ON doctor_profiles (listing_type);
CREATE INDEX idx_doctor_profiles_claim_status ON doctor_profiles (claim_status);
CREATE INDEX idx_hospitals_source_url ON hospitals (source_url);

CREATE TABLE doctor_profile_claim_requests (
    id VARCHAR(36) NOT NULL,
    doctor_profile_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    medical_license_number VARCHAR(120) NOT NULL,
    licensing_authority VARCHAR(255) NOT NULL,
    qualifications VARCHAR(255) NOT NULL,
    years_of_experience INT NOT NULL DEFAULT 0,
    current_hospital_affiliation VARCHAR(255),
    proof_notes TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    reviewed_by_user_id VARCHAR(36),
    reviewed_at TIMESTAMP NULL,
    review_notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_doctor_profile_claim_requests PRIMARY KEY (id),
    CONSTRAINT fk_doctor_claim_profile FOREIGN KEY (doctor_profile_id) REFERENCES doctor_profiles(id),
    CONSTRAINT fk_doctor_claim_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX idx_doctor_claim_profile ON doctor_profile_claim_requests (doctor_profile_id);
CREATE INDEX idx_doctor_claim_user ON doctor_profile_claim_requests (user_id);
CREATE INDEX idx_doctor_claim_status ON doctor_profile_claim_requests (status);
