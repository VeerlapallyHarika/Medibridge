-- V8: Preserve millisecond precision on assistant timestamps so rapid consecutive
-- user/assistant messages and sub-second runs retain exact chronological order and duration.

ALTER TABLE assistant_conversations MODIFY COLUMN last_message_at TIMESTAMP(3) NULL;
ALTER TABLE assistant_conversations MODIFY COLUMN created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
ALTER TABLE assistant_conversations MODIFY COLUMN updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

ALTER TABLE assistant_runs MODIFY COLUMN started_at TIMESTAMP(3) NULL;
ALTER TABLE assistant_runs MODIFY COLUMN completed_at TIMESTAMP(3) NULL;
ALTER TABLE assistant_runs MODIFY COLUMN created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
ALTER TABLE assistant_runs MODIFY COLUMN updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

ALTER TABLE assistant_messages MODIFY COLUMN created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
