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
            "symptom", "symptoms", "pain", "ache", "aches", "fever", "feverish", "cough", "coughing",
            "headache", "headaches", "migraine", "migraines", "nausea", "nauseous", "vomit", "vomiting",
            "rash", "dizzy", "dizziness", "lightheaded", "fatigue", "fatigued", "exhausted", "weakness",
            "bleed", "bleeding", "breath", "shortness of breath", "swelling", "swollen", "chest",
            "stomach", "abdominal", "sore", "sore throat", "diarrhea", "constipation", "palpitation",
            "palpitations", "numb", "numbness", "tingling", "weak", "seizure", "anxiety", "tired",
            "tiredness", "throat", "infection", "injury", "burn", "cramp", "cramps", "chills",
            "body ache", "back pain", "joint pain", "itching", "itchy", "insomnia", "drowsy", "wheeze",
            "congestion", "runny nose", "sneezing", "faint", "fainting"
    );

    private static final Set<String> EDUCATION_TERMS = Set.of(
            "what is", "what are", "what causes", "causes of", "common causes", "symptoms of",
            "explain", "understand", "tell me about", "information about", "info about",
            "how can i", "how do i", "how to prevent", "how to manage", "how to reduce",
            "how to lower", "how to improve", "prevent", "prevention", "self-care", "self care",
            "healthy", "health", "diet", "nutrition", "exercise", "lifestyle", "vaccine",
            "medication", "medications", "medicine", "side effect", "sleep", "stress",
            "hydrate", "hygiene", "blood pressure", "hypertension", "cholesterol", "diabetes",
            "blood sugar", "asthma", "flu", "cold", "covid", "allergy", "vitamin", "anemia",
            "risk factor", "risk factors", "treatment", "management", "why do", "why does",
            "why is", "why are"
    );

    private static final Set<String> PERSONAL_SYMPTOM_MARKERS = Set.of(
            "i have", "i've", "i am", "i'm", "experiencing", "suffering", "feeling", "feel",
            "my ", "getting", "hurts", "hurting", "since yesterday", "since last", "since morning",
            "for days", "for weeks", "for hours", "for a few days", "started", "worsening", "getting worse"
    );

    private static final Set<String> REPORT_TERMS = Set.of(
            "report", "reports", "lab", "labs", "laboratory", "pdf", "upload", "uploaded", "result", "results",
            "blood test", "blood report", "cbc", "complete blood count", "hemoglobin", "hgb", "hb",
            "wbc", "white blood cell", "white blood cells", "rbc", "red blood cell", "red blood cells",
            "platelet", "platelets", "hematocrit", "hct", "mcv", "mch", "mchc", "rdw",
            "neutrophil", "neutrophils", "lymphocyte", "lymphocytes", "monocyte", "eosinophil", "basophil",
            "glucose", "fasting glucose", "hba1c", "a1c", "cholesterol", "lipid", "ldl", "hdl",
            "triglyceride", "triglycerides", "thyroid", "tsh", "t3", "t4", "creatinine", "bun", "egfr",
            "alt", "ast", "bilirubin", "uric acid", "ferritin", "iron", "vitamin d", "b12",
            "urinalysis", "biomarker", "metric", "metrics", "findings", "scan", "imaging",
            "abnormal", "out of range", "reference range", "lab value", "blood value"
    );

    private static final Set<String> GREETING_EXACT = Set.of(
            "hi", "hello", "hey", "hii", "hiii", "yo", "good morning", "good afternoon",
            "good evening", "good night", "how are you", "how are you doing", "thanks",
            "thank you", "thank you so much", "thanks a lot", "bye", "goodbye", "see you",
            "help", "who are you", "what can you do", "what can you help with", "ok", "okay", "got it"
    );

    private static final Set<String> REPORT_FOLLOW_UP_MARKERS = Set.of(
            "value", "values", "level", "levels", "range", "normal", "high", "low", "abnormal",
            "uploaded", "file", "pdf", "document", "attachment", "attached", "summarize", "summary",
            "mean", "means", "meaning", "explain that", "explain this", "what about"
    );

    private static final Set<String> SYMPTOM_FOLLOW_UP_MARKERS = Set.of(
            "since", "yesterday", "morning", "night", "today", "days", "hours", "weeks",
            "mild", "moderate", "severe", "worse", "worsening", "better", "improving",
            "still", "also", "started", "it hurts", "it is", "it's", "they are",
            "should i see a doctor", "what should i do", "what else", "could it be",
            "next step", "next steps", "self-care", "self care", "remedy", "remedies"
    );

    private static final Set<String> EXPLANATION_TERMS = Set.of(
            "why", "reason", "reasoning", "how did you", "evidence", "uncertain", "uncertainty",
            "limitations", "confidence", "how sure", "what does this mean", "understand", "break down"
    );

    private static final Set<String> FOLLOW_UP_TERMS = Set.of(
            "tell me more", "more about", "what about", "can you explain", "explain that",
            "explain this", "simplify", "simpler", "in simple", "meaning of", "what does",
            "how does", "how is", "is it safe", "should i", "can i", "do i need",
            "what next", "next steps"
    );

    /**
     * Scoped conversation context supplied by the orchestrator for follow-up routing.
     * Contains only metadata from the authenticated patient's active conversation.
     */
    public record ConversationContext(
            String attachedReportId,
            List<String> conversationReportIds,
            List<String> lastSelectedAgents,
            List<String> recentUserMessages
    ) {
        public static ConversationContext empty() {
            return new ConversationContext(null, List.of(), List.of(), List.of());
        }

        public boolean hasConversationReports() {
            return (attachedReportId != null && !attachedReportId.isBlank())
                    || (conversationReportIds != null && !conversationReportIds.isEmpty());
        }

        public boolean lastTurnUsedSymptomAgent() {
            return lastSelectedAgents != null && lastSelectedAgents.contains(AssistantAgentType.SYMPTOM_ANALYSIS.name());
        }

        public boolean lastTurnUsedReportAgent() {
            return lastSelectedAgents != null && lastSelectedAgents.contains(AssistantAgentType.REPORT_ANALYSIS.name());
        }
    }

    private final AssistantFeatureGate featureGate;

    public AssistantRoutingPolicy(AssistantFeatureGate featureGate) {
        this.featureGate = featureGate;
    }

    public AssistantRoutingDecision decide(
            String userMessage,
            AssistantDtos.SymptomContext symptomContext,
            boolean emergencyTriggered
    ) {
        return decide(userMessage, symptomContext, emergencyTriggered, ConversationContext.empty());
    }

    public AssistantRoutingDecision decide(
            String userMessage,
            AssistantDtos.SymptomContext symptomContext,
            boolean emergencyTriggered,
            ConversationContext conversationContext
    ) {
        ConversationContext ctx = conversationContext == null ? ConversationContext.empty() : conversationContext;
        LinkedHashSet<AssistantAgentType> selected = new LinkedHashSet<>();
        List<String> reasons = new ArrayList<>();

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

        IntentSignals intents = detectIntents(userMessage, symptomContext, ctx);
        boolean greetingIntent = intents.greetingIntent();
        boolean symptomIntent = intents.symptomIntent();
        boolean educationIntent = intents.educationIntent();
        boolean reportIntent = intents.reportIntent();
        boolean explanationIntent = intents.explanationIntent();

        if (greetingIntent && !symptomIntent && !reportIntent && !educationIntent) {
            reasons.add("Greeting or conversational message detected; responding directly through the Health Assistant without activating specialist agents.");
            return new AssistantRoutingDecision(
                    featureGate.routingPolicyVersion(),
                    List.copyOf(selected),
                    List.copyOf(reasons),
                    true
            );
        }

        if (symptomIntent) {
            if (featureGate.isAgentEnabled(AssistantAgentType.SYMPTOM_ANALYSIS)) {
                selected.add(AssistantAgentType.SYMPTOM_ANALYSIS);
                reasons.add(ctx.lastTurnUsedSymptomAgent() && !hasAnyTerm(normalize(userMessage), SYMPTOM_TERMS)
                        ? "Follow-up matched prior symptom discussion in this conversation; symptom analysis was selected."
                        : "Symptoms or structured symptom context were detected and the symptom-analysis capability is enabled.");
            } else {
                reasons.add("A symptom request was detected, but the symptom-analysis capability is disabled in this deployment.");
            }
        }

        if (reportIntent) {
            if (featureGate.isAgentEnabled(AssistantAgentType.REPORT_ANALYSIS)) {
                selected.add(AssistantAgentType.REPORT_ANALYSIS);
                reasons.add(ctx.attachedReportId() != null && !ctx.attachedReportId().isBlank()
                        ? "A medical report is attached or referenced in this conversation; report analysis was selected."
                        : "A report/lab-result request was detected and report analysis is enabled (grounded to patient-owned extracted report data only).");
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

        // General guidance is for general health questions when not routing to symptom or report-grounded analysis.
        if (educationIntent && !reportIntent && !symptomIntent) {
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

    public IntentSignals detectIntents(String userMessage, AssistantDtos.SymptomContext symptomContext) {
        return detectIntents(userMessage, symptomContext, ConversationContext.empty());
    }

    public IntentSignals detectIntents(
            String userMessage,
            AssistantDtos.SymptomContext symptomContext,
            ConversationContext conversationContext
    ) {
        ConversationContext ctx = conversationContext == null ? ConversationContext.empty() : conversationContext;
        String normalized = normalize(userMessage);
        boolean structuredSymptom = hasStructuredSymptomContext(symptomContext);
        boolean rawSymptom = structuredSymptom || hasAnyTerm(normalized, SYMPTOM_TERMS);
        boolean educationIntent = looksLikeHealthEducation(normalized);
        boolean explicitReport = looksLikeReportRequest(normalized, userMessage);
        boolean attachedReport = ctx.attachedReportId() != null && !ctx.attachedReportId().isBlank();
        boolean contextualReportFollowUp = ctx.hasConversationReports()
                && hasAnyTerm(normalized, REPORT_FOLLOW_UP_MARKERS)
                && !looksLikeGreeting(normalized);
        boolean reportIntent = explicitReport || attachedReport || contextualReportFollowUp;
        boolean explanationIntent = looksLikeExplanationRequest(normalized);

        // Pure general health-education questions that mention a symptom term (e.g., "What is migraine? Explain...")
        // should route to GENERAL_GUIDANCE unless structured symptom context or personal symptom phrasing is present.
        boolean symptomIntent = structuredSymptom
                || (rawSymptom && (!educationIntent || hasAnyTerm(normalized, PERSONAL_SYMPTOM_MARKERS)));

        // Follow-up about previously discussed symptoms (e.g., "It started yesterday and feels moderate",
        // "Should I see a doctor?", "What else could cause it?").
        if (!symptomIntent && !reportIntent && ctx.lastTurnUsedSymptomAgent() && !looksLikeGreeting(normalized)) {
            boolean isShortFollowUp = normalized.length() <= 160 && hasAnyTerm(normalized, SYMPTOM_FOLLOW_UP_MARKERS);
            boolean isPureNewEducation = normalized.startsWith("what is ") || normalized.startsWith("what are ")
                    || normalized.startsWith("tell me about ") || normalized.startsWith("how to prevent ");
            if (isShortFollowUp && !isPureNewEducation) {
                symptomIntent = true;
            }
        }

        // Pure conversational greetings without medical intent.
        boolean greetingIntent = looksLikeGreeting(normalized) && !symptomIntent && !reportIntent;
        if (greetingIntent) {
            educationIntent = false;
        }

        return new IntentSignals(symptomIntent, educationIntent, reportIntent, explanationIntent, greetingIntent);
    }

    public boolean looksLikeGreeting(String normalized) {
        if (normalized == null || normalized.isBlank()) {
            return false;
        }
        String stripped = normalized.replaceAll("[!.,?]+$", "").trim();
        if (GREETING_EXACT.contains(stripped)) {
            return true;
        }
        return stripped.matches("^(hi|hello|hey|good morning|good afternoon|good evening)[\\s,]+(there|medibridge|assistant|health assistant|bot|doc|team)?$");
    }

    private boolean hasStructuredSymptomContext(AssistantDtos.SymptomContext context) {
        if (context == null) {
            return false;
        }
        return hasText(context.primarySymptoms())
                || hasText(context.duration())
                || hasText(context.severity())
                || context.age() != null
                || context.redFlagChecklist() != null;
    }

    private boolean hasAnyTerm(String normalized, Set<String> terms) {
        for (String term : terms) {
            if (containsToken(normalized, term)) {
                return true;
            }
        }
        return false;
    }

    private boolean looksLikeHealthEducation(String normalized) {
        return hasAnyTerm(normalized, EDUCATION_TERMS) || hasAnyTerm(normalized, FOLLOW_UP_TERMS);
    }

    private boolean looksLikeReportRequest(String normalized, String original) {
        if (hasAnyTerm(normalized, REPORT_TERMS)) {
            return true;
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
        return hasAnyTerm(normalized, EXPLANATION_TERMS);
    }

    public record IntentSignals(
            boolean symptomIntent,
            boolean educationIntent,
            boolean reportIntent,
            boolean explanationIntent,
            boolean greetingIntent
    ) {
        public IntentSignals(
                boolean symptomIntent,
                boolean educationIntent,
                boolean reportIntent,
                boolean explanationIntent
        ) {
            this(symptomIntent, educationIntent, reportIntent, explanationIntent, false);
        }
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
