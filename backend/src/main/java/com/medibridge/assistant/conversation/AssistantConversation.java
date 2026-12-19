package com.medibridge.assistant.conversation;

import com.medibridge.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * Patient-owned assistant conversation. Every repository access must be scoped by patient id.
 */
@Entity
@Table(name = "assistant_conversations")
public class AssistantConversation extends BaseEntity {

    @Column(name = "patient_id", nullable = false, length = 36)
    private String patientId;

    @Column(length = 255)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private AssistantConversationStatus status = AssistantConversationStatus.ACTIVE;

    @Column(name = "last_message_at")
    private Instant lastMessageAt;

    public String getPatientId() {
        return patientId;
    }

    public void setPatientId(String patientId) {
        this.patientId = patientId;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public AssistantConversationStatus getStatus() {
        return status;
    }

    public void setStatus(AssistantConversationStatus status) {
        this.status = status;
    }

    public Instant getLastMessageAt() {
        return lastMessageAt;
    }

    public void setLastMessageAt(Instant lastMessageAt) {
        this.lastMessageAt = lastMessageAt;
    }
}
