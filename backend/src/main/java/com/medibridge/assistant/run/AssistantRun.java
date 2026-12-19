package com.medibridge.assistant.run;

import com.medibridge.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;

import java.time.Instant;

/**
 * One orchestrated request/response cycle. Routing metadata is stored for audit and evaluation.
 */
@Entity
@Table(name = "assistant_runs")
public class AssistantRun extends BaseEntity {

    @Column(name = "conversation_id", nullable = false, length = 36)
    private String conversationId;

    @Column(name = "patient_id", nullable = false, length = 36)
    private String patientId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private AssistantRunStatus status = AssistantRunStatus.PENDING;

    @Column(name = "routing_policy_version", length = 40)
    private String routingPolicyVersion;

    @Column(name = "selected_agents_json", columnDefinition = "TEXT")
    private String selectedAgentsJson;

    @Column(name = "routing_reasons_json", columnDefinition = "TEXT")
    private String routingReasonsJson;

    @Column(name = "requested_message_id", length = 36)
    private String requestedMessageId;

    @Column(name = "response_message_id", length = 36)
    private String responseMessageId;

    @Column(name = "error_code", length = 80)
    private String errorCode;

    @Column(name = "consent_granted", nullable = false)
    private boolean consentGranted = false;

    @Column(name = "consent_policy_version", length = 40)
    private String consentPolicyVersion;

    @Column(name = "llm_used", nullable = false)
    private boolean llmUsed = false;

    @Column(length = 100)
    private String model;

    @Column(name = "agent_results_json", columnDefinition = "TEXT")
    private String agentResultsJson;

    @Column(name = "started_at")
    private Instant startedAt;

    @Column(name = "completed_at")
    private Instant completedAt;

    public String getConversationId() {
        return conversationId;
    }

    public void setConversationId(String conversationId) {
        this.conversationId = conversationId;
    }

    public String getPatientId() {
        return patientId;
    }

    public void setPatientId(String patientId) {
        this.patientId = patientId;
    }

    public AssistantRunStatus getStatus() {
        return status;
    }

    public void setStatus(AssistantRunStatus status) {
        this.status = status;
    }

    public String getRoutingPolicyVersion() {
        return routingPolicyVersion;
    }

    public void setRoutingPolicyVersion(String routingPolicyVersion) {
        this.routingPolicyVersion = routingPolicyVersion;
    }

    public String getSelectedAgentsJson() {
        return selectedAgentsJson;
    }

    public void setSelectedAgentsJson(String selectedAgentsJson) {
        this.selectedAgentsJson = selectedAgentsJson;
    }

    public String getRoutingReasonsJson() {
        return routingReasonsJson;
    }

    public void setRoutingReasonsJson(String routingReasonsJson) {
        this.routingReasonsJson = routingReasonsJson;
    }

    public String getRequestedMessageId() {
        return requestedMessageId;
    }

    public void setRequestedMessageId(String requestedMessageId) {
        this.requestedMessageId = requestedMessageId;
    }

    public String getResponseMessageId() {
        return responseMessageId;
    }

    public void setResponseMessageId(String responseMessageId) {
        this.responseMessageId = responseMessageId;
    }

    public String getErrorCode() {
        return errorCode;
    }

    public void setErrorCode(String errorCode) {
        this.errorCode = errorCode;
    }

    public boolean isConsentGranted() {
        return consentGranted;
    }

    public void setConsentGranted(boolean consentGranted) {
        this.consentGranted = consentGranted;
    }

    public String getConsentPolicyVersion() {
        return consentPolicyVersion;
    }

    public void setConsentPolicyVersion(String consentPolicyVersion) {
        this.consentPolicyVersion = consentPolicyVersion;
    }

    public boolean isLlmUsed() {
        return llmUsed;
    }

    public void setLlmUsed(boolean llmUsed) {
        this.llmUsed = llmUsed;
    }

    public String getModel() {
        return model;
    }

    public void setModel(String model) {
        this.model = model;
    }

    public String getAgentResultsJson() {
        return agentResultsJson;
    }

    public void setAgentResultsJson(String agentResultsJson) {
        this.agentResultsJson = agentResultsJson;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public void setStartedAt(Instant startedAt) {
        this.startedAt = startedAt;
    }

    public Instant getCompletedAt() {
        return completedAt;
    }

    public void setCompletedAt(Instant completedAt) {
        this.completedAt = completedAt;
    }
}
