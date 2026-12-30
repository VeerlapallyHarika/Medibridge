package com.medibridge.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.medibridge.ai.AiGatewayService;
import com.medibridge.ai.AiProvider;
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
import com.medibridge.assistant.run.AssistantExecutionTracker;
import com.medibridge.assistant.run.AssistantRun;
import com.medibridge.assistant.run.AssistantRunStatus;
import com.medibridge.audit.AuditService;
import com.medibridge.assessment.EmergencyScreeningRules;
import com.medibridge.config.JsonHelper;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ServiceUnavailableException;
import com.medibridge.exception.UnauthorizedAccessException;
import com.medibridge.report.MedicalReport;
import com.medibridge.report.MedicalReportRepository;
import com.medibridge.report.ReportDtos;
import com.medibridge.report.ReportService;
import com.medibridge.security.ai.AiInputSecurityService;
import com.medibridge.security.ai.AiOutputValidator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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

    private static final ExecutorService AGENT_EXECUTOR = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "assistant-agent-worker");
        thread.setDaemon(true);
        return thread;
    });

    private final AssistantFeatureGate featureGate;
    private final AssistantRoutingPolicy routingPolicy;
    private final AssistantAgentRegistry agentRegistry;
    private final AssistantPersistenceService persistenceService;
    private final AssistantExecutionTracker executionTracker;
    private final ReportService reportService;
    private final MedicalReportRepository reportRepository;
    private final AiGatewayService aiGatewayService;
    private final AiInputSecurityService aiInputSecurityService;
    private final AiOutputValidator aiOutputValidator;
    private final AuditService auditService;
    private final JsonHelper jsonHelper;
    private final ResearchAiClient researchAiClient;

    public AssistantOrchestrationService(
            AssistantFeatureGate featureGate,
            AssistantRoutingPolicy routingPolicy,
            AssistantAgentRegistry agentRegistry,
            AssistantPersistenceService persistenceService,
            AssistantExecutionTracker executionTracker,
            ReportService reportService,
            MedicalReportRepository reportRepository,
            AiGatewayService aiGatewayService,
            AiInputSecurityService aiInputSecurityService,
            AiOutputValidator aiOutputValidator,
            AuditService auditService,
            JsonHelper jsonHelper
    ) {
        this(
                featureGate,
                routingPolicy,
                agentRegistry,
                persistenceService,
                executionTracker,
                reportService,
                reportRepository,
                aiGatewayService,
                aiInputSecurityService,
                aiOutputValidator,
                auditService,
                jsonHelper,
                null
        );
    }

    @Autowired
    public AssistantOrchestrationService(
            AssistantFeatureGate featureGate,
            AssistantRoutingPolicy routingPolicy,
            AssistantAgentRegistry agentRegistry,
            AssistantPersistenceService persistenceService,
            AssistantExecutionTracker executionTracker,
            ReportService reportService,
            MedicalReportRepository reportRepository,
            AiGatewayService aiGatewayService,
            AiInputSecurityService aiInputSecurityService,
            AiOutputValidator aiOutputValidator,
            AuditService auditService,
            JsonHelper jsonHelper,
            ResearchAiClient researchAiClient
    ) {
        this.featureGate = featureGate;
        this.routingPolicy = routingPolicy;
        this.agentRegistry = agentRegistry;
        this.persistenceService = persistenceService;
        this.executionTracker = executionTracker;
        this.reportService = reportService;
        this.reportRepository = reportRepository;
        this.aiGatewayService = aiGatewayService;
        this.aiInputSecurityService = aiInputSecurityService;
        this.aiOutputValidator = aiOutputValidator;
        this.auditService = auditService;
        this.jsonHelper = jsonHelper;
        this.researchAiClient = researchAiClient;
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

    public void deleteConversation(String userId, String conversationId) {
        featureGate.assertEnabled();
        persistenceService.deleteConversation(userId, conversationId);
        executionTracker.evictConversation(conversationId);
    }

    public List<AssistantDtos.MessageDto> listMessages(String userId, String conversationId) {
        featureGate.assertEnabled();
        return persistenceService.listMessages(userId, conversationId).stream()
                .map(this::toMessageDto)
                .toList();
    }

    public List<AssistantDtos.ConversationReportDto> listConversationReports(String userId, String conversationId) {
        featureGate.assertEnabled();
        AssistantConversation conversation = persistenceService.getConversation(userId, conversationId);
        List<String> reportIds = persistenceService.getConversationReportIds(userId, conversationId);
        List<AssistantDtos.ConversationReportDto> result = new ArrayList<>();
        for (String reportId : reportIds) {
            reportRepository.findByIdAndPatientId(reportId, conversation.getPatientId())
                    .ifPresent(report -> {
                        ReportDtos.MedicalReportDto dto = reportService.toDto(report);
                        result.add(new AssistantDtos.ConversationReportDto(
                                dto.id(),
                                dto.fileName(),
                                dto.reportType(),
                                dto.reportDate() == null ? null : dto.reportDate().toString(),
                                dto.labOrFacilityName(),
                                dto.analysisStatus(),
                                dto.extractedMetrics() == null ? 0 : dto.extractedMetrics().size(),
                                dto.uploadedAt()
                        ));
                    });
        }
        return result;
    }

    public AssistantDtos.AssistantResponse uploadReportAndMessage(
            String userId,
            String actorEmail,
            String actorRole,
            String conversationId,
            MultipartFile file,
            String reportType,
            String message,
            boolean aiConsentGranted,
            String locale
    ) {
        featureGate.assertEnabled();
        AssistantConversation conversation = persistenceService.getConversation(userId, conversationId);
        // Validate and parse via the existing ReportService (single source of truth for PDF extraction).
        ReportDtos.MedicalReportDto uploaded = reportService.uploadAndAnalyze(userId, file, reportType, aiConsentGranted);

        String trimmedMessage = (message == null || message.isBlank())
                ? "Please review my uploaded medical report (" + uploaded.fileName() + ")."
                : message.trim();

        Map<String, Object> attachedReportMeta = new LinkedHashMap<>();
        attachedReportMeta.put("reportId", uploaded.id());
        attachedReportMeta.put("fileName", uploaded.fileName());
        attachedReportMeta.put("reportType", uploaded.reportType());
        attachedReportMeta.put("reportDate", uploaded.reportDate() == null ? null : uploaded.reportDate().toString());
        attachedReportMeta.put("labOrFacilityName", uploaded.labOrFacilityName());
        attachedReportMeta.put("analysisStatus", uploaded.analysisStatus());
        attachedReportMeta.put("extractedMetricCount", uploaded.extractedMetrics() == null ? 0 : uploaded.extractedMetrics().size());
        attachedReportMeta.put("uploadedAt", uploaded.uploadedAt() == null ? null : uploaded.uploadedAt().toString());

        Map<String, Object> userMessageStructured = new LinkedHashMap<>();
        userMessageStructured.put("reportId", uploaded.id());
        userMessageStructured.put("attachedReport", attachedReportMeta);

        AssistantDtos.SendMessageRequest request = new AssistantDtos.SendMessageRequest(
                trimmedMessage,
                aiConsentGranted,
                locale,
                null,
                uploaded.id()
        );
        return executeOrchestration(
                userId,
                actorEmail,
                actorRole,
                conversation,
                trimmedMessage,
                request,
                userMessageStructured
        );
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
        Map<String, Object> userMeta = null;
        if (request.reportId() != null && !request.reportId().isBlank()) {
            userMeta = new LinkedHashMap<>();
            userMeta.put("reportId", request.reportId().trim());
        }
        if (request.symptomContext() != null) {
            if (userMeta == null) {
                userMeta = new LinkedHashMap<>();
            }
            // Persist the submitted symptomContext on this USER message (patient-scoped)
            // so consent-gated resends/regenerations preserve the exact original input.
            userMeta.put("symptomContext", request.symptomContext());
        }
        return executeOrchestration(userId, actorEmail, actorRole, conversation, rawMessage, request, userMeta);
    }

    private AssistantDtos.AssistantResponse executeOrchestration(
            String userId,
            String actorEmail,
            String actorRole,
            AssistantConversation conversation,
            String rawMessage,
            AssistantDtos.SendMessageRequest request,
            Map<String, Object> userMessageStructured
    ) {
        String conversationId = conversation.getId();
        boolean aiConsentGranted = Boolean.TRUE.equals(request.aiConsentGranted());

        // Gather conversation-scoped context BEFORE persisting the new message.
        List<String> conversationReportIds = persistenceService.getConversationReportIds(userId, conversationId);
        List<String> lastSelectedAgents = persistenceService.getLastSelectedAgents(userId, conversationId);
        List<String> recentUserMessages = persistenceService.getRecentUserMessages(userId, conversationId, 4);
        AssistantRoutingPolicy.ConversationContext conversationContext = new AssistantRoutingPolicy.ConversationContext(
                request.reportId(),
                conversationReportIds,
                lastSelectedAgents,
                recentUserMessages
        );

        EmergencyScreeningRules.ScreeningResult screening = screen(rawMessage, request.symptomContext());
        AssistantRoutingDecision decision = routingPolicy.decide(
                rawMessage, request.symptomContext(), screening.emergencyTriggered(), conversationContext);

        persistenceService.autoTitleIfDefault(userId, conversationId, rawMessage);
        AssistantMessage userMessage = persistenceService.appendMessage(
                userId, conversationId, AssistantMessageRole.USER, rawMessage, null, userMessageStructured);
        AssistantRun run = persistenceService.startRun(
                userId,
                conversationId,
                userMessage.getId(),
                decision,
                aiConsentGranted,
                featureGate.consentPolicyVersion()
        );
        executionTracker.start(run.getId(), conversationId, decision.selectedAgents(), run.getStartedAt());

        long startNanos = System.nanoTime();
        List<AssistantAgentResult> results = new ArrayList<>();
        ResponsePlan plan;
        try {
            AssistantAgentRequest baseAgentRequest = buildAgentRequest(
                    userId, actorEmail, actorRole, conversation, run, rawMessage, request, decision,
                    aiConsentGranted, screening.emergencyTriggered(), conversationReportIds);

            List<AssistantAgentType> selectedAgents = decision.selectedAgents();
            boolean runSymptomAndReportInParallel = selectedAgents.contains(AssistantAgentType.SYMPTOM_ANALYSIS)
                    && selectedAgents.contains(AssistantAgentType.REPORT_ANALYSIS)
                    && !screening.emergencyTriggered();
            String parallelGroup = runSymptomAndReportInParallel
                    ? AssistantWorkflowService.PARALLEL_SYMPTOM_AND_REPORT
                    : null;
            Map<AssistantAgentType, Integer> stages = executionStages(selectedAgents, parallelGroup);

            // Always run SAFETY first.
            if (selectedAgents.contains(AssistantAgentType.SAFETY)) {
                AssistantAgent safetyAgent = agentRegistry.find(AssistantAgentType.SAFETY).orElse(null);
                if (safetyAgent != null) {
                    executionTracker.markRunning(run.getId(), AssistantAgentType.SAFETY,
                            stages.getOrDefault(AssistantAgentType.SAFETY, 1), null);
                    AssistantAgentResult result = safetyAgent.execute(baseAgentRequest);
                    executionTracker.markFinished(run.getId(), result);
                    results.add(result);
                }
            }

            if (!screening.emergencyTriggered() && !executionTracker.isCancelled(run.getId())) {
                if (runSymptomAndReportInParallel) {
                    results.addAll(executeSymptomAndReportConcurrently(
                            run.getId(), baseAgentRequest, stages, parallelGroup));
                } else {
                    for (AssistantAgentType type : selectedAgents) {
                        if (executionTracker.isCancelled(run.getId())) {
                            break;
                        }
                        if (type == AssistantAgentType.SYMPTOM_ANALYSIS
                                || type == AssistantAgentType.REPORT_ANALYSIS) {
                            AssistantAgent agent = agentRegistry.find(type).orElse(null);
                            if (agent != null) {
                                executionTracker.markRunning(run.getId(), type,
                                        stages.getOrDefault(type, 2), null);
                                AssistantAgentResult result = agent.execute(baseAgentRequest);
                                executionTracker.markFinished(run.getId(), result);
                                results.add(result);
                            }
                        }
                    }
                }

                // Run remaining additive / dependent agents sequentially.
                for (AssistantAgentType type : selectedAgents) {
                    if (executionTracker.isCancelled(run.getId())) {
                        break;
                    }
                    if (type == AssistantAgentType.SAFETY
                            || type == AssistantAgentType.SYMPTOM_ANALYSIS
                            || type == AssistantAgentType.REPORT_ANALYSIS) {
                        continue;
                    }

                    AssistantAgent agent = agentRegistry.find(type).orElse(null);
                    if (agent == null) {
                        continue;
                    }

                    AssistantAgentRequest requestForAgent =
                            enrichAgentRequestWithPriorResults(baseAgentRequest, results, type);

                    executionTracker.markRunning(run.getId(), type,
                            stages.getOrDefault(type, 3), null);
                    AssistantAgentResult result = agent.execute(requestForAgent);
                    executionTracker.markFinished(run.getId(), result);
                    results.add(result);
                }
            }

            if (executionTracker.isCancelled(run.getId())) {
                AssistantExecutionTracker.LiveSnapshot liveSnap = executionTracker.snapshot(run.getId());
                persistenceService.recordAgentResults(
                        userId, run.getId(), results, liveSnap == null ? Map.of() : liveSnap.agents());
                AssistantRun cancelled = persistenceService.cancelRun(userId, run.getId());
                executionTracker.markRunCancelled(run.getId());
                return cancelledResponse(conversationId, cancelled, decision, results, aiConsentGranted);
            }

            plan = planResponse(
                    userId, actorEmail, actorRole, rawMessage, screening, decision,
                    conversationContext, results, aiConsentGranted);

            plan = enrichWithResearchAiIfEligible(
                    run.getId(),
                    userId,
                    actorEmail,
                    actorRole,
                    rawMessage,
                    request.symptomContext(),
                    screening,
                    aiConsentGranted,
                    plan
            );

            if ("AI_UNAVAILABLE".equals(plan.responseType())) {
                log.warn("Assistant run ended without AI-generated output (runId={}, reason={}).",
                        run.getId(),
                        safeLogReason(stringValue(
                                plan.structuredOutput().get("reason"), "unspecified")));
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
            AssistantExecutionTracker.LiveSnapshot liveSnap = executionTracker.snapshot(run.getId());
            persistenceService.recordAgentResults(
                    userId, run.getId(), results, liveSnap == null ? Map.of() : liveSnap.agents());

            boolean llmUsed = plan.llmUsedOverride() != null
                    ? plan.llmUsedOverride()
                    : results.stream().anyMatch(result -> result.model() != null);
            String model = plan.modelOverride() != null
                    ? plan.modelOverride()
                    : results.stream()
                            .map(AssistantAgentResult::model)
                            .filter(value -> value != null && !value.isBlank())
                            .findFirst()
                            .orElse(null);
            AssistantRun completed = persistenceService.completeRun(
                    userId, run.getId(), plan.runStatus(), plan.errorCode(), llmUsed, model);
            executionTracker.markRunEnded(run.getId(), plan.errorCode());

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
            AssistantExecutionTracker.LiveSnapshot liveSnap = executionTracker.snapshot(run.getId());
            persistenceService.recordAgentResults(
                    userId, run.getId(), results, liveSnap == null ? Map.of() : liveSnap.agents());
            persistenceService.completeRun(userId, run.getId(), AssistantRunStatus.BLOCKED, "INPUT_REJECTED");
            executionTracker.markRunEnded(run.getId(), "INPUT_REJECTED");
            auditService.recordEvent(userId, actorEmail, actorRole,
                    "ASSISTANT_INPUT_REJECTED", "ASSISTANT_RUN", run.getId(),
                    "MEDIUM", "BLOCKED", "Assistant input was rejected by security validation; no AI output was produced.");
            throw ex;
        } catch (RuntimeException ex) {
            log.warn("Assistant run failed safely (runId={}, type={}): {}", run.getId(), ex.getClass().getSimpleName(), ex.getMessage(), ex);
            AssistantExecutionTracker.LiveSnapshot liveSnap = executionTracker.snapshot(run.getId());
            persistenceService.recordAgentResults(
                    userId, run.getId(), results, liveSnap == null ? Map.of() : liveSnap.agents());
            persistenceService.completeRun(userId, run.getId(), AssistantRunStatus.FAILED, "ORCHESTRATION_ERROR");
            executionTracker.markRunEnded(run.getId(), "ORCHESTRATION_ERROR");
            auditService.recordEvent(userId, actorEmail, actorRole,
                    "ASSISTANT_RUN_FAILED", "ASSISTANT_RUN", run.getId(),
                    "MEDIUM", "FAILED", "Assistant run failed safely; no fabricated clinical content was returned.");
            throw new ServiceUnavailableException(
                    "The assistant could not complete this request. No AI-generated medical guidance was produced.");
        }
    }

    private static Map<AssistantAgentType, Integer> executionStages(
            List<AssistantAgentType> selectedAgents,
            String parallelGroup
    ) {
        Map<AssistantAgentType, Integer> stages = new LinkedHashMap<>();
        int stage = 0;
        for (AssistantAgentType type : selectedAgents) {
            boolean parallelMember = AssistantWorkflowService.PARALLEL_SYMPTOM_AND_REPORT.equals(parallelGroup)
                    && (type == AssistantAgentType.SYMPTOM_ANALYSIS || type == AssistantAgentType.REPORT_ANALYSIS);
            if (parallelMember) {
                if (!stages.containsKey(AssistantAgentType.SYMPTOM_ANALYSIS)
                        && !stages.containsKey(AssistantAgentType.REPORT_ANALYSIS)) {
                    stage++;
                }
                stages.put(type, stage);
                stages.put(AssistantAgentType.SYMPTOM_ANALYSIS, stage);
                stages.put(AssistantAgentType.REPORT_ANALYSIS, stage);
            } else {
                stages.put(type, ++stage);
            }
        }
        return stages;
    }

    private List<AssistantAgentResult> executeSymptomAndReportConcurrently(
            String runId,
            AssistantAgentRequest agentRequest,
            Map<AssistantAgentType, Integer> stages,
            String parallelGroup
    ) {
        AssistantAgent symptomAgent = agentRegistry.find(AssistantAgentType.SYMPTOM_ANALYSIS).orElse(null);
        AssistantAgent reportAgent = agentRegistry.find(AssistantAgentType.REPORT_ANALYSIS).orElse(null);
        if (symptomAgent == null && reportAgent == null) {
            return List.of();
        }
        SecurityContext callerSecurityContext = SecurityContextHolder.getContext();

        CompletableFuture<AssistantAgentResult> symptomFuture = symptomAgent == null
                ? CompletableFuture.completedFuture(null)
                : CompletableFuture.supplyAsync(() -> executeTrackedAgent(
                        runId, symptomAgent, agentRequest, stages, parallelGroup, callerSecurityContext), AGENT_EXECUTOR);

        CompletableFuture<AssistantAgentResult> reportFuture = reportAgent == null
                ? CompletableFuture.completedFuture(null)
                : CompletableFuture.supplyAsync(() -> executeTrackedAgent(
                        runId, reportAgent, agentRequest, stages, parallelGroup, callerSecurityContext), AGENT_EXECUTOR);

        List<AssistantAgentResult> ordered = new ArrayList<>();
        AssistantAgentResult symptomResult = symptomFuture.join();
        AssistantAgentResult reportResult = reportFuture.join();
        if (symptomResult != null) {
            ordered.add(symptomResult);
        }
        if (reportResult != null) {
            ordered.add(reportResult);
        }
        return ordered;
    }

    private AssistantAgentResult executeTrackedAgent(
            String runId,
            AssistantAgent agent,
            AssistantAgentRequest agentRequest,
            Map<AssistantAgentType, Integer> stages,
            String parallelGroup,
            SecurityContext callerSecurityContext
    ) {
        AssistantAgentType type = agent.type();
        int stage = stages.getOrDefault(type, 2);
        executionTracker.markRunning(runId, type, stage, parallelGroup);
        SecurityContext previous = SecurityContextHolder.getContext();
        try {
            SecurityContextHolder.setContext(callerSecurityContext);
            AssistantAgentResult result = agent.execute(agentRequest);
            executionTracker.markFinished(runId, result);
            return result;
        } catch (RuntimeException ex) {
            executionTracker.markAgentFailed(runId, type, stage, parallelGroup);
            throw ex;
        } finally {
            SecurityContextHolder.setContext(previous);
        }
    }

    private AssistantAgentRequest enrichAgentRequestWithPriorResults(
            AssistantAgentRequest baseRequest,
            List<AssistantAgentResult> priorResults,
            AssistantAgentType nextType
    ) {
        if (nextType != AssistantAgentType.EXPLAINABILITY && nextType != AssistantAgentType.KNOWLEDGE_RETRIEVAL) {
            return baseRequest;
        }
        Map<String, Object> ctx = new LinkedHashMap<>(baseRequest.patientContext());
        if (nextType == AssistantAgentType.EXPLAINABILITY) {
            ctx.put("priorAgentResults", List.copyOf(priorResults));
        }
        if (nextType == AssistantAgentType.KNOWLEDGE_RETRIEVAL) {
            AssistantAgentResult reportResult = firstResult(priorResults, AssistantAgentType.REPORT_ANALYSIS);
            if (reportResult != null && Boolean.TRUE.equals(reportResult.structuredOutput().get("reportFound"))) {
                StringBuilder reportText = new StringBuilder();
                Object reportType = reportResult.structuredOutput().get("reportType");
                if (reportType != null) reportText.append(reportType).append(" ");
                Object metrics = reportResult.structuredOutput().get("extractedMetrics");
                if (metrics instanceof List<?> list) {
                    for (Object item : list) {
                        if (item instanceof Map<?, ?> map && map.get("parameterName") != null) {
                            reportText.append(map.get("parameterName")).append(" ");
                        }
                    }
                }
                ctx.put("reportContext", reportText.toString());
            }
        }
        return new AssistantAgentRequest(
                baseRequest.runId(),
                baseRequest.conversationId(),
                baseRequest.patientId(),
                baseRequest.userMessage(),
                baseRequest.locale(),
                baseRequest.requestedCapabilities(),
                baseRequest.aiConsentGranted(),
                baseRequest.longTermMemoryAllowed(),
                baseRequest.recentTurns(),
                ctx,
                baseRequest.requestedAt()
        );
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
            boolean emergencyTriggered,
            List<String> conversationReportIds
    ) {
        Map<String, Object> patientContext = new LinkedHashMap<>();
        // Only minimum necessary context is sent to agents/LLM. Never include raw profile identifiers beyond IDs.
        patientContext.put("symptomContext", request.symptomContext());
        patientContext.put("userId", userId);
        patientContext.put("actorEmail", actorEmail);
        patientContext.put("actorRole", actorRole);
        patientContext.put("emergencyTriggered", emergencyTriggered);
        patientContext.put("conversationPatientId", conversation.getPatientId());
        if (request.reportId() != null && !request.reportId().isBlank()) {
            patientContext.put("reportId", request.reportId().trim());
        }
        if (conversationReportIds != null && !conversationReportIds.isEmpty()) {
            patientContext.put("conversationReportIds", List.copyOf(conversationReportIds));
        }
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
            String userId,
            String actorEmail,
            String actorRole,
            String rawMessage,
            EmergencyScreeningRules.ScreeningResult screening,
            AssistantRoutingDecision decision,
            AssistantRoutingPolicy.ConversationContext conversationContext,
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

        if (symptom != null && report != null) {
            return planCombinedResponse(
                    userId, actorEmail, actorRole, rawMessage,
                    symptom, report, knowledge, explainability, safety,
                    retentionDays, aiConsentGranted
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

                Boolean llmUsedOverride = null;
                String modelOverride = null;
                String content = report.summary() + " " + stringValue(output.get("disclaimer"), CLINICAL_DISCLAIMER);

                // When the user explicitly consents and asks a specific question about an extracted report/value,
                // generate a cautious, strictly grounded AI explanation while preserving original values verbatim.
                if (found && aiConsentGranted && aiGatewayService.isConfigured() && shouldEnrichReportQuestion(rawMessage, output)) {
                    AiSynthesisResult ai = synthesizeGroundedReportResponse(
                            userId, actorEmail, actorRole, rawMessage, null, output);
                    if (ai != null) {
                        output.put("summary", ai.summary());
                        output.put("aiInterpretation", ai.summary());
                        output.put("aiUsed", true);
                        if (!ai.nextSteps().isEmpty()) {
                            nextSteps = ai.nextSteps();
                            output.put("nextSteps", nextSteps);
                        }
                        if (!ai.questionsForDoctor().isEmpty()) {
                            questions = ai.questionsForDoctor();
                            output.put("recommendedQuestionsForDoctor", questions);
                            output.put("questionsForDoctor", questions);
                        }
                        content = ai.summary() + " " + stringValue(output.get("disclaimer"), CLINICAL_DISCLAIMER);
                        llmUsedOverride = true;
                        modelOverride = ai.model();
                    }
                }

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
                        safety == null ? List.of() : safety.safetyFlags(),
                        llmUsedOverride,
                        modelOverride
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

        AssistantRoutingPolicy.IntentSignals intents = routingPolicy.detectIntents(rawMessage, null, conversationContext);
        if (intents.greetingIntent()) {
            return planGreetingResponse(rawMessage, retentionDays, aiConsentGranted, safety);
        }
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
        String failureCode = stringValue(output.get("failureCode"), "AI_UNAVAILABLE");
        log.warn("Returning AI_UNAVAILABLE fallback (agent={}, failureCode={}, consentGranted={}).",
                failedAgent.agentType(), failureCode, aiConsentGranted);
        output.put("responseType", "AI_UNAVAILABLE");
        output.put("failureCode", failureCode);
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
                failureCode,
                List.of("Try again later, or seek care from a licensed clinician if your concern is urgent."),
                combinedLimitations(failedAgent, NO_EMERGENCY_DISCLOSURE),
                List.of(),
                List.of(),
                null,
                CLINICAL_DISCLAIMER,
                safetyFlags(results)
        );
    }

    private AssistantDtos.AssistantResponse cancelledResponse(
            String conversationId,
            AssistantRun run,
            AssistantRoutingDecision decision,
            List<AssistantAgentResult> results,
            boolean aiConsentGranted
    ) {
        String message = "This assistant run was cancelled before completion.";
        Map<String, Object> output = new LinkedHashMap<>();
        output.put("responseType", "CANCELLED");
        output.put("urgencyLevel", "ROUTINE_CARE");
        output.put("emergencyAlertTriggered", false);
        output.put("aiUsed", false);
        output.put("summary", message);
        output.put("disclaimer", CLINICAL_DISCLAIMER);
        return new AssistantDtos.AssistantResponse(
                conversationId,
                run.getId(),
                run.getStatus().name(),
                null,
                "CANCELLED",
                "ROUTINE_CARE",
                false,
                aiConsentGranted,
                false,
                null,
                decision.selectedAgents().stream().map(Enum::name).toList(),
                results.stream().map(result -> result.agentType().name()).toList(),
                decision.reasons(),
                message,
                List.of(),
                List.of(NO_EMERGENCY_DISCLOSURE),
                List.of(),
                List.of(),
                List.of(),
                null,
                output,
                CLINICAL_DISCLAIMER,
                featureGate.retentionDays(),
                run.getCompletedAt() == null ? Instant.now() : run.getCompletedAt()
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

    private ResponsePlan planGreetingResponse(
            String rawMessage,
            int retentionDays,
            boolean aiConsentGranted,
            AssistantAgentResult safety
    ) {
        String lower = rawMessage == null ? "" : rawMessage.toLowerCase(Locale.ROOT);
        String summary;
        if (lower.contains("thank")) {
            summary = "You're welcome! I'm here whenever you want to describe symptoms, review a medical report PDF, or ask a general health question.";
        } else if (lower.contains("bye") || lower.contains("see you")) {
            summary = "Take care! Remember to reach out to a licensed clinician if you have ongoing concerns, or local emergency services for urgent symptoms.";
        } else {
            summary = "Hello! I'm your MediBridge Health Assistant. You can describe how you're feeling, ask general health questions, or attach a medical report PDF right here — I'll automatically coordinate the right analysis for you.";
        }
        List<String> nextSteps = List.of(
                "Describe any symptoms you're experiencing (e.g., headache, fever, fatigue).",
                "Attach a medical lab report PDF using the paperclip button to review extracted values.",
                "Ask a general health question about prevention, nutrition, or conditions."
        );
        Map<String, Object> output = new LinkedHashMap<>();
        output.put("responseType", "GREETING");
        output.put("urgencyLevel", "ROUTINE_CARE");
        output.put("emergencyAlertTriggered", false);
        output.put("aiUsed", false);
        output.put("summary", summary);
        output.put("keyPoints", List.of());
        output.put("nextSteps", nextSteps);
        output.put("limitations", List.of(NO_EMERGENCY_DISCLOSURE));
        output.put("disclaimer", CLINICAL_DISCLAIMER);
        output.put("retentionDays", retentionDays);
        output.put("retentionNote", retentionNote(retentionDays));
        output.put("localScreening", screeningDisclosure(aiConsentGranted));
        return new ResponsePlan(
                "GREETING",
                "ROUTINE_CARE",
                false,
                summary,
                output,
                AssistantRunStatus.COMPLETED,
                null,
                nextSteps,
                List.of(NO_EMERGENCY_DISCLOSURE),
                List.of(),
                List.of(),
                null,
                CLINICAL_DISCLAIMER,
                safety == null ? List.of() : safety.safetyFlags()
        );
    }

    private ResponsePlan planCombinedResponse(
            String userId,
            String actorEmail,
            String actorRole,
            String rawMessage,
            AssistantAgentResult symptom,
            AssistantAgentResult report,
            AssistantAgentResult knowledge,
            AssistantAgentResult explainability,
            AssistantAgentResult safety,
            int retentionDays,
            boolean aiConsentGranted
    ) {
        Map<String, Object> reportOut = report.structuredOutput();
        Map<String, Object> symptomOut = symptom.structuredOutput();
        boolean reportFound = Boolean.TRUE.equals(reportOut.get("reportFound"));
        boolean symptomSucceeded = symptom.status() == AssistantAgentResultStatus.SUCCEEDED;
        boolean symptomBlocked = symptom.status() == AssistantAgentResultStatus.BLOCKED;

        Map<String, Object> output = new LinkedHashMap<>();
        // Preserve full grounded report fields so original values, units, ranges, and dates are never lost.
        output.putAll(reportOut);
        output.put("responseType", "COMBINED_ANALYSIS");
        output.put("reportFound", reportFound);
        output.put("symptomStatus", symptom.status().name());
        output.put("symptomSummary", symptom.summary());
        if (symptomOut.containsKey("missingFields")) {
            output.put("missingFields", symptomOut.get("missingFields"));
        }
        if (symptomOut.containsKey("consentRequired")) {
            output.put("consentRequired", symptomOut.get("consentRequired"));
        }
        if (symptomOut.containsKey("sessionId")) {
            output.put("sessionId", symptomOut.get("sessionId"));
        }
        output.put("emergencyAlertTriggered", false);
        String urgency = symptomSucceeded
                ? stringValue(symptomOut.get("urgencyLevel"), "ROUTINE_CARE")
                : "ROUTINE_CARE";
        output.put("urgencyLevel", urgency);
        output.put("disclaimer", CLINICAL_DISCLAIMER);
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

        // Merge key points, limitations, next steps, questions, and specialties from both agents.
        LinkedHashSet<String> keyPoints = new LinkedHashSet<>();
        if (reportFound) {
            keyPoints.addAll(buildReportKeyPoints(reportOut));
        }
        if (symptomSucceeded) {
            keyPoints.addAll(stringList(symptomOut.get("keyPoints")));
        }

        LinkedHashSet<String> limitations = new LinkedHashSet<>();
        limitations.addAll(report.limitations());
        limitations.addAll(symptom.limitations());
        if (knowledge != null) limitations.addAll(knowledge.limitations());
        if (explainability != null) limitations.addAll(explainability.limitations());
        limitations.add(NO_EMERGENCY_DISCLOSURE);

        LinkedHashSet<String> nextSteps = new LinkedHashSet<>();
        if (symptomSucceeded) {
            nextSteps.addAll(stringList(symptomOut.get("nextSteps")));
        } else if (symptomBlocked && symptomOut.containsKey("missingFields")) {
            nextSteps.add("To complete symptom evaluation alongside your report, share how long the symptoms lasted, how severe they feel (mild/moderate/severe), your age, and confirm whether any emergency warning signs are present.");
        }
        nextSteps.addAll(stringList(reportOut.get("nextSteps")));
        if (reportFound) {
            nextSteps.add("Review both your reported symptoms and the original extracted report values with a licensed clinician.");
        }

        LinkedHashSet<String> questions = new LinkedHashSet<>();
        questions.addAll(stringList(reportOut.get("recommendedQuestionsForDoctor")));
        questions.addAll(stringList(symptomOut.get("questionsForDoctor")));

        LinkedHashSet<String> specialties = new LinkedHashSet<>(stringList(symptomOut.get("recommendedSpecialties")));
        if (specialties.isEmpty()) {
            specialties.add("Primary Care");
        }

        // Build unified narrative; enrich via AI synthesis ONLY when explicitly consented and report is available.
        String unifiedSummary = buildDeterministicCombinedSummary(symptom, report, reportFound, symptomSucceeded);
        boolean aiUsed = symptom.model() != null;
        String model = symptom.model();

        if (reportFound && aiConsentGranted && aiGatewayService.isConfigured()) {
            AiSynthesisResult ai = synthesizeGroundedReportResponse(
                    userId, actorEmail, actorRole, rawMessage, symptom.summary(), reportOut);
            if (ai != null) {
                unifiedSummary = ai.summary();
                output.put("aiInterpretation", ai.summary());
                aiUsed = true;
                model = ai.model();
                if (!ai.nextSteps().isEmpty()) {
                    nextSteps.addAll(ai.nextSteps());
                }
                if (!ai.questionsForDoctor().isEmpty()) {
                    questions.addAll(ai.questionsForDoctor());
                }
            }
        }

        output.put("summary", unifiedSummary);
        output.put("aiUsed", aiUsed);
        output.put("keyPoints", List.copyOf(keyPoints));
        output.put("limitations", List.copyOf(limitations));
        output.put("nextSteps", List.copyOf(nextSteps));
        output.put("questionsForDoctor", List.copyOf(questions));
        output.put("recommendedSpecialties", List.copyOf(specialties));

        AssistantRunStatus runStatus = (reportFound || symptomSucceeded)
                ? AssistantRunStatus.COMPLETED
                : AssistantRunStatus.BLOCKED;
        String errorCode = runStatus == AssistantRunStatus.COMPLETED ? null : "CLARIFICATION_REQUIRED";
        String content = unifiedSummary + " " + CLINICAL_DISCLAIMER;

        List<String> combinedSafetyFlags = new ArrayList<>();
        if (safety != null) combinedSafetyFlags.addAll(safety.safetyFlags());
        combinedSafetyFlags.addAll(report.safetyFlags());
        combinedSafetyFlags.addAll(symptom.safetyFlags());

        return new ResponsePlan(
                "COMBINED_ANALYSIS",
                urgency,
                false,
                content,
                output,
                runStatus,
                errorCode,
                List.copyOf(nextSteps),
                List.copyOf(limitations),
                List.copyOf(questions),
                List.copyOf(specialties),
                null,
                CLINICAL_DISCLAIMER,
                combinedSafetyFlags,
                aiUsed,
                model
        );
    }

    private String buildDeterministicCombinedSummary(
            AssistantAgentResult symptom,
            AssistantAgentResult report,
            boolean reportFound,
            boolean symptomSucceeded
    ) {
        StringBuilder sb = new StringBuilder();
        sb.append("I reviewed both your symptom concern and your medical report together.\n\n");
        sb.append("Report findings: ");
        if (reportFound) {
            sb.append(report.summary());
        } else {
            sb.append("No matching uploaded report was found in your account. Attach a PDF report in this chat to correlate lab values with your symptoms.");
        }
        sb.append("\n\nSymptom review: ");
        if (symptomSucceeded) {
            sb.append(symptom.summary());
        } else {
            sb.append(symptom.summary());
        }
        return sb.toString();
    }

    private boolean shouldEnrichReportQuestion(String rawMessage, Map<String, Object> reportOutput) {
        if (rawMessage == null || rawMessage.isBlank()) {
            return false;
        }
        if (reportOutput.containsKey("focusedMetrics")) {
            return true;
        }
        String lower = rawMessage.toLowerCase(Locale.ROOT);
        return lower.contains("what does") || lower.contains("mean") || lower.contains("abnormal")
                || lower.contains("explain") || lower.contains("why") || lower.contains("concern")
                || lower.contains("high") || lower.contains("low");
    }

    private AiSynthesisResult synthesizeGroundedReportResponse(
            String userId,
            String actorEmail,
            String actorRole,
            String rawMessage,
            String symptomSummary,
            Map<String, Object> reportOutput
    ) {
        try {
            String sanitizedMessage = aiInputSecurityService.screenUserText(
                    "Assistant message",
                    rawMessage,
                    20000,
                    true,
                    "ASSISTANT_MESSAGE",
                    userId,
                    actorEmail,
                    actorRole,
                    "ASSISTANT_CONVERSATION"
            ).getSanitizedInput();

            StringBuilder data = new StringBuilder();
            data.append("User question: ").append(sanitizedMessage).append("\n");
            if (symptomSummary != null && !symptomSummary.isBlank()) {
                data.append("Symptom agent output: ").append(symptomSummary).append("\n");
            }
            data.append("Report file: ").append(reportOutput.getOrDefault("fileName", "unknown")).append("\n");
            if (reportOutput.get("reportDate") != null) {
                data.append("Report date: ").append(reportOutput.get("reportDate")).append("\n");
            }
            if (reportOutput.get("labOrFacilityName") != null) {
                data.append("Facility: ").append(reportOutput.get("labOrFacilityName")).append("\n");
            }
            data.append("Extracted metrics (SOURCE OF TRUTH — preserve exact values, units, and reference ranges; do NOT invent any value):\n");
            Object metrics = reportOutput.get("extractedMetrics");
            if (metrics instanceof List<?> list && !list.isEmpty()) {
                int count = 0;
                for (Object item : list) {
                    if (item instanceof Map<?, ?> m && count < 40) {
                        data.append("- ").append(m.get("parameterName"))
                                .append(": ").append(m.get("value"))
                                .append(" ").append(m.get("unit") == null ? "" : m.get("unit"))
                                .append(" (ref: ").append(m.get("referenceRange") == null ? "N/A" : m.get("referenceRange"))
                                .append(", flag: ").append(m.get("flag") == null ? "UNCLEAR" : m.get("flag"))
                                .append(")\n");
                        count++;
                    }
                }
            } else {
                data.append("- none extracted\n");
            }

            String system = """
                    You are MediBridge Health Assistant synthesizing symptom context and extracted medical report findings.
                    HARD RULES:
                    - Do NOT diagnose diseases or prescribe medicines/doses.
                    - Do NOT invent or alter any lab value, unit, reference range, or report date.
                    - Clearly distinguish extracted report values from your general interpretation.
                    - Be cautious and advise discussing results with a licensed clinician.
                    - Return ONLY a JSON object (no markdown fences):
                    {
                      "summary": "clear unified patient-friendly explanation connecting the findings",
                      "nextSteps": ["2-5 practical non-prescriptive next steps"],
                      "questionsForDoctor": ["2-4 helpful questions for a clinician"]
                    }
                    """;

            AiProvider.AiProviderResponse response = aiGatewayService.complete(
                    userId,
                    List.of(
                            new AiProvider.AiMessage("system", system),
                            new AiProvider.AiMessage("user", data.toString())
                    ),
                    "ASSISTANT_SYNTHESIS"
            );
            JsonNode node = aiOutputValidator.parseAndValidateJsonObject(response.content(), List.of("summary"));
            String summary = aiOutputValidator.safeText(node, "summary", 2500, "");
            if (summary.isBlank()) {
                return null;
            }
            List<String> nextSteps = aiOutputValidator.safeStringList(node, "nextSteps", 6, 300);
            List<String> questions = aiOutputValidator.safeStringList(node, "questionsForDoctor", 6, 300);
            String model = response.model() == null || response.model().isBlank()
                    ? aiGatewayService.configuredModel()
                    : response.model();
            return new AiSynthesisResult(summary, nextSteps, questions, model);
        } catch (BadRequestException ex) {
            throw ex;
        } catch (RuntimeException ex) {
            log.warn("Unified AI synthesis unavailable; falling back to deterministic combined response ({}).",
                    ex.getClass().getSimpleName());
            return null;
        }
    }

    private ResponsePlan enrichWithResearchAiIfEligible(
            String runId,
            String userId,
            String actorEmail,
            String actorRole,
            String rawMessage,
            AssistantDtos.SymptomContext symptomContext,
            EmergencyScreeningRules.ScreeningResult screening,
            boolean aiConsentGranted,
            ResponsePlan plan
    ) {
        // Hard gates: feature flags, explicit consent, deterministic emergency precedence, and eligible response types.
        if (researchAiClient == null || !featureGate.isResearchAiEnabled()) {
            return plan;
        }
        if (screening.emergencyTriggered() || !aiConsentGranted) {
            return plan;
        }
        if (executionTracker.isCancelled(runId)) {
            return plan;
        }
        if (!isResearchAiEligibleResponseType(plan.responseType())) {
            return plan;
        }

        // Screen user input through AiInputSecurityService before any external Python call.
        final String sanitizedMessage;
        try {
            sanitizedMessage = aiInputSecurityService.screenUserText(
                    "Assistant message",
                    rawMessage,
                    featureGate.maxMessageChars(),
                    true,
                    "ASSISTANT_MESSAGE",
                    userId,
                    actorEmail,
                    actorRole,
                    "ASSISTANT_CONVERSATION"
            ).getSanitizedInput();
        } catch (BadRequestException ex) {
            Map<String, Object> output = new LinkedHashMap<>(plan.structuredOutput());
            output.put("researchAiUsed", false);
            output.put("researchAiStatus", "INPUT_REJECTED");
            return withUpdatedPlan(plan, output, plan.limitations());
        }

        if (sanitizedMessage == null || sanitizedMessage.isBlank()) {
            return plan;
        }

        Map<String, Object> deidentifiedContext = buildDeidentifiedResearchContext(
                symptomContext, userId, actorEmail, actorRole);

        long startNanos = System.nanoTime();
        executionTracker.markRunning(runId, AssistantAgentType.KNOWLEDGE_RETRIEVAL, 4, null);
        try {
            ResearchAiDtos.AnalyzeResponse aiResponse = researchAiClient.analyze(
                    new ResearchAiDtos.AnalyzeRequest(sanitizedMessage, true, deidentifiedContext, null)
            );
            String validatedAnswer = validateResearchAiAnswer(aiResponse.answer());
            if (validatedAnswer == null) {
                Map<String, Object> output = new LinkedHashMap<>(plan.structuredOutput());
                output.put("researchAiUsed", false);
                output.put("researchAiStatus", "VALIDATION_FAILED");
                List<String> updatedLimitations = appendLimitation(
                        plan.limitations(),
                        "Supplemental research AI output failed safety validation and was omitted.");
                long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
                executionTracker.markFinished(runId, new AssistantAgentResult(
                        AssistantAgentType.KNOWLEDGE_RETRIEVAL,
                        AssistantAgentResultStatus.FAILED,
                        "Research AI output failed safety validation.",
                        Map.of("researchAiStatus", "VALIDATION_FAILED"),
                        List.of("Research AI output was omitted after failing validation."),
                        List.of(),
                        latencyMs,
                        "VALIDATION_FAILED"
                ));
                return withUpdatedPlan(plan, output, updatedLimitations);
            }

            Map<String, Object> output = new LinkedHashMap<>(plan.structuredOutput());
            output.put("researchAiUsed", true);
            output.put("researchAiStatus", "SUCCEEDED");
            output.put("researchAiAnswer", validatedAnswer);

            List<Map<String, Object>> mappedCitations = mapCitations(aiResponse.citations());
            output.put("citations", mappedCitations);
            output.put("knowledgeSources", mergeKnowledgeSources(output.get("knowledgeSources"), mappedCitations));
            output.put("evidence", aiResponse.evidence());
            output.put("evidenceBySource", aiResponse.evidenceBySource());
            output.put("retrievalStatus", aiResponse.retrievalStatus());
            output.put("externalEvidenceStatus", aiResponse.externalEvidenceStatus());
            output.put("sourceStatuses", mapSourceStatuses(aiResponse.sourceStatuses()));
            output.put("iterationsCompleted", aiResponse.iterationsCompleted());
            output.put("duplicateCount", aiResponse.duplicateCount());
            output.put("stoppingReason", aiResponse.stoppingReason());
            output.put("retrievalMetadata", aiResponse.retrievalMetadata());
            if (aiResponse.disclaimer() != null && !aiResponse.disclaimer().isBlank()) {
                output.put("researchDisclaimer", aiResponse.disclaimer());
            }

            List<String> updatedLimitations = appendLimitation(
                    plan.limitations(),
                    "Research evidence sources distinguish PubMed records (not automatically assumed peer-reviewed), local documents, and unverified web search results.");

            long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
            executionTracker.markFinished(runId, new AssistantAgentResult(
                    AssistantAgentType.KNOWLEDGE_RETRIEVAL,
                    AssistantAgentResultStatus.SUCCEEDED,
                    "Retrieved biomedical research evidence via internal research AI pipeline.",
                    Map.of(
                            "researchAiUsed", true,
                            "citationCount", mappedCitations.size(),
                            "retrievalStatus", stringValue(aiResponse.retrievalStatus(), "unknown"),
                            "externalEvidenceStatus", stringValue(aiResponse.externalEvidenceStatus(), "unknown")
                    ),
                    List.of("Evidence is informational only and not clinically validated."),
                    List.of(),
                    latencyMs,
                    null
            ));

            return withUpdatedPlan(plan, output, updatedLimitations);
        } catch (ServiceUnavailableException | UnauthorizedAccessException | BadRequestException ex) {
            log.warn("Research AI enrichment unavailable ({}).", ex.getClass().getSimpleName());
            return researchAiUnavailableFallback(plan, runId, startNanos, "UNAVAILABLE");
        } catch (RuntimeException ex) {
            log.warn("Research AI enrichment failed ({}).", ex.getClass().getSimpleName());
            return researchAiUnavailableFallback(plan, runId, startNanos, "UNAVAILABLE");
        }
    }

    private ResponsePlan researchAiUnavailableFallback(
            ResponsePlan plan,
            String runId,
            long startNanos,
            String status
    ) {
        Map<String, Object> output = new LinkedHashMap<>(plan.structuredOutput());
        output.put("researchAiUsed", false);
        output.put("researchAiStatus", status);
        List<String> updatedLimitations = appendLimitation(
                plan.limitations(),
                "Supplemental biomedical research retrieval was temporarily unavailable for this request.");
        long latencyMs = Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
        executionTracker.markFinished(runId, new AssistantAgentResult(
                AssistantAgentType.KNOWLEDGE_RETRIEVAL,
                AssistantAgentResultStatus.FAILED,
                "Research AI retrieval was unavailable; existing fallback preserved.",
                Map.of("researchAiStatus", status),
                List.of("Research AI retrieval was unavailable."),
                List.of(),
                latencyMs,
                "RESEARCH_AI_UNAVAILABLE"
        ));
        return withUpdatedPlan(plan, output, updatedLimitations);
    }

    private boolean isResearchAiEligibleResponseType(String responseType) {
        if (responseType == null) {
            return false;
        }
        return switch (responseType) {
            case "SYMPTOM_ASSESSMENT", "GENERAL_GUIDANCE", "REPORT_ANALYSIS", "COMBINED_ANALYSIS", "AI_UNAVAILABLE" -> true;
            default -> false;
        };
    }

    private Map<String, Object> buildDeidentifiedResearchContext(
            AssistantDtos.SymptomContext symptomContext,
            String userId,
            String actorEmail,
            String actorRole
    ) {
        if (symptomContext == null) {
            return Map.of();
        }
        Map<String, Object> ctx = new LinkedHashMap<>();
        putSanitizedField(ctx, "primarySymptoms", symptomContext.primarySymptoms(), 4000, userId, actorEmail, actorRole);
        putSanitizedField(ctx, "duration", symptomContext.duration(), 120, userId, actorEmail, actorRole);
        putSanitizedField(ctx, "severity", symptomContext.severity(), 24, userId, actorEmail, actorRole);
        if (symptomContext.age() != null && symptomContext.age() >= 0 && symptomContext.age() <= 130) {
            ctx.put("age", symptomContext.age());
        }
        putSanitizedField(ctx, "biologicalSex", symptomContext.biologicalSex(), 40, userId, actorEmail, actorRole);
        putSanitizedField(ctx, "existingConditions", symptomContext.existingConditions(), 1000, userId, actorEmail, actorRole);
        putSanitizedField(ctx, "currentMedications", symptomContext.currentMedications(), 1000, userId, actorEmail, actorRole);
        putSanitizedField(ctx, "allergies", symptomContext.allergies(), 500, userId, actorEmail, actorRole);
        return ctx;
    }

    private void putSanitizedField(
            Map<String, Object> target,
            String key,
            String value,
            int maxLen,
            String userId,
            String actorEmail,
            String actorRole
    ) {
        if (value == null || value.isBlank()) {
            return;
        }
        try {
            String sanitized = aiInputSecurityService.screenUserText(
                    key,
                    value,
                    maxLen,
                    false,
                    "ASSISTANT_CONTEXT",
                    userId,
                    actorEmail,
                    actorRole,
                    "ASSISTANT_CONVERSATION"
            ).getSanitizedInput();
            if (sanitized != null && !sanitized.isBlank()) {
                target.put(key, sanitized);
            }
        } catch (BadRequestException ignored) {
            // Omit any suspicious free-text field rather than forwarding unsafe content.
        }
    }

    private String validateResearchAiAnswer(String rawAnswer) {
        if (rawAnswer == null || rawAnswer.isBlank()) {
            return null;
        }
        try {
            String wrapped = jsonHelper.toJson(Map.of("answer", rawAnswer));
            JsonNode validated = aiOutputValidator.parseAndValidateJsonObject(wrapped, List.of("answer"));
            String safe = aiOutputValidator.safeText(validated, "answer", 8000, "");
            return safe.isBlank() ? null : safe;
        } catch (RuntimeException ex) {
            return null;
        }
    }

    private List<Map<String, Object>> mapCitations(List<ResearchAiDtos.Citation> citations) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (citations == null) {
            return out;
        }
        for (ResearchAiDtos.Citation c : citations) {
            if (c == null) {
                continue;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("evidenceId", c.evidenceId());
            item.put("sourceType", c.sourceType());
            item.put("sourceName", c.sourceName());
            item.put("title", c.title());
            item.put("pmid", c.pmid());
            item.put("doi", c.doi());
            item.put("url", c.url());
            item.put("documentName", c.documentName());
            item.put("pageNumber", c.pageNumber());
            item.put("publicationDate", c.publicationDate());
            item.put("journal", c.journal());
            // Never coerce null/unknown peer-review status to true.
            item.put("peerReviewed", c.peerReviewed());
            // Never mark evidence clinically validated unless source explicitly reported true.
            item.put("clinicallyValidated", Boolean.TRUE.equals(c.clinicallyValidated()));
            out.add(item);
        }
        return out;
    }

    private List<Map<String, Object>> mapSourceStatuses(List<ResearchAiDtos.SourceStatus> statuses) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (statuses == null) {
            return out;
        }
        for (ResearchAiDtos.SourceStatus s : statuses) {
            if (s == null) {
                continue;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("source", s.source());
            item.put("status", s.status());
            item.put("retrievedCount", s.retrievedCount());
            item.put("addedCount", s.addedCount());
            item.put("errorCode", s.errorCode());
            item.put("errorMessage", s.errorMessage());
            out.add(item);
        }
        return out;
    }

    private List<Map<String, Object>> mergeKnowledgeSources(
            Object existingSources,
            List<Map<String, Object>> citations
    ) {
        List<Map<String, Object>> merged = new ArrayList<>();
        Set<String> seenUrls = new LinkedHashSet<>();

        if (existingSources instanceof List<?> list) {
            for (Object raw : list) {
                if (raw instanceof Map<?, ?> m) {
                    Object urlObj = m.get("url");
                    String url = urlObj == null ? "" : String.valueOf(urlObj).trim();
                    if (!url.isEmpty() && seenUrls.add(url)) {
                        Map<String, Object> copy = new LinkedHashMap<>();
                        Object nameObj = m.get("name");
                        copy.put("name", nameObj == null ? "Reference" : String.valueOf(nameObj));
                        copy.put("url", url);
                        if (m.get("publisher") != null) {
                            copy.put("publisher", String.valueOf(m.get("publisher")));
                        }
                        merged.add(copy);
                    }
                }
            }
        }

        for (Map<String, Object> citation : citations) {
            Object urlObj = citation.get("url");
            String url = urlObj == null ? "" : String.valueOf(urlObj).trim();
            if (url.isEmpty() || !seenUrls.add(url)) {
                continue;
            }
            Map<String, Object> entry = new LinkedHashMap<>();
            String title = stringValue(citation.get("title"), stringValue(citation.get("sourceName"), "Evidence source"));
            entry.put("name", title);
            entry.put("url", url);
            String sourceType = stringValue(citation.get("sourceType"), "unknown");
            String publisher = switch (sourceType) {
                case "pubmed" -> "PubMed / NCBI";
                case "qdrant" -> "MediBridge Local Corpus";
                case "web_search" -> "Web Search (Unverified)";
                default -> stringValue(citation.get("sourceName"), "External Source");
            };
            entry.put("publisher", publisher);
            merged.add(entry);
        }
        return merged;
    }

    private List<String> appendLimitation(List<String> existing, String note) {
        List<String> updated = existing == null ? new ArrayList<>() : new ArrayList<>(existing);
        if (note != null && !note.isBlank() && !updated.contains(note)) {
            updated.add(note);
        }
        return updated;
    }

    private ResponsePlan withUpdatedPlan(
            ResponsePlan plan,
            Map<String, Object> updatedOutput,
            List<String> updatedLimitations
    ) {
        Map<String, Object> syncedOutput = new LinkedHashMap<>(updatedOutput);
        if (updatedLimitations != null) {
            syncedOutput.put("limitations", updatedLimitations);
        }
        return new ResponsePlan(
                plan.responseType(),
                plan.urgencyLevel(),
                plan.emergencyAlertTriggered(),
                plan.content(),
                syncedOutput,
                plan.runStatus(),
                plan.errorCode(),
                plan.nextSteps(),
                updatedLimitations,
                plan.questionsForDoctor(),
                plan.recommendedSpecialties(),
                plan.emergencyGuidance(),
                plan.disclaimer(),
                plan.safetyFlags(),
                plan.llmUsedOverride(),
                plan.modelOverride()
        );
    }

    private record AiSynthesisResult(
            String summary,
            List<String> nextSteps,
            List<String> questionsForDoctor,
            String model
    ) {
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
            List<String> safetyFlags,
            Boolean llmUsedOverride,
            String modelOverride
    ) {
        private ResponsePlan(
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
            this(responseType, urgencyLevel, emergencyAlertTriggered, content, structuredOutput, runStatus,
                    errorCode, nextSteps, limitations, questionsForDoctor, recommendedSpecialties,
                    emergencyGuidance, disclaimer, safetyFlags, null, null);
        }
    }
}
