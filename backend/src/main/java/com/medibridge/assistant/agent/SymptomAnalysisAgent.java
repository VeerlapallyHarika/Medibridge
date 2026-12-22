package com.medibridge.assistant.agent;

import com.medibridge.ai.AiGatewayService;
import com.medibridge.assistant.AssistantDtos;
import com.medibridge.assistant.SymptomAssessmentAdapter;
import com.medibridge.assessment.SymptomAssessmentDtos;
import com.medibridge.assessment.SymptomAssessmentService;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ServiceUnavailableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Symptom-analysis agent.
 *
 * <p>This agent does not implement its own clinical logic. When the patient supplies every required
 * field it delegates to the existing {@link SymptomAssessmentService}. When information is missing
 * it asks for that information instead of inventing values. It never calls the LLM before consent
 * and never fabricates a result when AI is unavailable.</p>
 */
@Component
public class SymptomAnalysisAgent implements AssistantAgent {

    private static final Logger log = LoggerFactory.getLogger(SymptomAnalysisAgent.class);

    private final SymptomAssessmentAdapter adapter;
    private final SymptomAssessmentService symptomAssessmentService;
    private final AiGatewayService aiGatewayService;

    public SymptomAnalysisAgent(
            SymptomAssessmentAdapter adapter,
            SymptomAssessmentService symptomAssessmentService,
            AiGatewayService aiGatewayService
    ) {
        this.adapter = adapter;
        this.symptomAssessmentService = symptomAssessmentService;
        this.aiGatewayService = aiGatewayService;
    }

    @Override
    public AssistantAgentType type() {
        return AssistantAgentType.SYMPTOM_ANALYSIS;
    }

    @Override
    public Set<AssistantCapability> capabilities() {
        return Set.of(AssistantCapability.SYMPTOM_ANALYSIS);
    }

    @Override
    public boolean supports(AssistantAgentRequest request) {
        if (request.requestedCapabilities().contains(AssistantCapability.SYMPTOM_ANALYSIS)) {
            return true;
        }
        return request.patientContext().get("symptomContext") instanceof AssistantDtos.SymptomContext;
    }

    @Override
    public AssistantAgentResult execute(AssistantAgentRequest request) {
        long startNanos = System.nanoTime();
        AssistantDtos.SymptomContext context = request.patientContext().get("symptomContext")
                instanceof AssistantDtos.SymptomContext symptomContext ? symptomContext : null;

        SymptomAssessmentAdapter.Validation validation = adapter.validate(request.userMessage(), context);
        if (!validation.complete()) {
            long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
            Map<String, Object> output = new LinkedHashMap<>();
            output.put("clarificationNeeded", true);
            output.put("missingFields", validation.missingFields());
            output.put("aiUsed", false);
            return new AssistantAgentResult(
                    type(),
                    AssistantAgentResultStatus.BLOCKED,
                    clarificationSummary(validation.missingFields()),
                    output,
                    List.of("No AI assessment was performed because required information is missing."),
                    List.of(),
                    latencyMs,
                    null
            );
        }

        if (!request.aiConsentGranted()) {
            long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
            Map<String, Object> output = new LinkedHashMap<>();
            output.put("consentRequired", true);
            output.put("aiUsed", false);
            output.put("deterministicScreeningCompleted", true);
            return new AssistantAgentResult(
                    type(),
                    AssistantAgentResultStatus.BLOCKED,
                    "Your required symptom details are complete, but AI-assisted symptom assessment needs your explicit consent for this request. "
                            + "Local emergency screening has already run and remains available without AI consent.",
                    output,
                    List.of("No AI processing occurred because consent was not granted for this request."),
                    List.of(),
                    latencyMs,
                    null
            );
        }

        try {
            String userId = request.patientContext().get("userId") instanceof String value && !value.isBlank()
                    ? value
                    : request.patientId();
            SymptomAssessmentDtos.SymptomAssessmentResult result =
                    symptomAssessmentService.assess(userId, validation.input());
            long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
            String model = aiGatewayService.configuredModel();
            Map<String, Object> output = toStructuredOutput(result);
            return new AssistantAgentResult(
                    type(),
                    AssistantAgentResultStatus.SUCCEEDED,
                    result.summary(),
                    output,
                    result.uncertaintyNotes() == null || result.uncertaintyNotes().isBlank()
                            ? List.of("This guidance is limited to the information you provided.")
                            : List.of(result.uncertaintyNotes()),
                    result.emergencyAlertTriggered() ? List.of("Emergency escalation was triggered.") : List.of(),
                    latencyMs,
                    result.emergencyAlertTriggered() ? null : model
            );
        } catch (ServiceUnavailableException | BadRequestException ex) {
            long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
            log.warn("SymptomAnalysisAgent failed (type={}, latencyMs={}): {}", ex.getClass().getSimpleName(), latencyMs, ex.getMessage());
            Map<String, Object> output = new LinkedHashMap<>();
            output.put("aiUnavailable", true);
            output.put("aiUsed", false);
            output.put("failureCode", ex instanceof BadRequestException ? "AI_REQUEST_REJECTED" : "AI_UNAVAILABLE");
            output.put("reason", ex.getMessage());
            return new AssistantAgentResult(
                    type(),
                    AssistantAgentResultStatus.FAILED,
                    "AI-assisted symptom assessment is currently unavailable. No AI-generated medical guidance was produced. "
                            + "Local emergency screening already ran. If your symptoms are severe or worsening, seek urgent medical care.",
                    output,
                    List.of("No assessment was produced and no clinical guidance was invented."),
                    List.of(),
                    latencyMs,
                    null
            );
        }
    }

    private Map<String, Object> toStructuredOutput(SymptomAssessmentDtos.SymptomAssessmentResult result) {
        Map<String, Object> output = new LinkedHashMap<>();
        output.put("sessionId", result.sessionId());
        output.put("urgencyLevel", result.urgencyLevel());
        output.put("emergencyAlertTriggered", result.emergencyAlertTriggered());
        output.put("emergencyGuidance", result.emergencyGuidance());
        output.put("summary", result.summary());
        output.put("keyPoints", factorText(result.explainableFactors()));
        output.put("limitations", result.uncertaintyNotes() == null ? List.of() : List.of(result.uncertaintyNotes()));
        output.put("nextSteps", result.recommendedNextSteps());
        output.put("questionsForDoctor", result.questionsForDoctor());
        output.put("recommendedSpecialties", result.recommendedSpecialties());
        output.put("disclaimer", result.disclaimer());
        return output;
    }

    private List<String> factorText(List<SymptomAssessmentDtos.SymptomReasoningFactor> factors) {
        List<String> values = new ArrayList<>();
        if (factors == null) {
            return values;
        }
        for (SymptomAssessmentDtos.SymptomReasoningFactor factor : factors) {
            if (factor == null || factor.explanation() == null || factor.explanation().isBlank()) {
                continue;
            }
            values.add(factor.factor() + ": " + factor.explanation());
        }
        return values;
    }

    private String clarificationSummary(List<String> missingFields) {
        return "I can help with your symptoms, but I need the following information before using the symptom-assessment service: "
                + String.join(", ", friendlyLabels(missingFields))
                + ". I will not guess missing clinical details.";
    }

    private List<String> friendlyLabels(List<String> missingFields) {
        List<String> labels = new ArrayList<>();
        for (String field : missingFields) {
            labels.add(switch (field) {
                case "primarySymptoms" -> "a description of your main symptoms";
                case "duration" -> "how long you have had these symptoms";
                case "severity" -> "severity (MILD, MODERATE, SEVERE, or CRITICAL)";
                case "age" -> "your age";
                case "redFlagChecklist" -> "your answers to the emergency warning-sign checklist";
                default -> field;
            });
        }
        return labels;
    }
}
