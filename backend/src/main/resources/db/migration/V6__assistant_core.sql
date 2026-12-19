-- V6: multi-agent assistant foundation (additive only)
-- Phase 0 persists patient-owned conversations, messages, and orchestration runs.
-- No clinical records, agents, retrieval data, or seed data are added by this migration.

CREATE TABLE assistant_conversations (
    id VARCHAR(36) NOT NULL,
    patient_id VARCHAR(36) NOT NULL,
    title VARCHAR(255),
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    last_message_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_assistant_conversations PRIMARY KEY (id),
    CONSTRAINT fk_assistant_conversation_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles (id) ON DELETE CASCADE
);
CREATE INDEX idx_assistant_conversations_patient ON assistant_conversations (patient_id, updated_at);

CREATE TABLE assistant_runs (
    id VARCHAR(36) NOT NULL,
    conversation_id VARCHAR(36) NOT NULL,
    patient_id VARCHAR(36) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    routing_policy_version VARCHAR(40),
    selected_agents_json TEXT,
    routing_reasons_json TEXT,
    requested_message_id VARCHAR(36),
    response_message_id VARCHAR(36),
    error_code VARCHAR(80),
    started_at TIMESTAMP NULL,
    completed_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_assistant_runs PRIMARY KEY (id),
    CONSTRAINT fk_assistant_run_conversation FOREIGN KEY (conversation_id) REFERENCES assistant_conversations (id) ON DELETE CASCADE,
    CONSTRAINT fk_assistant_run_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles (id) ON DELETE CASCADE
);
CREATE INDEX idx_assistant_runs_conversation ON assistant_runs (conversation_id, created_at);
CREATE INDEX idx_assistant_runs_patient ON assistant_runs (patient_id, created_at);

CREATE TABLE assistant_messages (
    id VARCHAR(36) NOT NULL,
    conversation_id VARCHAR(36) NOT NULL,
    run_id VARCHAR(36) NULL,
    role VARCHAR(24) NOT NULL,
    content TEXT NOT NULL,
    content_format VARCHAR(24) NOT NULL DEFAULT 'PLAIN_TEXT',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT pk_assistant_messages PRIMARY KEY (id),
    CONSTRAINT fk_assistant_message_conversation FOREIGN KEY (conversation_id) REFERENCES assistant_conversations (id) ON DELETE CASCADE,
    CONSTRAINT fk_assistant_message_run FOREIGN KEY (run_id) REFERENCES assistant_runs (id) ON DELETE SET NULL
);
CREATE INDEX idx_assistant_messages_conversation ON assistant_messages (conversation_id, created_at);
CREATE INDEX idx_assistant_messages_run ON assistant_messages (run_id);
