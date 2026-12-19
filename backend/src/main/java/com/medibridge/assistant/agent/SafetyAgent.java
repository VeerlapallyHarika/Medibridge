package com.medibridge.assistant.agent;

import com.medibridge.assessment.EmergencyScreeningRules;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Deterministic emergency warning-sign screening.
 *
 * <p>This agent never calls an AI model and never requires AI consent. Its result is authoritative
 * for escalation: optional AI agents are not allowed to downgrade an emergency detected here. It is
 * a safety escalation aid, not a diagnosis, and cannot rule out an emergency.</p>
 */
@Component
public class SafetyAgent implements AssistantAgent {

    @Override
    public AssistantAgentType type() {
        return AssistantAgentType.SAFETY;
    }

    @Override
    public Set<AssistantCapability> capabilities() {
        return Set.of(AssistantCapability.EMERGENCY_SCREENING);
    }

    @Override
    public boolean supports(AssistantAgentRequest request) {
        return true;
    }

    @Override
    public AssistantAgentResult execute(AssistantAgentRequest request) {
        long startNanos = System.nanoTime();
        Map<String, Object> context = request.patientContext();
        Object rawContext = context.get("symptomContext");
        StringBuilder symptoms = new StringBuilder();
        appendSymptomText(symptoms, request.userMessage());
        String severity = null;
        boolean chestPain = false;
        boolean breathing = false;
        boolean weakness = false;
        boolean bleeding = false;
        boolean consciousness = false;
        boolean selfHarm = false;

        if (rawContext instanceof com.medibridge.assistant.AssistantDtos.SymptomContext symptomContext) {
            appendSymptomText(symptoms, symptomContext.primarySymptoms());
            severity = symptomContext.severity();
            if (symptomContext.redFlagChecklist() != null) {
                chestPain = symptomContext.redFlagChecklist().chestPainOrPressure();
                breathing = symptomContext.redFlagChecklist().difficultyBreathing();
                weakness = symptomContext.redFlagChecklist().suddenWeaknessOrNumbness();
                bleeding = symptomContext.redFlagChecklist().severeBleeding();
                consciousness = symptomContext.redFlagChecklist().lossOfConsciousness();
                selfHarm = symptomContext.redFlagChecklist().suicidalOrSelfHarmThoughts();
            }
        }

        EmergencyScreeningRules.ScreeningResult screening = EmergencyScreeningRules.screen(
                symptoms.toString(), severity, chestPain, breathing, weakness, bleeding, consciousness, selfHarm);

        long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
        Map<String, Object> output = new LinkedHashMap<>();
        output.put("screeningType", "DETERMINISTIC_LOCAL_RULES");
        output.put("aiUsed", false);
        output.put("emergencyTriggered", screening.emergencyTriggered());
        output.put("triggers", screening.triggers());

        String summary = screening.emergencyTriggered()
                ? "Emergency warning signs were identified by local safety rules. Immediate emergency evaluation is advised."
                : "No emergency warning signs were identified by local deterministic screening. This screening cannot rule out an emergency.";

        return new AssistantAgentResult(
                type(),
                AssistantAgentResultStatus.SUCCEEDED,
                summary,
                output,
                List.of("Emergency screening is based only on the information you reported and cannot rule out an emergency."),
                screening.triggers(),
                latencyMs,
                null
        );
    }

    private static void appendSymptomText(StringBuilder builder, String value) {
        if (value == null) {
            return;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return;
        }
        String existing = builder.toString();
        if (existing.equals(trimmed) || existing.contains(trimmed)) {
            return;
        }
        if (builder.length() > 0) {
            builder.append('\n');
        }
        builder.append(trimmed);
    }
}
