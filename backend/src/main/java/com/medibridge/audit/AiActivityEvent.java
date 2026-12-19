package com.medibridge.audit;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "ai_activity_logs")
public class AiActivityEvent {

    @Id
    @Column(length = 36, nullable = false, updatable = false)
    private String id;

    @Column(name = "session_id", nullable = false, length = 64)
    private String sessionId;

    @Column(name = "feature_type", nullable = false, length = 40)
    private String featureType;

    @Column(name = "user_role", nullable = false, length = 32)
    private String userRole;

    @Column(name = "urgency_or_status", nullable = false, length = 40)
    private String urgencyOrStatus;

    @Column(name = "emergency_flagged", nullable = false)
    private boolean emergencyFlagged;

    @Column(name = "unclear_data_flagged", nullable = false)
    private boolean unclearDataFlagged;

    @Column(name = "latency_ms")
    private Long latencyMs;

    @Column(name = "model_version", length = 64)
    private String modelVersion;

    @Column(name = "disclaimer_displayed", nullable = false)
    private boolean disclaimerDisplayed = true;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        if (this.id == null) {
            this.id = UUID.randomUUID().toString();
        }
        if (this.createdAt == null) {
            this.createdAt = Instant.now();
        }
    }

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public String getSessionId() {
        return sessionId;
    }

    public void setSessionId(String sessionId) {
        this.sessionId = sessionId;
    }

    public String getFeatureType() {
        return featureType;
    }

    public void setFeatureType(String featureType) {
        this.featureType = featureType;
    }

    public String getUserRole() {
        return userRole;
    }

    public void setUserRole(String userRole) {
        this.userRole = userRole;
    }

    public String getUrgencyOrStatus() {
        return urgencyOrStatus;
    }

    public void setUrgencyOrStatus(String urgencyOrStatus) {
        this.urgencyOrStatus = urgencyOrStatus;
    }

    public boolean isEmergencyFlagged() {
        return emergencyFlagged;
    }

    public void setEmergencyFlagged(boolean emergencyFlagged) {
        this.emergencyFlagged = emergencyFlagged;
    }

    public boolean isUnclearDataFlagged() {
        return unclearDataFlagged;
    }

    public void setUnclearDataFlagged(boolean unclearDataFlagged) {
        this.unclearDataFlagged = unclearDataFlagged;
    }

    public Long getLatencyMs() {
        return latencyMs;
    }

    public void setLatencyMs(Long latencyMs) {
        this.latencyMs = latencyMs;
    }

    public String getModelVersion() {
        return modelVersion;
    }

    public void setModelVersion(String modelVersion) {
        this.modelVersion = modelVersion;
    }

    public boolean isDisclaimerDisplayed() {
        return disclaimerDisplayed;
    }

    public void setDisclaimerDisplayed(boolean disclaimerDisplayed) {
        this.disclaimerDisplayed = disclaimerDisplayed;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }
}
