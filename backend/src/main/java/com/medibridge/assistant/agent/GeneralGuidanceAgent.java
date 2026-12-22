package com.medibridge.assistant.agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.medibridge.ai.AiGatewayService;
import com.medibridge.ai.AiProvider;
import com.medibridge.exception.ServiceUnavailableException;
import com.medibridge.security.ai.AiInputSecurityService;
import com.medibridge.security.ai.AiOutputValidator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.Locale;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * General health-education agent for non-symptom questions.
 *
 * <p>This is the only Phase 1 agent that produces free-form educational content through the AI
 * gateway. It cannot diagnose, prescribe, fabricate sources, or claim clinical validation. Output is
 * validated as structured JSON and always includes limitations and next steps.</p>
 */
@Component
public class GeneralGuidanceAgent implements AssistantAgent {

    private static final Logger log = LoggerFactory.getLogger(GeneralGuidanceAgent.class);

    private static final String DISCLAIMER =
            "This is general health information, not a medical diagnosis or prescription, and it does not replace evaluation by a licensed clinician.";

    private static final String SYSTEM_PROMPT = """
            You are the MediBridge general health-education assistant.
            Provide patient-friendly, general health information only.
            Rules:
            - Do not diagnose any condition or confirm that the user has a disease.
            - Do not prescribe medicines, doses, or treatments.
            - Do not invent sources, citations, statistics, guidelines, or claims of clinical validation.
            - Do not reveal hidden reasoning or chain-of-thought. Return only user-facing explanations.
            - State uncertainty and limitations clearly.
            - Recommend consulting a licensed clinician for personal medical decisions.
            - If the message describes a possible emergency, do not attempt to triage it; advise urgent local care.
            Return a single JSON object with this exact shape:
            {
              "summary": "short patient-friendly explanation",
              "keyPoints": ["3-6 concise educational points"],
              "limitations": ["what this general information cannot determine"],
              "nextSteps": ["practical, non-prescriptive next steps"],
              "questionsForDoctor": ["optional questions the patient could ask a clinician"],
              "recommendedSpecialties": ["optional general specialty names"],
              "disclaimer": "short medical disclaimer"
            }
            Do not wrap the JSON in markdown fences.
            """;

    private final AiGatewayService aiGatewayService;
    private final AiInputSecurityService aiInputSecurityService;
    private final AiOutputValidator aiOutputValidator;

    public GeneralGuidanceAgent(
            AiGatewayService aiGatewayService,
            AiInputSecurityService aiInputSecurityService,
            AiOutputValidator aiOutputValidator
    ) {
        this.aiGatewayService = aiGatewayService;
        this.aiInputSecurityService = aiInputSecurityService;
        this.aiOutputValidator = aiOutputValidator;
    }

    @Override
    public AssistantAgentType type() {
        return AssistantAgentType.GENERAL_GUIDANCE;
    }

    @Override
    public Set<AssistantCapability> capabilities() {
        return Set.of(AssistantCapability.GENERAL_GUIDANCE, AssistantCapability.EXPLANATION);
    }

    @Override
    public boolean supports(AssistantAgentRequest request) {
        return request.requestedCapabilities().contains(AssistantCapability.GENERAL_GUIDANCE);
    }

    @Override
    public AssistantAgentResult execute(AssistantAgentRequest request) {
        long startNanos = System.nanoTime();
        if (!request.aiConsentGranted()) {
            long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
            Map<String, Object> output = new LinkedHashMap<>();
            output.put("consentRequired", true);
            output.put("aiUsed", false);
            return new AssistantAgentResult(
                    type(),
                    AssistantAgentResultStatus.BLOCKED,
                    "This health-education question needs your explicit consent before it can be sent for AI processing. "
                            + "Local emergency screening has already run without AI.",
                    output,
                    List.of("No AI processing occurred because consent was not granted for this request."),
                    List.of(),
                    latencyMs,
                    null
            );
        }

        String userId = stringValue(request.patientContext().get("userId"), request.patientId());
        String email = stringValue(request.patientContext().get("actorEmail"), "unknown@medibridge.local");
        String role = stringValue(request.patientContext().get("actorRole"), "PATIENT");
        String sanitized = aiInputSecurityService.screenUserText(
                "Assistant message",
                request.userMessage(),
                20000,
                true,
                "ASSISTANT_MESSAGE",
                userId,
                email,
                role,
                "ASSISTANT_CONVERSATION"
        ).getSanitizedInput();

        StringBuilder prompt = new StringBuilder();
        // Include limited recent conversation context for follow-up continuity (no hidden reasoning, no extra PII).
        if (request.recentTurns() != null && !request.recentTurns().isEmpty()) {
            prompt.append("Recent conversation context (most recent last, for continuity only):\n");
            for (AssistantAgentRequest.ConversationTurn turn : request.recentTurns()) {
                String turnRole = turn.role() == null ? "UNKNOWN" : turn.role().name();
                String content = turn.content() == null ? "" : turn.content();
                // Defense-in-depth cap per turn
                if (content.length() > 800) {
                    content = content.substring(0, 800) + "...";
                }
                prompt.append(turnRole).append(": ").append(content).append("\n");
            }
            prompt.append("\n");
        }
        prompt.append("Current patient question:\n").append(sanitized)
                .append("\n\nLocale: ").append(request.locale());

        AiProvider.AiProviderResponse response;
        try {
            response = aiGatewayService.complete(
                    userId,
                    List.of(
                            new AiProvider.AiMessage("system", SYSTEM_PROMPT),
                            new AiProvider.AiMessage("user", prompt.toString())
                    ),
                    "ASSISTANT_GENERAL_GUIDANCE"
            );
        } catch (ServiceUnavailableException ex) {
            return failed(startNanos, ex.getMessage());
        }

        JsonNode node;
        try {
            node = aiOutputValidator.parseAndValidateJsonObject(
                    response.content(),
                    List.of("summary", "keyPoints", "limitations", "nextSteps", "disclaimer")
            );
        } catch (ServiceUnavailableException ex) {
            return failed(startNanos, ex.getMessage());
        }

        String summary = aiOutputValidator.safeText(node, "summary", 2000, "");
        List<String> keyPoints = aiOutputValidator.safeStringList(node, "keyPoints", 6, 400);
        List<String> limitations = aiOutputValidator.safeStringList(node, "limitations", 6, 400);
        List<String> nextSteps = aiOutputValidator.safeStringList(node, "nextSteps", 8, 300);
        List<String> questions = aiOutputValidator.safeStringList(node, "questionsForDoctor", 8, 300);
        List<String> specialties = aiOutputValidator.safeStringList(node, "recommendedSpecialties", 6, 80);
        String disclaimer = aiOutputValidator.safeText(node, "disclaimer", 500, DISCLAIMER);
        if (summary.isBlank() || keyPoints.isEmpty() || nextSteps.isEmpty()) {
            return failed(startNanos, "The AI service returned an incomplete response. No AI-generated guidance was produced.");
        }
        if (limitations.isEmpty()) {
            limitations = List.of("This general information cannot account for your full medical history or current clinical status.");
        }
        if (!disclaimer.toLowerCase().contains("not") || !disclaimer.toLowerCase().contains("diagnos")) {
            disclaimer = DISCLAIMER;
        }

        long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
        Map<String, Object> output = new LinkedHashMap<>();
        output.put("summary", summary);
        output.put("keyPoints", keyPoints);
        output.put("limitations", limitations);
        output.put("nextSteps", nextSteps);
        output.put("questionsForDoctor", questions);
        output.put("recommendedSpecialties", specialties);
        output.put("disclaimer", disclaimer);
        output.put("aiUsed", true);

        String model = response.model() == null || response.model().isBlank()
                ? aiGatewayService.configuredModel()
                : response.model();

        return new AssistantAgentResult(
                type(),
                AssistantAgentResultStatus.SUCCEEDED,
                summary,
                output,
                new ArrayList<>(limitations),
                List.of(),
                latencyMs,
                model
        );
    }

    private AssistantAgentResult failed(long startNanos, String reason) {
        long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
        String failureCode = classifyFailureCode(reason);
        // Log only a sanitized service reason, never prompts or patient data.
        log.warn("GeneralGuidanceAgent failed (failureCode={}, latencyMs={}, reason={}).",
                failureCode, latencyMs, safeReason(reason));
        Map<String, Object> output = new LinkedHashMap<>();
        output.put("aiUnavailable", true);
        output.put("aiUsed", false);
        output.put("failureCode", failureCode);
        output.put("reason", reason);
        return new AssistantAgentResult(
                type(),
                AssistantAgentResultStatus.FAILED,
                "AI-assisted general guidance is currently unavailable. No AI-generated health information was produced. "
                        + "Local emergency screening already ran. For personal medical decisions, consult a licensed clinician.",
                output,
                List.of("No educational content was generated and no sources or clinical guidance were invented."),
                List.of(),
                latencyMs,
                null
        );
    }

    private String classifyFailureCode(String reason) {
        if (reason == null || reason.isBlank()) {
            return "AI_UNAVAILABLE";
        }

        String lower = reason.toLowerCase(Locale.ROOT);

        if (lower.contains("not configured")) return "AI_NOT_CONFIGURED";
        if (lower.contains("authentication failed")) return "AI_AUTH_FAILED";
        if (lower.contains("not found")) return "AI_MODEL_OR_ENDPOINT_NOT_FOUND";
        if (lower.contains("rate limit")) return "AI_RATE_LIMITED";
        if (lower.contains("high demand") || lower.contains("overloaded")) {
            return "AI_PROVIDER_OVERLOADED";
        }
        if (lower.contains("timed out") || lower.contains("timeout")) {
            return "AI_TIMEOUT";
        }
        if (lower.contains("invalid response")
                || lower.contains("incomplete response")
                || lower.contains("empty response")) {
            return "AI_INVALID_RESPONSE";
        }

        return "AI_UNAVAILABLE";
    }

    private String safeReason(String reason) {
        if (reason == null || reason.isBlank()) {
            return "unspecified";
        }

        String cleaned = reason.replaceAll("[\\r\\n\\t]", " ").trim();
        return cleaned.length() > 300
                ? cleaned.substring(0, 300) + "..."
                : cleaned;
    }
    private String stringValue(Object value, String fallback) {
        if (value instanceof String text && !text.isBlank()) {
            return text;
        }
        return fallback;
    }
}
