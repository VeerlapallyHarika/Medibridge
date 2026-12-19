package com.medibridge.assistant.run;

/**
 * Lifecycle state of one orchestrated assistant run.
 */
public enum AssistantRunStatus {
    PENDING,
    RUNNING,
    COMPLETED,
    PARTIAL,
    FAILED,
    BLOCKED,
    CANCELLED;

    public boolean isTerminal() {
        return this != PENDING && this != RUNNING;
    }
}
