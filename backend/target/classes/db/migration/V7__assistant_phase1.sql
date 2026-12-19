-- V7: Phase 1 assistant execution, consent, and structured output audit (additive only)
-- Patient ownership and access rules remain unchanged from V6.

ALTER TABLE assistant_messages ADD COLUMN structured_output_json TEXT NULL;

ALTER TABLE assistant_runs ADD COLUMN consent_granted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE assistant_runs ADD COLUMN consent_policy_version VARCHAR(40) NULL;
ALTER TABLE assistant_runs ADD COLUMN llm_used BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE assistant_runs ADD COLUMN model VARCHAR(100) NULL;
ALTER TABLE assistant_runs ADD COLUMN agent_results_json TEXT NULL;

CREATE INDEX idx_assistant_conversations_retention ON assistant_conversations (updated_at);
CREATE INDEX idx_assistant_messages_retention ON assistant_messages (created_at);
CREATE INDEX idx_assistant_runs_retention ON assistant_runs (created_at);
