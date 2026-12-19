package com.medibridge.assistant;

import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.assistant.agent.AssistantRoutingDecision;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Deterministic, explainable routing.
 *
 * <p>Safety screening always runs first and locally. Optional specialist agents are selected only
 * when the message and available structured context indicate that capability. No agent is selected
 * as a placeholder; the persisted selected-agent list is the list that executes.</p>
 */
@Component
public class AssistantRoutingPolicy {

    private static final Set<String> SYMPTOM_TERMS = Set.of(
            "symptom", "pain", "ache", "fever", "cough", "headache", "migraine", "nausea",
            "vomit", "rash", "dizzy", "fatigue", "bleed", "breath", "swelling", "chest",
            "stomach", "sore", "diarrhea", "constipation", "palpitation", "numb", "weak",
            "seizure", "anxiety", "tired", "throat", "infection", "injury", "burn", "cramp"
    );

    private static final Set<String> EDUCATION_TERMS = Set.of(
            "what is", "what are", "explain", "understand", "how can i", "how do i", "prevent",
            "prevention", "healthy", "health", "diet", "nutrition", "exercise",
            "lifestyle", "vaccine", "medication", "medicine", "side effect", "sleep", "stress",
            "hydrate", "hygiene", "blood pressure", "cholesterol", "diabetes", "asthma",
            "flu", "cold", "covid", "allergy", "vitamin"
    );

    private static final Set<String> REPORT_TERMS = Set.of(
            "report", "lab", "labs", "laboratory", "pdf", "upload", "uploaded", "result", "results",
            "blood test", "cbc", "hemoglobin", "glucose", "hba1c", "a1c", "cholesterol", "lipid",
            "thyroid", "tsh", "creatinine", "urinalysis", "biomarker", "metric", "findings", "scan", "imaging"
    );

    private static final Set<String> EXPLANATION_TERMS = Set.of(
            "why", "reason", "reasoning", "how did you", "evidence", "uncertain", "uncertainty",
            "limitations", "confidence", "how sure", "what does this mean", "understand", "break down"
    );

    private final AssistantFeatureGate featureGate;

    public AssistantRoutingPolicy(AssistantFeatureGate featureGate) {
        this.featureGate = featureGate;
    }

    public AssistantRoutingDecision decide(
            String userMessage,
            AssistantDtos.SymptomContext symptomContext,
            boolean emergencyTriggered
    ) {
        LinkedHashSet<AssistantAgentType> selected = new LinkedHashSet<>();
        List<String> reasons = new ArrayList<>();
        String normalized = normalize(userMessage);

        selected.add(AssistantAgentType.SAFETY);
        reasons.add("Deterministic local emergency screening always runs before optional AI capabilities.");

        if (emergencyTriggered) {
            reasons.add("Emergency warning signs were detected; optional AI agents were not selected because safety escalation takes precedence.");
            return new AssistantRoutingDecision(
                    featureGate.routingPolicyVersion(),
                    List.copyOf(selected),
                    List.copyOf(reasons),
                    true
            );
        }

        boolean symptomIntent = looksLikeSymptomRequest(userMessage, symptomContext);
        boolean educationIntent = looksLikeHealthEducation(normalized);
        boolean reportIntent = looksLikeReportRequest(normalized, userMessage);
        boolean explanationIntent = looksLikeExplanationRequest(normalized);

        if (symptomIntent) {
            if (featureGate.isAgentEnabled(AssistantAgentType.SYMPTOM_ANALYSIS)) {
                selected.add(AssistantAgentType.SYMPTOM_ANALYSIS);
                reasons.add("Symptoms or structured symptom context were detected and the symptom-analysis capability is enabled.");
            } else {
                reasons.add("A symptom request was detected, but the symptom-analysis capability is disabled in this deployment.");
            }
        }

        if (reportIntent) {
            if (featureGate.isAgentEnabled(AssistantAgentType.REPORT_ANALYSIS)) {
                selected.add(AssistantAgentType.REPORT_ANALYSIS);
                reasons.add("A report/lab-result request was detected and report analysis is enabled (grounded to patient-owned extracted report data only).");
            } else {
                reasons.add("A report/lab-result request was detected, but report analysis is disabled in this deployment.");
            }
        }

        // Trusted source retrieval is useful for symptom, report, or general health-education questions.
        if (symptomIntent || reportIntent || educationIntent) {
            if (featureGate.isAgentEnabled(AssistantAgentType.KNOWLEDGE_RETRIEVAL)) {
                selected.add(AssistantAgentType.KNOWLEDGE_RETRIEVAL);
                reasons.add("Trusted medical knowledge sources may be relevant; knowledge retrieval is enabled (traceable named sources only).");
            } else if (featureGate.isEnabled()) {
                // only note when it's a relevant intent but disabled; keep message calm/non-noisy
                reasons.add("Knowledge retrieval was not selected because it is disabled in this deployment.");
            }
        }

        // Explainability runs when explicitly requested or when report analysis is selected.
        // Placed before general guidance so it is not dropped by maxAgentsPerRun budgeting.
        if ((explanationIntent || reportIntent) && featureGate.isAgentEnabled(AssistantAgentType.EXPLAINABILITY)) {
            selected.add(AssistantAgentType.EXPLAINABILITY);
            reasons.add("Explainability is selected to provide evidence, reasoning summary, uncertainty, and limitations for this response.");
        }

        // General guidance is for general health questions when not asking for report-grounded analysis.
        if (educationIntent && !reportIntent) {
            if (featureGate.isAgentEnabled(AssistantAgentType.GENERAL_GUIDANCE)) {
                selected.add(AssistantAgentType.GENERAL_GUIDANCE);
                reasons.add("A non-symptom health education request was detected and the general-guidance capability is enabled.");
            } else {
                reasons.add("A health education request was detected, but the general-guidance capability is disabled in this deployment.");
            }
        }

        // Keep selection order stable and bounded.
        List<AssistantAgentType> ordered = new ArrayList<>(selected);
        int maxAgents = Math.max(1, featureGate.maxAgentsPerRun());
        if (ordered.size() > maxAgents) {
            // Always keep SAFETY first; trim from the end.
            List<AssistantAgentType> limited = new ArrayList<>(ordered.subList(0, maxAgents));
            reasons.add("The run was limited to the configured maximum of " + maxAgents + " agents.");
            ordered = limited;
        }

        if (ordered.size() == 1) {
            reasons.add("The message did not match an enabled specialist capability, so only local safety screening was selected.");
        }

        return new AssistantRoutingDecision(
                featureGate.routingPolicyVersion(),
                List.copyOf(ordered),
                List.copyOf(reasons),
                true
        );
    }

    private boolean looksLikeSymptomRequest(String message, AssistantDtos.SymptomContext context) {
        if (context != null) {
            if (hasText(context.primarySymptoms()) || hasText(context.duration())
                    || hasText(context.severity()) || context.age() != null
                    || context.redFlagChecklist() != null) {
                return true;
            }
        }
        String lower = message == null ? "" : message.toLowerCase(Locale.ROOT);
        for (String term : SYMPTOM_TERMS) {
            if (containsToken(lower, term)) {
                return true;
            }
        }
        return false;
    }

    private boolean looksLikeHealthEducation(String normalized) {
        for (String term : EDUCATION_TERMS) {
            if (containsToken(normalized, term)) {
                return true;
            }
        }
        return false;
    }

    private boolean looksLikeReportRequest(String normalized, String original) {
        for (String term : REPORT_TERMS) {
            if (containsToken(normalized, term)) {
                return true;
            }
        }
        // explicit report UUID reference counts as report intent when the user mentions report
        if (original != null
                && original.matches("(?s).*\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\b.*")
                && normalized.contains("report")) {
            return true;
        }
        return false;
    }

    private boolean looksLikeExplanationRequest(String normalized) {
        // avoid matching "explain" as general education only when used alone; explanation agent is additive/safe.
        for (String term : EXPLANATION_TERMS) {
            if (containsToken(normalized, term)) {
                return true;
            }
        }
        return false;
    }

    private static boolean containsToken(String normalized, String term) {
        if (normalized == null || normalized.isBlank() || term == null || term.isBlank()) {
            return false;
        }
        if (term.contains(" ")) {
            return normalized.contains(term);
        }
        return normalized.matches("(?s).*\\b" + java.util.regex.Pattern.quote(term) + "\\b.*");
    }

    private static String normalize(String value) {
        if (value == null) {
            return "";
        }
        return value.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
