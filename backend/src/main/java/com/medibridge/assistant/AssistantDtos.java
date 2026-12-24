package com.medibridge.assistant;

import com.medibridge.assessment.SymptomAssessmentDtos;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class AssistantDtos {

    private AssistantDtos() {
    }

    public record AssistantStatus(
            boolean enabled,
            String featureMessage,
            int retentionDays,
            String retentionPolicy,
            String emergencyScreeningDisclosure,
            String aiConsentDisclosure,
            boolean symptomCapabilityEnabled,
            boolean generalGuidanceCapabilityEnabled,
            boolean reportAnalysisCapabilityEnabled,
            boolean knowledgeRetrievalCapabilityEnabled,
            boolean explainabilityCapabilityEnabled
    ) {
    }

    public record CreateConversationRequest(
            @Size(max = 255, message = "Conversation title must be 255 characters or fewer")
            String title
    ) {
    }

    public record ConversationDto(
            String id,
            String title,
            String status,
            Instant lastMessageAt,
            Instant createdAt,
            Instant updatedAt
    ) {
    }

    public record MessageDto(
            String id,
            String runId,
            String role,
            String content,
            String contentFormat,
            Map<String, Object> structuredOutput,
            Instant createdAt
    ) {
    }

    public record SymptomContext(
            @Size(max = 4000, message = "Symptom description must be 4000 characters or fewer")
            String primarySymptoms,
            @Size(max = 120, message = "Duration must be 120 characters or fewer")
            String duration,
            @Size(max = 24, message = "Severity must be 24 characters or fewer")
            String severity,
            Integer age,
            @Size(max = 40, message = "Biological sex must be 40 characters or fewer")
            String biologicalSex,
            @Size(max = 1000, message = "Existing conditions must be 1000 characters or fewer")
            String existingConditions,
            @Size(max = 1000, message = "Current medications must be 1000 characters or fewer")
            String currentMedications,
            @Size(max = 500, message = "Allergies must be 500 characters or fewer")
            String allergies,
            @Valid
            SymptomAssessmentDtos.RedFlagChecklist redFlagChecklist
    ) {
    }

    public record SendMessageRequest(
            @NotBlank(message = "A message is required")
            @Size(max = 20000, message = "Message must be 20000 characters or fewer")
            String message,
            Boolean aiConsentGranted,
            @Size(max = 16, message = "Locale must be 16 characters or fewer")
            String locale,
            @Valid
            SymptomContext symptomContext,
            @Size(max = 64, message = "Report reference id must be 64 characters or fewer")
            String reportId
    ) {
        public SendMessageRequest(
                String message,
                Boolean aiConsentGranted,
                String locale,
                SymptomContext symptomContext
        ) {
            this(message, aiConsentGranted, locale, symptomContext, null);
        }
    }

    public record ConversationReportDto(
            String reportId,
            String fileName,
            String reportType,
            String reportDate,
            String labOrFacilityName,
            String analysisStatus,
            int extractedMetricCount,
            Instant uploadedAt
    ) {
    }

    public record AssistantResponse(
            String conversationId,
            String runId,
            String runStatus,
            MessageDto message,
            String responseType,
            String urgencyLevel,
            boolean emergencyAlertTriggered,
            boolean aiConsentGranted,
            boolean llmUsed,
            String model,
            List<String> selectedAgents,
            List<String> executedAgents,
            List<String> routingReasons,
            String summary,
            List<String> keyPoints,
            List<String> limitations,
            List<String> nextSteps,
            List<String> questionsForDoctor,
            List<String> recommendedSpecialties,
            String emergencyGuidance,
            Map<String, Object> structuredOutput,
            String disclaimer,
            int retentionDays,
            Instant createdAt
    ) {
    }

    /**
     * Patient-facing view of the actual execution of one assistant run.
     *
     * <p>Contains only routing metadata, execution status/timings, and safe user-facing summaries.
     * Hidden reasoning, system prompts, credentials, and raw patient records are never included.</p>
     */
    public record WorkflowSnapshot(
            String conversationId,
            String runId,
            String runStatus,
            boolean available,
            boolean live,
            boolean detailsUnavailable,
            boolean emergencyEscalation,
            String responseType,
            String startedAt,
            String completedAt,
            Long totalDurationMs,
            String errorCode,
            String parallelGroup,
            List<String> routingReasons,
            List<AgentExecution> agents
    ) {
    }

    public record AgentExecution(
            String agent,
            String displayName,
            String description,
            String status,
            boolean selected,
            int stage,
            String parallelGroup,
            String startedAt,
            String completedAt,
            Long durationMs,
            String summary,
            String routingReason,
            List<String> limitations,
            List<String> safetyFlags,
            List<String> evidence,
            List<String> uncertainties
    ) {
    }
}
