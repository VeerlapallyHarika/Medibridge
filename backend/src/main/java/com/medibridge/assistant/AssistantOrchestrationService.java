package com.medibridge.assistant;

import com.medibridge.assistant.agent.AssistantAgent;
import com.medibridge.assistant.agent.AssistantAgentRegistry;
import com.medibridge.assistant.agent.AssistantAgentRequest;
import com.medibridge.assistant.agent.AssistantAgentResult;
import com.medibridge.assistant.agent.AssistantAgentResultStatus;
import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.assistant.agent.AssistantCapability;
import com.medibridge.assistant.agent.AssistantRoutingDecision;
import com.medibridge.assistant.conversation.AssistantConversation;
import com.medibridge.assistant.conversation.AssistantMessage;
import com.medibridge.assistant.conversation.AssistantMessageRole;
import com.medibridge.assistant.run.AssistantRun;
import com.medibridge.assistant.run.AssistantRunStatus;
import com.medibridge.audit.AuditService;
import com.medibridge.assessment.EmergencyScreeningRules;
import com.medibridge.config.JsonHelper;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ServiceUnavailableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Phase 1 orchestration for the multi-agent assistant.
 *
 * <p>Deterministic emergency screening always runs first. Optional agents are selected
 * conditionally, execute at most once, and are recorded only if they actually ran. The orchestrator
 * never writes hidden reasoning; persisted structured output is patient-facing evidence,
 * limitations, and next steps.</p>
 */
@Service
public class AssistantOrchestrationService {

    private static final Logger log = LoggerFactory.getLogger(AssistantOrchestrationService.class);

    private static final String CLINICAL_DISCLAIMER =
            "MediBridge provides informational healthcare navigation and general health education only. "
                    + "This output is not a medical diagnosis, prescription, or substitute for evaluation by a licensed clinician.";

    private static final String EMERGENCY_DISCLAIMER =
            "This is an emergency safety notice based on local deterministic rules, not a medical diagnosis. "
                    + "If you may be experiencing a medical emergency, contact local emergency services immediately.";

    private static final String NO_EMERGENCY_DISCLOSURE =
            "Local emergency screening runs before any AI processing and does not require AI consent. "
                    + "It cannot rule out an emergency.";

    private final AssistantFeatureGate featureGate;
    private final AssistantRoutingPolicy routingPolicy;
    private final AssistantAgentRegistry agentRegistry;
    private final AssistantPersistenceService persistenceService;
    private final AuditService auditService;
    private final JsonHelper jsonHelper;

    public AssistantOrchestrationService(
            AssistantFeatureGate featureGate,
            AssistantRoutingPolicy routingPolicy,
            AssistantAgentRegistry agentRegistry,
            AssistantPersistenceService persistenceService,
            AuditService auditService,
            JsonHelper jsonHelper
    ) {
        this.featureGate = featureGate;
        this.routingPolicy = routingPolicy;
        this.agentRegistry = agentRegistry;
        this.persistenceService = persistenceService;
        this.auditService = auditService;
        this.jsonHelper = jsonHelper;
    }

    public AssistantDtos.AssistantStatus status() {
        int retentionDays = featureGate.retentionDays();
        boolean enabled = featureGate.isEnabled();
        String featureMessage = enabled
                ? "The multi-agent assistant is enabled."
                : "The multi-agent assistant is not enabled in this deployment.";
        String retentionPolicy = "Assistant conversations, messages, run records, and structured screening output are deleted after "
                + retentionDays + " days.";
        String emergencyDisclosure = "Emergency warning-sign screening is performed locally by deterministic rules before any AI processing, "
                + "does not require AI consent, and cannot be overridden or downgraded by an AI model. "
                + "Emergency screening results are stored with your patient profile for safety and audit purposes and are deleted according to the assistant retention policy. "
                + "Screening is not a diagnosis and cannot rule out an emergency.";
        String consentDisclosure = "Non-emergency AI processing requires your explicit consent for each request. "
                + "Without consent, no message is sent to an AI model, but local emergency screening still runs. "
                + "Your conversation messages, run records, and structured outputs are stored with your patient profile even when consent is declined, "
                + "and are deleted after " + retentionDays + " days.";
        return new AssistantDtos.AssistantStatus(
                enabled,
                featureMessage,
                retentionDays,
                retentionPolicy,
                emergencyDisclosure,
                consentDisclosure,
                featureGate.isAgentEnabled(AssistantAgentType.SYMPTOM_ANALYSIS),
                featureGate.isAgentEnabled(AssistantAgentType.GENERAL_GUIDANCE),
                featureGate.isAgentEnabled(AssistantAgentType.REPORT_ANALYSIS),
                featureGate.isAgentEnabled(AssistantAgentType.KNOWLEDGE_RETRIEVAL),
                featureGate.isAgentEnabled(AssistantAgentType.EXPLAINABILITY)
        );
    }

    public AssistantDtos.ConversationDto createConversation(String userId, AssistantDtos.CreateConversationRequest request) {
        featureGate.assertEnabled();
        AssistantConversation conversation = persistenceService.createConversation(
                userId, request == null ? null : request.title());
        return toConversationDto(conversation);
    }

    public List<AssistantDtos.ConversationDto> listConversations(String userId) {
        featureGate.assertEnabled();
        return persistenceService.listConversations(userId).stream()
                .map(this::toConversationDto)
                .toList();
    }

    public List<AssistantDtos.MessageDto> listMessages(String userId, String conversationId) {
        featureGate.assertEnabled();
        return persistenceService.listMessages(userId, conversationId).stream()
                .map(this::toMessageDto)
                .toList();
    }

    public AssistantDtos.AssistantResponse sendMessage(
            String userId,
            String actorEmail,
            String actorRole,
            String conversationId,
            AssistantDtos.SendMessageRequest request
    ) {
        featureGate.assertEnabled();
        if (request == null || request.message() == null || request.message().isBlank()) {
            throw new BadRequestException("A message is required.");
        }
        String rawMessage = request.message().trim();
        int maxChars = featureGate.maxMessageChars();
        if (rawMessage.length() > maxChars) {
            throw new BadRequestException("Message exceeds the configured assistant limit.");
        }

        AssistantConversation conversation = persistenceService.getConversation(userId, conversationId);
        boolean aiConsentGranted = Boolean.TRUE.equals(request.aiConsentGranted());
        EmergencyScreeningRules.ScreeningResult screening = screen(rawMessage, request.symptomContext());
        AssistantRoutingDecision decision = routingPolicy.decide(rawMessage, request.symptomContext(), screening.emergencyTriggered());

        AssistantMessage userMessage = persistenceService.appendMessage(
                userId, conversationId, AssistantMessageRole.USER, rawMessage, null);
        AssistantRun run = persistenceService.startRun(
                userId,
                conversationId,
                userMessage.getId(),
                decision,
                aiConsentGranted,
                featureGate.consentPolicyVersion()
        );

        long startNanos = System.nanoTime();
        List<AssistantAgentResult> results = new ArrayList<>();
        ResponsePlan plan;
        try {
            AssistantAgentRequest agentRequest = buildAgentRequest(
                    userId, actorEmail, actorRole, conversation, run, rawMessage, request, decision,
                    aiConsentGranted, screening.emergencyTriggered());

            for (AssistantAgentType type : decision.selectedAgents()) {
                AssistantAgent agent = agentRegistry.find(type).orElse(null);
                if (agent == null) {
                    continue;
                }
                // Provide prior results to explainability agent without changing the agent contract.
                AssistantAgentRequest requestForAgent = agentRequest;
                if (type == AssistantAgentType.EXPLAINABILITY) {
                    Map<String, Object> ctx = new LinkedHashMap<>(agentRequest.patientContext());
                    ctx.put("priorAgentResults", List.copyOf(results));
                    requestForAgent = new AssistantAgentRequest(
                            agentRequest.runId(),
                            agentRequest.conversationId(),
                            agentRequest.patientId(),
                            agentRequest.userMessage(),
                            agentRequest.locale(),
                            agentRequest.requestedCapabilities(),
                            agentRequest.aiConsentGranted(),
                            agentRequest.longTermMemoryAllowed(),
                            agentRequest.recentTurns(),
                            ctx,
                            agentRequest.requestedAt()
                    );
                }
                AssistantAgentResult result = agent.execute(requestForAgent);
                results.add(result);
                if (type == AssistantAgentType.SAFETY && screening.emergencyTriggered()) {
                    break;
                }
            }

            plan = planResponse(rawMessage, screening, decision, results, aiConsentGranted);
            if ("AI_UNAVAILABLE".equals(plan.responseType())) {
                log.warn("Assistant run ended without AI-generated output (runId={}, reason={}).",
                        run.getId(),
                        safeLogReason(stringValue(plan.structuredOutput().get("reason"), "unspecified")));
            }
            AssistantMessage assistantMessage = persistenceService.appendMessage(
                    userId,
                    conversationId,
                    AssistantMessageRole.ASSISTANT,
                    plan.content(),
                    run.getId(),
                    plan.structuredOutput()
            );
            persistenceService.attachResponseMessage(userId, run.getId(), assistantMessage.getId());
            persistenceService.recordAgentResults(userId, run.getId(), results);

            boolean llmUsed = results.stream().anyMatch(result -> result.model() != null);
            String model = results.stream()
                    .map(AssistantAgentResult::model)
                    .filter(value -> value != null && !value.isBlank())
                    .findFirst()
                    .orElse(null);
            AssistantRun completed = persistenceService.completeRun(
                    userId, run.getId(), plan.runStatus(), plan.errorCode(), llmUsed, model);

            long totalLatencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
            recordAudit(userId, actorEmail, actorRole, run.getId(), plan, results.size(), llmUsed, model, totalLatencyMs);

            return toResponse(
                    conversationId,
                    completed,
                    assistantMessage,
                    decision,
                    results,
                    plan,
                    aiConsentGranted,
                    llmUsed,
                    model
            );
        } catch (BadRequestException ex) {
            persistenceService.recordAgentResults(userId, run.getId(), results);
            persistenceService.completeRun(userId, run.getId(), AssistantRunStatus.BLOCKED, "INPUT_REJECTED");
            auditService.recordEvent(userId, actorEmail, actorRole,
                    "ASSISTANT_INPUT_REJECTED", "ASSISTANT_RUN", run.getId(),
                    "MEDIUM", "BLOCKED", "Assistant input was rejected by security validation; no AI output was produced.");
            throw ex;
        } catch (RuntimeException ex) {
            log.warn("Assistant run failed safely (runId={}, type={}): {}", run.getId(), ex.getClass().getSimpleName(), ex.getMessage(), ex);
            persistenceService.recordAgentResults(userId, run.getId(), results);
            persistenceService.completeRun(userId, run.getId(), AssistantRunStatus.FAILED, "ORCHESTRATION_ERROR");
            auditService.recordEvent(userId, actorEmail, actorRole,
                    "ASSISTANT_RUN_FAILED", "ASSISTANT_RUN", run.getId(),
                    "MEDIUM", "FAILED", "Assistant run failed safely; no fabricated clinical content was returned.");
            throw new ServiceUnavailableException(
                    "The assistant could not complete this request. No AI-generated medical guidance was produced.");
        }
    }

    private AssistantAgentRequest buildAgentRequest(
            String userId,
            String actorEmail,
            String actorRole,
            AssistantConversation conversation,
            AssistantRun run,
            String rawMessage,
            AssistantDtos.SendMessageRequest request,
            AssistantRoutingDecision decision,
            boolean aiConsentGranted,
            boolean emergencyTriggered
    ) {
        Map<String, Object> patientContext = new LinkedHashMap<>();
        // Only minimum necessary context is sent to agents/LLM. Never include raw profile identifiers beyond IDs.
        patientContext.put("symptomContext", request.symptomContext());
        patientContext.put("userId", userId);
        patientContext.put("actorEmail", actorEmail);
        patientContext.put("actorRole", actorRole);
        patientContext.put("emergencyTriggered", emergencyTriggered);
        patientContext.put("conversationPatientId", conversation.getPatientId());
        Set<AssistantCapability> capabilities = capabilitiesFor(decision.selectedAgents());

        // Limited recent-turn context for continuity (scoped to this patient's conversation).
        // Excludes the just-persisted current user message; capped to avoid context overflow.
        List<AssistantAgentRequest.ConversationTurn> recentTurns =
                persistenceService.getRecentTurns(userId, conversation.getId(), 8);

        return new AssistantAgentRequest(
                run.getId(),
                conversation.getId(),
                conversation.getPatientId(),
                rawMessage,
                request.locale(),
                capabilities,
                aiConsentGranted,
                featureGate.isLongTermMemoryEnabled(),
                recentTurns,
                patientContext,
                Instant.now()
        );
    }

    private Set<AssistantCapability> capabilitiesFor(List<AssistantAgentType> types) {
        Set<AssistantCapability> capabilities = new LinkedHashSet<>();
        for (AssistantAgentType type : types) {
            switch (type) {
                case SYMPTOM_ANALYSIS -> capabilities.add(AssistantCapability.SYMPTOM_ANALYSIS);
                case REPORT_ANALYSIS -> capabilities.add(AssistantCapability.REPORT_ANALYSIS);
                case KNOWLEDGE_RETRIEVAL -> capabilities.add(AssistantCapability.KNOWLEDGE_RETRIEVAL);
                case EXPLAINABILITY -> capabilities.add(AssistantCapability.EXPLANATION);
                case GENERAL_GUIDANCE -> capabilities.add(AssistantCapability.GENERAL_GUIDANCE);
                case SAFETY -> capabilities.add(AssistantCapability.EMERGENCY_SCREENING);
                default -> {
                    // Unsupported/disabled capabilities are not requested.
                }
            }
        }
        return capabilities;
    }

    private EmergencyScreeningRules.ScreeningResult screen(String message, AssistantDtos.SymptomContext context) {
        StringBuilder symptoms = new StringBuilder();
        appendSymptomText(symptoms, message);
        String severity = null;
        boolean chestPain = false;
        boolean breathing = false;
        boolean weakness = false;
        boolean bleeding = false;
        boolean consciousness = false;
        boolean selfHarm = false;
        if (context != null) {
            appendSymptomText(symptoms, context.primarySymptoms());
            severity = context.severity();
            if (context.redFlagChecklist() != null) {
                chestPain = context.redFlagChecklist().chestPainOrPressure();
                breathing = context.redFlagChecklist().difficultyBreathing();
                weakness = context.redFlagChecklist().suddenWeaknessOrNumbness();
                bleeding = context.redFlagChecklist().severeBleeding();
                consciousness = context.redFlagChecklist().lossOfConsciousness();
                selfHarm = context.redFlagChecklist().suicidalOrSelfHarmThoughts();
            }
        }
        return EmergencyScreeningRules.screen(
                symptoms.toString(), severity, chestPain, breathing, weakness, bleeding, consciousness, selfHarm);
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

    private ResponsePlan planResponse(
            String rawMessage,
            EmergencyScreeningRules.ScreeningResult screening,
            AssistantRoutingDecision decision,
            List<AssistantAgentResult> results,
            boolean aiConsentGranted
    ) {
        int retentionDays = featureGate.retentionDays();
        AssistantAgentResult safety = firstResult(results, AssistantAgentType.SAFETY);
        AssistantAgentResult symptom = firstResult(results, AssistantAgentType.SYMPTOM_ANALYSIS);
        AssistantAgentResult general = firstResult(results, AssistantAgentType.GENERAL_GUIDANCE);
        AssistantAgentResult report = firstResult(results, AssistantAgentType.REPORT_ANALYSIS);
        AssistantAgentResult knowledge = firstResult(results, AssistantAgentType.KNOWLEDGE_RETRIEVAL);
        AssistantAgentResult explainability = firstResult(results, AssistantAgentType.EXPLAINABILITY);

        if (screening.emergencyTriggered()) {
            List<String> emergencyLimitations = List.of(
                    "Local emergency screening is based only on the information you reported and cannot rule out an emergency.",
                    "No AI model participated in this emergency decision.");
            List<String> emergencyQuestions = List.of(
                    "What emergency symptoms were present and when did they start?",
                    "What medications and allergies are relevant to emergency treatment?");
            Map<String, Object> output = new LinkedHashMap<>();
            output.put("responseType", "EMERGENCY_ESCALATION");
            output.put("urgencyLevel", "EMERGENCY");
            output.put("emergencyAlertTriggered", true);
            output.put("emergencyGuidance", emergencyGuidance(screening));
            output.put("keyPoints", screening.triggers().stream()
                    .map(trigger -> "Warning sign reported: " + trigger)
                    .toList());
            output.put("limitations", emergencyLimitations);
            output.put("nextSteps", emergencyNextSteps());
            output.put("questionsForDoctor", emergencyQuestions);
            output.put("recommendedSpecialties", List.of("Emergency Medicine"));
            output.put("disclaimer", EMERGENCY_DISCLAIMER);
            output.put("screeningType", "DETERMINISTIC_LOCAL_RULES");
            output.put("aiUsed", false);
            output.put("aiConsentRequiredForThisResponse", false);
            output.put("retentionDays", retentionDays);
            output.put("retentionNote", "This emergency screening result and conversation are stored with your patient profile for safety and audit purposes and are deleted after "
                    + retentionDays + " days.");

            String content = "Emergency safety notice (local deterministic screening, no AI): "
                    + emergencyGuidance(screening)
                    + " Contact local emergency services now if you may be in danger. "
                    + EMERGENCY_DISCLAIMER
                    + " This emergency screening result is stored with your patient profile for safety and audit purposes and will be deleted after "
                    + retentionDays + " days.";
            return new ResponsePlan(
                    "EMERGENCY_ESCALATION",
                    "EMERGENCY",
                    true,
                    content,
                    output,
                    AssistantRunStatus.COMPLETED,
                    null,
                    nextSteps(output),
                    emergencyLimitations,
                    emergencyQuestions,
                    List.of("Emergency Medicine"),
                    emergencyGuidance(screening),
                    EMERGENCY_DISCLAIMER,
                    screening.triggers()
            );
        }

        if (symptom != null) {
            if (symptom.status() == AssistantAgentResultStatus.BLOCKED) {
                boolean consentRequired = Boolean.TRUE.equals(symptom.structuredOutput().get("consentRequired"));
                Map<String, Object> output = new LinkedHashMap<>(symptom.structuredOutput());
                output.put("responseType", consentRequired ? "CONSENT_REQUIRED" : "CLARIFICATION");
                output.put("urgencyLevel", "ROUTINE_CARE");
                output.put("emergencyAlertTriggered", false);
                output.put("disclaimer", CLINICAL_DISCLAIMER);
                output.put("aiUsed", false);
                output.put("retentionDays", retentionDays);
                output.put("retentionNote", retentionNote(retentionDays));
                output.put("localScreening", screeningDisclosure(aiConsentGranted));
                List<String> limitations = new ArrayList<>(symptom.limitations());
                limitations.add(NO_EMERGENCY_DISCLOSURE);
                String content = symptom.summary() + " " + retentionNote(retentionDays);
                return new ResponsePlan(
                        consentRequired ? "CONSENT_REQUIRED" : "CLARIFICATION",
                        "ROUTINE_CARE",
                        false,
                        content,
                        output,
                        AssistantRunStatus.BLOCKED,
                        consentRequired ? "CONSENT_REQUIRED" : "CLARIFICATION_REQUIRED",
                        nextSteps(output),
                        limitations,
                        List.of(),
                        List.of(),
                        null,
                        CLINICAL_DISCLAIMER,
                        List.of()
                );
            }

            if (symptom.status() == AssistantAgentResultStatus.SUCCEEDED) {
                Map<String, Object> output = new LinkedHashMap<>(symptom.structuredOutput());
                output.put("responseType", "SYMPTOM_ASSESSMENT");
                output.put("aiUsed", symptom.model() != null);
                output.put("emergencyAlertTriggered", false);
                output.put("retentionDays", retentionDays);
                output.put("retentionNote", retentionNote(retentionDays));
                if (knowledge != null && knowledge.status() == AssistantAgentResultStatus.SUCCEEDED) {
                    output.put("knowledgeSources", knowledge.structuredOutput().get("sources"));
                }
                if (explainability != null && explainability.status() == AssistantAgentResultStatus.SUCCEEDED) {
                    output.put("explainability", explainability.structuredOutput());
                    output.put("reasoningSummary", explainability.structuredOutput().get("reasoningSummary"));
                    output.put("evidence", explainability.structuredOutput().get("evidence"));
                    output.put("uncertainties", explainability.structuredOutput().get("uncertainties"));
                }
                String urgency = stringValue(output.get("urgencyLevel"), "ROUTINE_CARE");
                String content = symptom.summary() + " " + CLINICAL_DISCLAIMER;
                List<String> limitations = combinedLimitations(symptom, NO_EMERGENCY_DISCLOSURE);
                if (knowledge != null) limitations.addAll(knowledge.limitations());
                if (explainability != null) limitations.addAll(explainability.limitations());
                return new ResponsePlan(
                        "SYMPTOM_ASSESSMENT",
                        urgency,
                        false,
                        content,
                        output,
                        AssistantRunStatus.COMPLETED,
                        null,
                        nextSteps(output),
                        limitations,
                        stringList(output.get("questionsForDoctor")),
                        stringList(output.get("recommendedSpecialties")),
                        null,
                        stringValue(output.get("disclaimer"), CLINICAL_DISCLAIMER),
                        List.of()
                );
            }

            return fallbackPlan(symptom, results, retentionDays, aiConsentGranted);
        }

        if (report != null) {
            if (report.status() == AssistantAgentResultStatus.SUCCEEDED || report.status() == AssistantAgentResultStatus.BLOCKED) {
                Map<String, Object> output = new LinkedHashMap<>(report.structuredOutput());
                boolean found = Boolean.TRUE.equals(output.get("reportFound"));
                output.put("responseType", found ? "REPORT_ANALYSIS" : "CLARIFICATION");
                output.put("urgencyLevel", "ROUTINE_CARE");
                output.put("emergencyAlertTriggered", false);
                output.put("disclaimer", stringValue(output.get("disclaimer"), CLINICAL_DISCLAIMER));
                output.put("retentionDays", retentionDays);
                output.put("retentionNote", retentionNote(retentionDays));
                output.put("localScreening", screeningDisclosure(aiConsentGranted));
                if (knowledge != null && knowledge.status() == AssistantAgentResultStatus.SUCCEEDED) {
                    output.put("knowledgeSources", knowledge.structuredOutput().get("sources"));
                    output.put("knowledgeRetrieval", knowledge.structuredOutput());
                }
                if (explainability != null && explainability.status() == AssistantAgentResultStatus.SUCCEEDED) {
                    output.put("explainability", explainability.structuredOutput());
                    output.put("reasoningSummary", explainability.structuredOutput().get("reasoningSummary"));
                    output.put("evidence", explainability.structuredOutput().get("evidence"));
                    output.put("uncertainties", explainability.structuredOutput().get("uncertainties"));
                }
                List<String> limitations = new ArrayList<>(report.limitations());
                if (knowledge != null) limitations.addAll(knowledge.limitations());
                if (explainability != null) limitations.addAll(explainability.limitations());
                if (!limitations.contains(NO_EMERGENCY_DISCLOSURE)) limitations.add(NO_EMERGENCY_DISCLOSURE);
                List<String> nextSteps = stringList(output.get("nextSteps"));
                if (nextSteps.isEmpty()) nextSteps = List.of("Review the original uploaded report and discuss results with a licensed clinician.");
                List<String> questions = stringList(output.get("recommendedQuestionsForDoctor"));
                List<String> keyPoints = buildReportKeyPoints(output);
                output.put("keyPoints", keyPoints);
                output.put("limitations", limitations);
                output.put("nextSteps", nextSteps);
                String content = report.summary() + " " + stringValue(output.get("disclaimer"), CLINICAL_DISCLAIMER);
                return new ResponsePlan(
                        found ? "REPORT_ANALYSIS" : "CLARIFICATION",
                        "ROUTINE_CARE",
                        false,
                        content,
                        output,
                        found ? AssistantRunStatus.COMPLETED : AssistantRunStatus.BLOCKED,
                        found ? null : "REPORT_NOT_FOUND",
                        nextSteps,
                        limitations,
                        questions,
                        List.of(),
                        null,
                        stringValue(output.get("disclaimer"), CLINICAL_DISCLAIMER),
                        safety == null ? List.of() : safety.safetyFlags()
                );
            }
            return fallbackPlan(report, results, retentionDays, aiConsentGranted);
        }

        if (general != null) {
            if (general.status() == AssistantAgentResultStatus.BLOCKED) {
                Map<String, Object> output = new LinkedHashMap<>(general.structuredOutput());
                output.put("responseType", "CONSENT_REQUIRED");
                output.put("urgencyLevel", "ROUTINE_CARE");
                output.put("emergencyAlertTriggered", false);
                output.put("disclaimer", CLINICAL_DISCLAIMER);
                output.put("aiUsed", false);
                output.put("retentionDays", retentionDays);
                output.put("retentionNote", retentionNote(retentionDays));
                output.put("localScreening", screeningDisclosure(aiConsentGranted));
                String content = general.summary() + " " + retentionNote(retentionDays);
                return new ResponsePlan(
                        "CONSENT_REQUIRED",
                        "ROUTINE_CARE",
                        false,
                        content,
                        output,
                        AssistantRunStatus.BLOCKED,
                        "CONSENT_REQUIRED",
                        List.of("Provide explicit AI consent if you want general health education processed by the AI model."),
                        combinedLimitations(general, NO_EMERGENCY_DISCLOSURE),
                        List.of(),
                        List.of(),
                        null,
                        CLINICAL_DISCLAIMER,
                        List.of()
                );
            }

            if (general.status() == AssistantAgentResultStatus.SUCCEEDED) {
                Map<String, Object> output = new LinkedHashMap<>(general.structuredOutput());
                output.put("responseType", "GENERAL_GUIDANCE");
                output.put("urgencyLevel", "ROUTINE_CARE");
                output.put("emergencyAlertTriggered", false);
                output.put("retentionDays", retentionDays);
                output.put("retentionNote", retentionNote(retentionDays));
                output.put("localScreening", screeningDisclosure(aiConsentGranted));
                if (knowledge != null && knowledge.status() == AssistantAgentResultStatus.SUCCEEDED) {
                    output.put("knowledgeSources", knowledge.structuredOutput().get("sources"));
                }
                if (explainability != null && explainability.status() == AssistantAgentResultStatus.SUCCEEDED) {
                    output.put("explainability", explainability.structuredOutput());
                    output.put("reasoningSummary", explainability.structuredOutput().get("reasoningSummary"));
                    output.put("evidence", explainability.structuredOutput().get("evidence"));
                    output.put("uncertainties", explainability.structuredOutput().get("uncertainties"));
                }
                String disclaimer = stringValue(output.get("disclaimer"), CLINICAL_DISCLAIMER);
                String content = general.summary() + " " + disclaimer;
                List<String> limitations = combinedLimitations(general, NO_EMERGENCY_DISCLOSURE);
                if (knowledge != null) limitations.addAll(knowledge.limitations());
                if (explainability != null) limitations.addAll(explainability.limitations());
                return new ResponsePlan(
                        "GENERAL_GUIDANCE",
                        "ROUTINE_CARE",
                        false,
                        content,
                        output,
                        AssistantRunStatus.COMPLETED,
                        null,
                        stringList(output.get("nextSteps")),
                        limitations,
                        stringList(output.get("questionsForDoctor")),
                        stringList(output.get("recommendedSpecialties")),
                        null,
                        disclaimer,
                        List.of()
                );
            }

            return fallbackPlan(general, results, retentionDays, aiConsentGranted);
        }

        AssistantRoutingPolicy.IntentSignals intents = routingPolicy.detectIntents(rawMessage, null);
        boolean capabilityDisabledByConfig = (intents.symptomIntent() && !featureGate.isAgentEnabled(AssistantAgentType.SYMPTOM_ANALYSIS))
                || (intents.reportIntent() && !featureGate.isAgentEnabled(AssistantAgentType.REPORT_ANALYSIS))
                || (intents.educationIntent() && !intents.reportIntent() && !featureGate.isAgentEnabled(AssistantAgentType.GENERAL_GUIDANCE));

        Map<String, Object> output = new LinkedHashMap<>();
        output.put("responseType", capabilityDisabledByConfig ? "CAPABILITY_DISABLED" : "OUT_OF_SCOPE");
        output.put("urgencyLevel", "ROUTINE_CARE");
        output.put("emergencyAlertTriggered", false);
        output.put("aiUsed", false);
        output.put("disclaimer", CLINICAL_DISCLAIMER);
        output.put("retentionDays", retentionDays);
        output.put("retentionNote", retentionNote(retentionDays));
        output.put("localScreening", screeningDisclosure(aiConsentGranted));
        output.put("routingReasons", decision.reasons());

        String content;
        List<String> nextSteps;
        if (capabilityDisabledByConfig) {
            content = "This request matches an assistant capability that is currently disabled in this deployment, so I could not process it with that capability. "
                    + "No AI-generated medical guidance was produced. "
                    + NO_EMERGENCY_DISCLOSURE + " " + retentionNote(retentionDays);
            nextSteps = List.of("Contact an administrator to enable the required assistant capability, or use an available MediBridge workflow.");
        } else {
            content = "I can help with symptom assessment when you provide the required details, general health-education questions, or questions about an uploaded lab/report. "
                    + "I did not send this message to an AI model because it did not match a supported assistant capability. "
                    + NO_EMERGENCY_DISCLOSURE + " " + retentionNote(retentionDays);
            nextSteps = List.of("Rephrase your question as a symptom assessment request, a general health-education question, or a question about an uploaded lab/report.");
        }

        return new ResponsePlan(
                capabilityDisabledByConfig ? "CAPABILITY_DISABLED" : "OUT_OF_SCOPE",
                "ROUTINE_CARE",
                false,
                content,
                output,
                AssistantRunStatus.BLOCKED,
                capabilityDisabledByConfig ? "CAPABILITY_DISABLED" : "OUT_OF_SCOPE",
                nextSteps,
                List.of(NO_EMERGENCY_DISCLOSURE),
                List.of(),
                List.of(),
                null,
                CLINICAL_DISCLAIMER,
                safety == null ? List.of() : safety.safetyFlags()
        );
    }

    private ResponsePlan fallbackPlan(
            AssistantAgentResult failedAgent,
            List<AssistantAgentResult> results,
            int retentionDays,
            boolean aiConsentGranted
    ) {
        Map<String, Object> output = new LinkedHashMap<>(failedAgent.structuredOutput());
        output.put("responseType", "AI_UNAVAILABLE");
        output.put("urgencyLevel", "ROUTINE_CARE");
        output.put("emergencyAlertTriggered", false);
        output.put("aiUsed", false);
        output.put("disclaimer", CLINICAL_DISCLAIMER);
        output.put("retentionDays", retentionDays);
        output.put("retentionNote", retentionNote(retentionDays));
        output.put("localScreening", screeningDisclosure(aiConsentGranted));
        String content = failedAgent.summary() + " " + NO_EMERGENCY_DISCLOSURE + " " + retentionNote(retentionDays);
        return new ResponsePlan(
                "AI_UNAVAILABLE",
                "ROUTINE_CARE",
                false,
                content,
                output,
                AssistantRunStatus.PARTIAL,
                "AI_UNAVAILABLE",
                List.of("Try again later, or seek care from a licensed clinician if your concern is urgent."),
                combinedLimitations(failedAgent, NO_EMERGENCY_DISCLOSURE),
                List.of(),
                List.of(),
                null,
                CLINICAL_DISCLAIMER,
                safetyFlags(results)
        );
    }

    private AssistantDtos.AssistantResponse toResponse(
            String conversationId,
            AssistantRun run,
            AssistantMessage message,
            AssistantRoutingDecision decision,
            List<AssistantAgentResult> results,
            ResponsePlan plan,
            boolean aiConsentGranted,
            boolean llmUsed,
            String model
    ) {
        return new AssistantDtos.AssistantResponse(
                conversationId,
                run.getId(),
                run.getStatus().name(),
                toMessageDto(message),
                plan.responseType(),
                plan.urgencyLevel(),
                plan.emergencyAlertTriggered(),
                aiConsentGranted,
                llmUsed,
                model,
                decision.selectedAgents().stream().map(Enum::name).toList(),
                results.stream().map(result -> result.agentType().name()).toList(),
                decision.reasons(),
                firstString(plan.structuredOutput().get("summary"), message.getContent()),
                stringList(plan.structuredOutput().get("keyPoints")),
                plan.limitations(),
                plan.nextSteps(),
                plan.questionsForDoctor(),
                plan.recommendedSpecialties(),
                plan.emergencyGuidance(),
                plan.structuredOutput(),
                plan.disclaimer(),
                featureGate.retentionDays(),
                message.getCreatedAt()
        );
    }

    private void recordAudit(
            String userId,
            String actorEmail,
            String actorRole,
            String runId,
            ResponsePlan plan,
            int executedAgentCount,
            boolean llmUsed,
            String model,
            long latencyMs
    ) {
        auditService.recordEvent(userId, actorEmail, actorRole,
                "ASSISTANT_RUN_" + plan.runStatus().name(),
                "ASSISTANT_RUN",
                runId,
                plan.emergencyAlertTriggered() ? "HIGH" : "LOW",
                plan.runStatus().name(),
                "Assistant run completed. responseType=" + plan.responseType()
                        + "; llmUsed=" + llmUsed
                        + "; executedAgents=" + executedAgentCount);
        auditService.recordAiActivity(
                runId,
                "MULTI_AGENT_ASSISTANT",
                actorRole,
                plan.urgencyLevel(),
                plan.emergencyAlertTriggered(),
                "CLARIFICATION".equals(plan.responseType()),
                latencyMs,
                model
        );
    }

    private AssistantDtos.ConversationDto toConversationDto(AssistantConversation conversation) {
        return new AssistantDtos.ConversationDto(
                conversation.getId(),
                conversation.getTitle(),
                conversation.getStatus() == null ? null : conversation.getStatus().name(),
                conversation.getLastMessageAt(),
                conversation.getCreatedAt(),
                conversation.getUpdatedAt()
        );
    }

    private AssistantDtos.MessageDto toMessageDto(AssistantMessage message) {
        return new AssistantDtos.MessageDto(
                message.getId(),
                message.getRunId(),
                message.getRole() == null ? null : message.getRole().name(),
                message.getContent(),
                message.getContentFormat(),
                jsonHelper.toMap(message.getStructuredOutputJson()),
                message.getCreatedAt()
        );
    }

    private AssistantAgentResult firstResult(List<AssistantAgentResult> results, AssistantAgentType type) {
        for (AssistantAgentResult result : results) {
            if (result.agentType() == type) {
                return result;
            }
        }
        return null;
    }

    private List<String> buildReportKeyPoints(Map<String, Object> output) {
        List<String> points = new ArrayList<>();
        Object metrics = output.get("extractedMetrics");
        if (metrics instanceof List<?> list) {
            int n = 0;
            for (Object item : list) {
                if (item instanceof Map<?, ?> raw && n < 5) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> map = (Map<String, Object>) raw;
                    String name = String.valueOf(map.getOrDefault("parameterName", ""));
                    String value = String.valueOf(map.getOrDefault("value", ""));
                    String unit = map.get("unit") == null ? "" : String.valueOf(map.get("unit"));
                    String flag = map.get("flag") == null ? "" : String.valueOf(map.get("flag"));
                    if (!name.isBlank() && !value.isBlank()) {
                        points.add(name + ": " + value + (unit.isBlank() ? "" : " " + unit) + (flag.isBlank() ? "" : " (" + flag + ")"));
                        n++;
                    }
                }
            }
        }
        Object warnings = output.get("unclearDataWarnings");
        if (warnings instanceof List<?> list) {
            for (Object w : list) {
                if (points.size() >= 8) break;
                if (w != null && !String.valueOf(w).isBlank()) points.add("Warning: " + w);
            }
        }
        if (points.isEmpty()) points.add("No extracted metrics were available for this report.");
        return points;
    }

    private List<String> safetyFlags(List<AssistantAgentResult> results) {
        List<String> flags = new ArrayList<>();
        for (AssistantAgentResult result : results) {
            flags.addAll(result.safetyFlags());
        }
        return flags;
    }

    private List<String> combinedLimitations(AssistantAgentResult result, String extra) {
        List<String> values = new ArrayList<>(result.limitations());
        if (extra != null && !extra.isBlank() && !values.contains(extra)) {
            values.add(extra);
        }
        return values;
    }

    private String emergencyGuidance(EmergencyScreeningRules.ScreeningResult screening) {
        return "Warning sign(s) reported: " + String.join("; ", screening.triggers())
                + ". Immediate emergency evaluation is advised. If you are in danger or symptoms are severe, call local emergency services now.";
    }

    private List<String> emergencyNextSteps() {
        return List.of(
                "Contact local emergency services or go to the nearest emergency department now.",
                "Do not wait for an online assessment or routine appointment if symptoms are severe or worsening.",
                "Bring a list of current medications, allergies, and relevant medical history if it is safe to do so.");
    }

    private String screeningDisclosure(boolean aiConsentGranted) {
        return aiConsentGranted
                ? "Local deterministic emergency screening ran before AI processing. It does not require consent and cannot be overridden by AI."
                : "Local deterministic emergency screening ran without AI consent. No message was sent to an AI model.";
    }

    private String retentionNote(int retentionDays) {
        return "Assistant conversations, messages, run records, and structured outputs are stored with your patient profile for continuity and audit, "
                + "and are deleted after " + retentionDays + " days.";
    }

    private List<String> nextSteps(Map<String, Object> output) {
        return stringList(output.get("nextSteps"));
    }

    private List<String> stringList(Object value) {
        if (!(value instanceof List<?> list)) {
            return List.of();
        }
        List<String> values = new ArrayList<>();
        for (Object item : list) {
            if (item != null) {
                values.add(String.valueOf(item));
            }
        }
        return values;
    }

    private String stringValue(Object value, String fallback) {
        if (value instanceof String text && !text.isBlank()) {
            return text;
        }
        return fallback;
    }

    private String safeLogReason(String reason) {
        String cleaned = reason == null ? "unspecified" : reason.replaceAll("[\\r\\n\\t]", " ").trim();
        if (cleaned.isEmpty()) {
            return "unspecified";
        }
        return cleaned.length() > 300 ? cleaned.substring(0, 300) + "..." : cleaned;
    }

    private String firstString(Object value, String fallback) {
        return stringValue(value, fallback);
    }

    private record ResponsePlan(
            String responseType,
            String urgencyLevel,
            boolean emergencyAlertTriggered,
            String content,
            Map<String, Object> structuredOutput,
            AssistantRunStatus runStatus,
            String errorCode,
            List<String> nextSteps,
            List<String> limitations,
            List<String> questionsForDoctor,
            List<String> recommendedSpecialties,
            String emergencyGuidance,
            String disclaimer,
            List<String> safetyFlags
    ) {
    }
}
