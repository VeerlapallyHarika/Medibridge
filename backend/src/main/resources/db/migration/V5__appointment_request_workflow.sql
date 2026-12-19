-- V5: appointment request workflow support (additive)
ALTER TABLE appointments ADD COLUMN patient_contact_number VARCHAR(40) NULL;
ALTER TABLE appointments ADD COLUMN preferred_time_note VARCHAR(120) NULL;
ALTER TABLE appointments ADD COLUMN request_type VARCHAR(32) NOT NULL DEFAULT 'SLOT_BOOKING';

-- Widen status for PENDING_HOSPITAL_CONFIRMATION (27 chars)
ALTER TABLE appointments MODIFY COLUMN status VARCHAR(40) NOT NULL;
