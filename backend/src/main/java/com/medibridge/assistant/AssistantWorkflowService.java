package com.medibridge.assistant;

import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.assistant.conversation.AssistantMessage;
import com.medibridge.assistant.run.AssistantExecutionTracker;
import com.medibridge.assistant.run.AssistantRun;
import com.medibridge.assistant.run.AssistantRunStatus;
import com.medibridge.config.JsonHelper;
import com.medibridge.exception.ResourceNotFoundException;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Builds a patient-facing, execution-truthful workflow view for one assistant run and streams
 * live transitions via Server-Sent Events (SSE).
 *
 * <p>Live in-flight runs are read from {@link AssistantExecutionTracker}; completed runs are
 * reconstructed from the persisted {@link AssistantRun} execution ledger. The six displayed agents
 * are exactly the registered implementations; the unused RECOMMENDATION configuration is never
 * included.</p>
 */
@Service
public class AssistantWorkflowService {

    public static final String PARALLEL_SYMPTOM_AND_REPORT = "SYMPTOM_AND_REPORT";
    private static final long SSE_TIMEOUT_MS = 5 * 60 * 1000L;

    private static final List<CatalogEntry> CATALOG = List.of(
            new CatalogEntry(AssistantAgentType.SAFETY,
                    "Safety Agent",
                    "Runs local deterministic emergency warning-sign screening before any AI processing."),
            new CatalogEntry(AssistantAgentType.SYMPTOM_ANALYSIS,
                    "Symptom Analysis Agent",
                    "Reviews reported symptoms and structured symptom details."),
            new CatalogEntry(AssistantAgentType.REPORT_ANALYSIS,
                    "Report Analysis Agent",
                    "Grounds findings in extracted values from your uploaded medical reports."),
            new CatalogEntry(AssistantAgentType.KNOWLEDGE_RETRIEVAL,
                    "Knowledge Retrieval Agent",
                    "Retrieves curated, traceable medical information sources."),
            new CatalogEntry(AssistantAgentType.EXPLAINABILITY,
                    "Explainability Agent",
                    "Summarizes evidence, uncertainty, and limitations from prior agent results."),
            new CatalogEntry(AssistantAgentType.GENERAL_GUIDANCE,
                    "General Guidance Agent",
                    "Provides patient-friendly general health education.")
    );

    private final AssistantPersistenceService persistenceService;
    private final AssistantExecutionTracker executionTracker;
    private final AssistantFeatureGate featureGate;
    private final JsonHelper jsonHelper;

    public AssistantWorkflowService(
            AssistantPersistenceService persistenceService,
            AssistantExecutionTracker executionTracker,
            AssistantFeatureGate featureGate,
            JsonHelper jsonHelper
    ) {
        this.persistenceService = persistenceService;
        this.executionTracker = executionTracker;
        this.featureGate = featureGate;
        this.jsonHelper = jsonHelper;
    }

    public AssistantDtos.WorkflowSnapshot getWorkflowForRun(String userId, String runId) {
        featureGate.assertEnabled();
        AssistantRun run = persistenceService.getRun(userId, runId);
        return buildSnapshot(userId, run);
    }

    public AssistantDtos.WorkflowSnapshot getWorkflowForConversation(String userId, String conversationId) {
        featureGate.assertEnabled();
        AssistantRun run = persistenceService.getLatestRunForConversation(userId, conversationId);
        if (run == null) {
            return emptySnapshot(conversationId);
        }
        return buildSnapshot(userId, run);
    }

    public AssistantDtos.WorkflowSnapshot cancelActiveRun(String userId, String conversationId) {
        featureGate.assertEnabled();
        AssistantRun run = persistenceService.getLatestRunForConversation(userId, conversationId);
        if (run == null) {
            return emptySnapshot(conversationId);
        }
        return cancelRunInternal(userId, run);
    }

    public AssistantDtos.WorkflowSnapshot cancelRun(String userId, String runId) {
        featureGate.assertEnabled();
        AssistantRun run = persistenceService.getRun(userId, runId);
        return cancelRunInternal(userId, run);
    }

    public SseEmitter streamConversationWorkflow(String userId, String conversationId) {
        featureGate.assertEnabled();
        // Enforce patient ownership synchronously before opening the SSE response.
        persistenceService.getConversation(userId, conversationId);

        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        AtomicBoolean closed = new AtomicBoolean(false);
        AutoCloseable[] subscriptionRef = new AutoCloseable[1];

        Runnable cleanup = () -> {
            if (closed.compareAndSet(false, true) && subscriptionRef[0] != null) {
                try {
                    subscriptionRef[0].close();
                } catch (Exception ignored) {
                    // Best-effort unsubscribe
                }
            }
        };

        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            cleanup.run();
            emitter.complete();
        });
        emitter.onError(ex -> cleanup.run());

        subscriptionRef[0] = executionTracker.subscribe(conversationId, runId -> {
            if (closed.get()) {
                return;
            }
            try {
                AssistantDtos.WorkflowSnapshot snapshot = runId == null || runId.isBlank()
                        ? getWorkflowForConversation(userId, conversationId)
                        : getWorkflowForRun(userId, runId);
                sendEvent(emitter, snapshot);
            } catch (ResourceNotFoundException ex) {
                cleanup.run();
                emitter.complete();
            } catch (IOException | IllegalStateException ex) {
                cleanup.run();
            }
        });

        try {
            sendEvent(emitter, getWorkflowForConversation(userId, conversationId));
        } catch (IOException | IllegalStateException ex) {
            cleanup.run();
        }

        return emitter;
    }

    private AssistantDtos.WorkflowSnapshot cancelRunInternal(String userId, AssistantRun run) {
        if (run.getStatus() != null && run.getStatus().isTerminal()) {
            return buildSnapshot(userId, run);
        }
        executionTracker.markRunCancelled(run.getId());
        AssistantRun cancelled = persistenceService.cancelRun(userId, run.getId());
        return buildSnapshot(userId, cancelled);
    }

    private static void sendEvent(SseEmitter emitter, AssistantDtos.WorkflowSnapshot snapshot) throws IOException {
        synchronized (emitter) {
            emitter.send(SseEmitter.event()
                    .name("workflow")
                    .data(snapshot, MediaType.APPLICATION_JSON));
        }
    }

    private static AssistantDtos.WorkflowSnapshot emptySnapshot(String conversationId) {
        return new AssistantDtos.WorkflowSnapshot(
                conversationId,
                null,
                null,
                false,
                false,
                false,
                false,
                null,
                null,
                null,
                null,
                null,
                null,
                List.of(),
                List.of()
        );
    }

    private AssistantDtos.WorkflowSnapshot buildSnapshot(String userId, AssistantRun run) {
        List<String> selected = jsonHelper.toStringList(run.getSelectedAgentsJson());
        List<String> routingReasons = jsonHelper.toStringList(run.getRoutingReasonsJson());
        List<Map<String, Object>> ledger = jsonHelper.toList(
                run.getAgentResultsJson(), new com.fasterxml.jackson.core.type.TypeReference<>() {});
        Map<String, Map<String, Object>> ledgerByAgent = new LinkedHashMap<>();
        for (Map<String, Object> entry : ledger) {
            if (entry != null && entry.get("agent") instanceof String name) {
                ledgerByAgent.put(name, entry);
            }
        }

        AssistantExecutionTracker.LiveSnapshot live = executionTracker.snapshot(run.getId());
        AssistantRunStatus status = run.getStatus();
        boolean cancelledRun = status == AssistantRunStatus.CANCELLED || (live != null && live.cancelled());
        boolean terminal = (status != null && status.isTerminal()) || cancelledRun;
        boolean liveView = live != null && !terminal;
        Map<String, Object> responseOutput = loadResponseOutput(userId, run);

        String responseType = asString(responseOutput.get("responseType"));
        boolean emergency = "EMERGENCY_ESCALATION".equals(responseType)
                || Boolean.TRUE.equals(responseOutput.get("emergencyAlertTriggered"));
        String parallelGroup = resolveActualParallelGroup(emergency, live, ledgerByAgent);
        Map<String, Integer> stages = resolveStages(selected, parallelGroup);

        List<String> explainabilityEvidence = safeEvidence(responseOutput);
        List<String> uncertainties = safeStringList(
                nestedMap(responseOutput.get("explainability")).get("uncertainties"));
        List<String> knowledgeEvidence = sourceNames(responseOutput.get("knowledgeSources"));

        List<AssistantDtos.AgentExecution> agents = new ArrayList<>();
        for (CatalogEntry entry : CATALOG) {
            String name = entry.type().name();
            boolean isSelected = selected.contains(name);
            AssistantExecutionTracker.AgentSnapshot liveAgent =
                    live == null ? null : live.agents().get(entry.type());
            Map<String, Object> ledgerAgent = ledgerByAgent.get(name);

            String agentStatus = resolveStatus(
                    isSelected, terminal, cancelledRun, live == null, liveAgent, ledgerAgent);
            int stage = liveAgent != null && liveAgent.stage() > 0
                    ? liveAgent.stage()
                    : ledgerStage(ledgerAgent, stages.getOrDefault(name, -1));
            String agentParallelGroup = resolveAgentParallelGroup(
                    name, parallelGroup, liveAgent, ledgerAgent);

            String summary = firstNonBlank(
                    liveAgent == null ? null : liveAgent.summary(),
                    asString(ledgerAgent == null ? null : ledgerAgent.get("summary")));
            List<String> limitations = liveAgent != null && !liveAgent.limitations().isEmpty()
                    ? liveAgent.limitations()
                    : safeStringList(ledgerAgent == null ? null : ledgerAgent.get("limitations"));
            List<String> safetyFlags = liveAgent != null && !liveAgent.safetyFlags().isEmpty()
                    ? liveAgent.safetyFlags()
                    : safeStringList(ledgerAgent == null ? null : ledgerAgent.get("safetyFlags"));

            Long durationMs = null;
            if (ledgerAgent != null && ledgerAgent.get("latencyMs") instanceof Number number) {
                durationMs = Math.max(0L, number.longValue());
            } else if (liveAgent != null && liveAgent.durationMs() != null) {
                durationMs = liveAgent.durationMs();
            }

            String startedAt = liveAgent != null && liveAgent.startedAt() != null
                    ? iso(liveAgent.startedAt())
                    : asString(ledgerAgent == null ? null : ledgerAgent.get("startedAt"));
            String completedAt = liveAgent != null && liveAgent.completedAt() != null
                    ? iso(liveAgent.completedAt())
                    : asString(ledgerAgent == null ? null : ledgerAgent.get("completedAt"));

            List<String> evidence = List.of();
            List<String> agentUncertainties = List.of();
            if ("EXPLAINABILITY".equals(name)) {
                evidence = explainabilityEvidence;
                agentUncertainties = uncertainties;
                if (limitations.isEmpty()) {
                    limitations = safeStringList(
                            nestedMap(responseOutput.get("explainability")).get("limitations"));
                }
            } else if ("KNOWLEDGE_RETRIEVAL".equals(name)) {
                evidence = knowledgeEvidence;
            }

            agents.add(new AssistantDtos.AgentExecution(
                    name,
                    entry.displayName(),
                    entry.description(),
                    agentStatus,
                    isSelected,
                    stage,
                    agentParallelGroup,
                    startedAt,
                    completedAt,
                    durationMs,
                    summary,
                    matchRoutingReason(name, routingReasons),
                    limitations,
                    safetyFlags,
                    evidence,
                    agentUncertainties
            ));
        }

        boolean detailsUnavailable = !cancelledRun && live == null && ledgerByAgent.isEmpty();
        String effectiveRunStatus = cancelledRun
                ? AssistantRunStatus.CANCELLED.name()
                : (status == null ? null : status.name());
        Instant effectiveStartedInstant = (live != null && live.startedAt() != null)
                ? live.startedAt()
                : run.getStartedAt();
        Instant effectiveCompletedInstant = (live != null && live.completedAt() != null)
                ? live.completedAt()
                : run.getCompletedAt();
        Long totalDurationMs = computeTotalDurationMs(
                terminal, effectiveStartedInstant, effectiveCompletedInstant, agents);
        String effectiveErrorCode = run.getErrorCode() != null
                ? run.getErrorCode()
                : (live != null ? live.errorCode() : null);

        return new AssistantDtos.WorkflowSnapshot(
                run.getConversationId(),
                run.getId(),
                effectiveRunStatus,
                true,
                liveView,
                detailsUnavailable,
                emergency,
                responseType,
                iso(effectiveStartedInstant),
                iso(effectiveCompletedInstant),
                totalDurationMs,
                effectiveErrorCode,
                parallelGroup,
                routingReasons,
                Collections.unmodifiableList(agents)
        );
    }

    private static Long computeTotalDurationMs(
            boolean terminal,
            Instant startedAt,
            Instant completedAt,
            List<AssistantDtos.AgentExecution> agents
    ) {
        if (!terminal) {
            return null;
        }
        Long runSpanMs = null;
        if (startedAt != null && completedAt != null) {
            long diff = Duration.between(startedAt, completedAt).toMillis();
            if (diff >= 0) {
                runSpanMs = diff;
            }
        }
        if (runSpanMs != null && runSpanMs > 0) {
            return runSpanMs;
        }
        // Fallback for legacy 1-second-truncated MySQL TIMESTAMP columns: compute wall-clock span
        // from millisecond-precision agent timestamps (never sum durations).
        Instant minAgentStart = null;
        Instant maxAgentEnd = null;
        for (AssistantDtos.AgentExecution agent : agents) {
            Instant aStart = parseInstant(agent.startedAt());
            Instant aEnd = parseInstant(agent.completedAt());
            if (aStart != null && (minAgentStart == null || aStart.isBefore(minAgentStart))) {
                minAgentStart = aStart;
            }
            if (aEnd != null && (maxAgentEnd == null || aEnd.isAfter(maxAgentEnd))) {
                maxAgentEnd = aEnd;
            }
        }
        if (minAgentStart != null && maxAgentEnd != null) {
            long agentWallClockMs = Duration.between(minAgentStart, maxAgentEnd).toMillis();
            if (agentWallClockMs > 0) {
                return agentWallClockMs;
            }
        }
        return runSpanMs;
    }

    private static Instant parseInstant(String iso) {
        if (iso == null || iso.isBlank()) {
            return null;
        }
        try {
            return Instant.parse(iso);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private Map<String, Object> loadResponseOutput(String userId, AssistantRun run) {
        if (run.getResponseMessageId() == null) {
            return Map.of();
        }
        for (AssistantMessage message : persistenceService.listMessages(userId, run.getConversationId())) {
            if (run.getResponseMessageId().equals(message.getId())) {
                return jsonHelper.toMap(message.getStructuredOutputJson());
            }
        }
        return Map.of();
    }

    private static String resolveActualParallelGroup(
            boolean emergency,
            AssistantExecutionTracker.LiveSnapshot live,
            Map<String, Map<String, Object>> ledgerByAgent
    ) {
        if (emergency) {
            return null;
        }
        AssistantExecutionTracker.AgentSnapshot liveSymptom =
                live == null ? null : live.agents().get(AssistantAgentType.SYMPTOM_ANALYSIS);
        AssistantExecutionTracker.AgentSnapshot liveReport =
                live == null ? null : live.agents().get(AssistantAgentType.REPORT_ANALYSIS);
        boolean liveParallel = liveSymptom != null && liveReport != null
                && PARALLEL_SYMPTOM_AND_REPORT.equals(liveSymptom.parallelGroup())
                && PARALLEL_SYMPTOM_AND_REPORT.equals(liveReport.parallelGroup());
        if (liveParallel) {
            return PARALLEL_SYMPTOM_AND_REPORT;
        }
        Map<String, Object> ledgerSymptom = ledgerByAgent.get(AssistantAgentType.SYMPTOM_ANALYSIS.name());
        Map<String, Object> ledgerReport = ledgerByAgent.get(AssistantAgentType.REPORT_ANALYSIS.name());
        if (ledgerSymptom != null && ledgerReport != null) {
            String symptomGroup = asString(ledgerSymptom.get("parallelGroup"));
            String reportGroup = asString(ledgerReport.get("parallelGroup"));
            if (PARALLEL_SYMPTOM_AND_REPORT.equals(symptomGroup)
                    && PARALLEL_SYMPTOM_AND_REPORT.equals(reportGroup)) {
                return PARALLEL_SYMPTOM_AND_REPORT;
            }
            // Compatibility for legacy rows persisted before parallelGroup was written to agent_results_json.
            if (symptomGroup == null && reportGroup == null) {
                return PARALLEL_SYMPTOM_AND_REPORT;
            }
        }
        return null;
    }

    private static Map<String, Integer> resolveStages(List<String> selected, String parallelGroup) {
        Map<String, Integer> stages = new LinkedHashMap<>();
        int stage = 0;
        for (String name : selected) {
            boolean isParallelMember = PARALLEL_SYMPTOM_AND_REPORT.equals(parallelGroup)
                    && ("SYMPTOM_ANALYSIS".equals(name) || "REPORT_ANALYSIS".equals(name));
            if (isParallelMember) {
                if (!stages.containsKey("SYMPTOM_ANALYSIS") && !stages.containsKey("REPORT_ANALYSIS")) {
                    stage++;
                }
                stages.put(name, stage);
                stages.put("SYMPTOM_ANALYSIS", stage);
                stages.put("REPORT_ANALYSIS", stage);
            } else {
                stage++;
                stages.put(name, stage);
            }
        }
        return stages;
    }

    private static int ledgerStage(Map<String, Object> ledgerAgent, int fallback) {
        if (ledgerAgent != null && ledgerAgent.get("stage") instanceof Number number && number.intValue() > 0) {
            return number.intValue();
        }
        return fallback;
    }

    private static String resolveAgentParallelGroup(
            String name,
            String parallelGroup,
            AssistantExecutionTracker.AgentSnapshot liveAgent,
            Map<String, Object> ledgerAgent
    ) {
        if (liveAgent != null && liveAgent.parallelGroup() != null) {
            return liveAgent.parallelGroup();
        }
        String ledgerGroup = asString(ledgerAgent == null ? null : ledgerAgent.get("parallelGroup"));
        if (ledgerGroup != null) {
            return ledgerGroup;
        }
        if (ledgerAgent != null
                && PARALLEL_SYMPTOM_AND_REPORT.equals(parallelGroup)
                && ("SYMPTOM_ANALYSIS".equals(name) || "REPORT_ANALYSIS".equals(name))) {
            return parallelGroup;
        }
        return null;
    }

    private static String resolveStatus(
            boolean selected,
            boolean terminal,
            boolean cancelledRun,
            boolean liveUnavailable,
            AssistantExecutionTracker.AgentSnapshot liveAgent,
            Map<String, Object> ledgerAgent
    ) {
        if (ledgerAgent != null && ledgerAgent.get("status") instanceof String ledgerStatus) {
            return switch (ledgerStatus) {
                case "SUCCEEDED" -> "COMPLETED";
                case "FAILED" -> "FAILED";
                case "BLOCKED" -> "BLOCKED";
                case "CANCELLED" -> "CANCELLED";
                case "SKIPPED" -> "SKIPPED";
                default -> "SKIPPED";
            };
        }
        if (liveAgent != null) {
            if (terminal) {
                if (cancelledRun && ("RUNNING".equals(liveAgent.status()) || "PENDING".equals(liveAgent.status()))) {
                    return "CANCELLED";
                }
                // A run ended before this agent finished: never leave it showing as running.
                return switch (liveAgent.status()) {
                    case "RUNNING" -> "FAILED";
                    case "PENDING" -> "SKIPPED";
                    default -> liveAgent.status();
                };
            }
            return liveAgent.status();
        }
        if (selected && cancelledRun) {
            return "CANCELLED";
        }
        if (selected && !terminal && !liveUnavailable) {
            return "PENDING";
        }
        // A selected agent with no execution record never completed.
        return "SKIPPED";
    }

    private static String matchRoutingReason(String agent, List<String> reasons) {
        for (String reason : reasons) {
            String lower = reason.toLowerCase(java.util.Locale.ROOT);
            boolean match = switch (agent) {
                case "SAFETY" -> lower.contains("emergency screening") || lower.contains("emergency warning signs");
                case "SYMPTOM_ANALYSIS" -> lower.contains("symptom");
                case "REPORT_ANALYSIS" -> lower.contains("report");
                case "KNOWLEDGE_RETRIEVAL" -> lower.contains("knowledge sources") || lower.contains("knowledge retrieval");
                case "EXPLAINABILITY" -> lower.contains("explainability");
                case "GENERAL_GUIDANCE" -> lower.contains("general-guidance") || lower.contains("health education");
                default -> false;
            };
            if (match) {
                return reason;
            }
        }
        return null;
    }

    private static List<String> safeEvidence(Map<String, Object> responseOutput) {
        List<String> evidence = new ArrayList<>();
        Map<String, Object> explainability = nestedMap(responseOutput.get("explainability"));
        Object raw = explainability.get("evidence");
        if (!(raw instanceof List<?> list)) {
            return List.of();
        }
        LinkedHashSet<String> seen = new LinkedHashSet<>();
        for (Object item : list) {
            if (seen.size() >= 8) {
                break;
            }
            if (!(item instanceof Map<?, ?> map)) {
                continue;
            }
            String type = asString(map.get("type"));
            String name = asString(map.get("name"));
            String publisher = asString(map.get("publisher"));
            String reportType = asString(map.get("reportType"));
            String parameter = asString(map.get("parameterName"));
            String label;
            if (name != null) {
                label = "Source: " + name + (publisher == null ? "" : " (" + publisher + ")");
            } else if (parameter != null) {
                label = "Extracted report parameter: " + parameter;
            } else if (reportType != null) {
                label = "Report evidence: " + reportType;
            } else if (type != null) {
                label = "Evidence type: " + type;
            } else {
                continue;
            }
            if (seen.add(label)) {
                evidence.add(label);
            }
        }
        return List.copyOf(evidence);
    }

    private static List<String> sourceNames(Object raw) {
        if (!(raw instanceof List<?> list)) {
            return List.of();
        }
        List<String> names = new ArrayList<>();
        for (Object item : list) {
            if (names.size() >= 5) {
                break;
            }
            if (item instanceof Map<?, ?> map) {
                String name = asString(map.get("name"));
                if (name != null) {
                    names.add("Curated source: " + name);
                }
            }
        }
        return List.copyOf(names);
    }

    private static Map<String, Object> nestedMap(Object value) {
        return value instanceof Map<?, ?> map ? asStringMap(map) : Map.of();
    }

    private static Map<String, Object> asStringMap(Map<?, ?> map) {
        Map<String, Object> result = new LinkedHashMap<>();
        map.forEach((k, v) -> result.put(String.valueOf(k), v));
        return result;
    }

    private static List<String> safeStringList(Object raw) {
        if (!(raw instanceof List<?> list)) {
            return List.of();
        }
        List<String> values = new ArrayList<>();
        for (Object item : list) {
            if (values.size() >= 6) {
                break;
            }
            String text = asString(item);
            if (text != null) {
                values.add(text.length() > 400 ? text.substring(0, 400) + "..." : text);
            }
        }
        return List.copyOf(values);
    }

    private static String firstNonBlank(String first, String second) {
        return first != null ? first : second;
    }

    private static String asString(Object value) {
        if (value instanceof String text && !text.isBlank()) {
            return text.trim();
        }
        return null;
    }

    private static String iso(Instant instant) {
        return instant == null ? null : instant.toString();
    }

    private record CatalogEntry(AssistantAgentType type, String displayName, String description) {
    }
}
