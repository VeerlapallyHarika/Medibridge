package com.medibridge.assistant;

import com.medibridge.assistant.agent.AssistantAgentRequest;
import com.medibridge.assistant.agent.AssistantAgentResult;
import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.assistant.agent.AssistantRoutingDecision;
import com.medibridge.assistant.conversation.AssistantConversation;
import com.medibridge.assistant.conversation.AssistantConversationRepository;
import com.medibridge.assistant.conversation.AssistantConversationStatus;
import com.medibridge.assistant.conversation.AssistantMessage;
import com.medibridge.assistant.conversation.AssistantMessageRepository;
import com.medibridge.assistant.conversation.AssistantMessageRole;
import com.medibridge.assistant.run.AssistantExecutionTracker;
import com.medibridge.assistant.run.AssistantRun;
import com.medibridge.assistant.run.AssistantRunRepository;
import com.medibridge.assistant.run.AssistantRunStatus;
import com.medibridge.config.AppProperties;
import com.medibridge.config.JsonHelper;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ResourceNotFoundException;
import com.medibridge.patient.PatientProfile;
import com.medibridge.patient.PatientProfileRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Patient-scoped persistence for assistant conversations, messages, and runs.
 *
 * <p>This service exposes no HTTP endpoint. It is the only supported write path for assistant data
 * so that every read and write is scoped to the authenticated patient's profile.</p>
 */
@Service
public class AssistantPersistenceService {

    private static final int MAX_TITLE_CHARS = 255;
    private static final int MAX_ERROR_CODE_CHARS = 80;

    private final AssistantConversationRepository conversationRepository;
    private final AssistantMessageRepository messageRepository;
    private final AssistantRunRepository runRepository;
    private final PatientProfileRepository patientProfileRepository;
    private final JsonHelper jsonHelper;
    private final AppProperties appProperties;

    public AssistantPersistenceService(
            AssistantConversationRepository conversationRepository,
            AssistantMessageRepository messageRepository,
            AssistantRunRepository runRepository,
            PatientProfileRepository patientProfileRepository,
            JsonHelper jsonHelper,
            AppProperties appProperties
    ) {
        this.conversationRepository = conversationRepository;
        this.messageRepository = messageRepository;
        this.runRepository = runRepository;
        this.patientProfileRepository = patientProfileRepository;
        this.jsonHelper = jsonHelper;
        this.appProperties = appProperties;
    }

    @Transactional
    public AssistantConversation createConversation(String userId, String title) {
        PatientProfile patient = requirePatient(userId);
        AssistantConversation conversation = new AssistantConversation();
        conversation.setPatientId(patient.getId());
        conversation.setTitle(normalizeTitle(title));
        conversation.setStatus(AssistantConversationStatus.ACTIVE);
        conversation.setLastMessageAt(Instant.now());
        return conversationRepository.save(conversation);
    }

    @Transactional
    public void deleteConversation(String userId, String conversationId) {
        AssistantConversation conversation = requireConversation(userId, conversationId);
        messageRepository.deleteByConversationId(conversation.getId());
        runRepository.deleteByConversationId(conversation.getId());
        conversationRepository.delete(conversation);
    }

    @Transactional(readOnly = true)
    public List<AssistantConversation> listConversations(String userId) {
        PatientProfile patient = requirePatient(userId);
        return conversationRepository.findByPatientIdOrderByUpdatedAtDesc(patient.getId());
    }

    @Transactional(readOnly = true)
    public AssistantConversation getConversation(String userId, String conversationId) {
        return requireConversation(userId, conversationId);
    }

    @Transactional(readOnly = true)
    public List<AssistantMessage> listMessages(String userId, String conversationId) {
        requireConversation(userId, conversationId);
        return loadOrderedMessages(conversationId);
    }

    private List<AssistantMessage> loadOrderedMessages(String conversationId) {
        List<AssistantMessage> raw = messageRepository.findByConversationIdOrderByCreatedAtAsc(conversationId);
        if (raw.size() <= 1) {
            return raw;
        }
        List<AssistantRun> runs = runRepository.findByConversationIdOrderByCreatedAtAsc(conversationId);
        Map<String, Integer> messageRunOrder = new HashMap<>();
        for (int i = 0; i < runs.size(); i++) {
            AssistantRun run = runs.get(i);
            if (run.getRequestedMessageId() != null) {
                messageRunOrder.putIfAbsent(run.getRequestedMessageId(), i);
            }
            if (run.getResponseMessageId() != null) {
                messageRunOrder.put(run.getResponseMessageId(), i);
            }
        }
        Map<String, Integer> runIdOrder = new HashMap<>(runs.size());
        for (int i = 0; i < runs.size(); i++) {
            runIdOrder.put(runs.get(i).getId(), i);
        }
        Map<String, Integer> originalIndex = new HashMap<>(raw.size());
        for (int i = 0; i < raw.size(); i++) {
            originalIndex.put(raw.get(i).getId(), i);
        }

        List<AssistantMessage> sorted = new ArrayList<>(raw);
        sorted.sort((a, b) -> {
            Instant ta = a.getCreatedAt();
            Instant tb = b.getCreatedAt();
            if (ta == null && tb != null) {
                return 1;
            }
            if (ta != null && tb == null) {
                return -1;
            }
            if (ta != null && tb != null) {
                int cmp = ta.compareTo(tb);
                if (cmp != 0) {
                    return cmp;
                }
            }
            Integer runOrderA = messageRunOrder.getOrDefault(
                    a.getId(), a.getRunId() == null ? null : runIdOrder.get(a.getRunId()));
            Integer runOrderB = messageRunOrder.getOrDefault(
                    b.getId(), b.getRunId() == null ? null : runIdOrder.get(b.getRunId()));
            if (runOrderA != null && runOrderB != null && !runOrderA.equals(runOrderB)) {
                return Integer.compare(runOrderA, runOrderB);
            }
            int roleA = a.getRole() == AssistantMessageRole.USER ? 0 : 1;
            int roleB = b.getRole() == AssistantMessageRole.USER ? 0 : 1;
            if (roleA != roleB) {
                return Integer.compare(roleA, roleB);
            }
            return Integer.compare(
                    originalIndex.getOrDefault(a.getId(), 0),
                    originalIndex.getOrDefault(b.getId(), 0));
        });
        return sorted;
    }

    @Transactional(readOnly = true)
    public AssistantRun getRun(String userId, String runId) {
        return requireRun(userId, runId);
    }

    /**
     * Returns the active run for a conversation if one is in flight, otherwise the most recent run.
     * Always scoped to the authenticated patient's conversation.
     */
    @Transactional(readOnly = true)
    public AssistantRun getLatestRunForConversation(String userId, String conversationId) {
        AssistantConversation conversation = requireConversation(userId, conversationId);
        return runRepository
                .findFirstByConversationIdAndStatusOrderByCreatedAtDesc(
                        conversation.getId(), AssistantRunStatus.RUNNING)
                .or(() -> runRepository.findFirstByConversationIdOrderByCreatedAtDesc(conversation.getId()))
                .orElse(null);
    }

    @Transactional
    public AssistantMessage appendMessage(
            String userId,
            String conversationId,
            AssistantMessageRole role,
            String content,
            String runId
    ) {
        return appendMessage(userId, conversationId, role, content, runId, null);
    }

    @Transactional
    public AssistantMessage appendMessage(
            String userId,
            String conversationId,
            AssistantMessageRole role,
            String content,
            String runId,
            Map<String, Object> structuredOutput
    ) {
        AssistantConversation conversation = requireConversation(userId, conversationId);
        if (role == null) {
            throw new BadRequestException("An assistant message role is required.");
        }
        String normalizedContent = normalizeMessageContent(content);
        if (runId != null && !runId.isBlank()) {
            runRepository.findByIdAndConversationIdAndPatientId(runId, conversationId, conversation.getPatientId())
                    .orElseThrow(() -> new ResourceNotFoundException("Assistant run not found."));
        }

        AssistantMessage message = new AssistantMessage();
        message.setConversationId(conversationId);
        message.setRunId(runId == null || runId.isBlank() ? null : runId);
        message.setRole(role);
        message.setContent(normalizedContent);
        message.setContentFormat(structuredOutput == null ? "PLAIN_TEXT" : "STRUCTURED_GUIDANCE");
        message.setStructuredOutputJson(structuredOutput == null ? null : jsonHelper.toJson(structuredOutput));
        message = messageRepository.save(message);

        conversation.setLastMessageAt(Instant.now());
        conversationRepository.save(conversation);
        return message;
    }

    @Transactional
    public AssistantRun startRun(
            String userId,
            String conversationId,
            String requestedMessageId,
            AssistantRoutingDecision decision
    ) {
        return startRun(userId, conversationId, requestedMessageId, decision, false, null);
    }

    @Transactional
    public AssistantRun startRun(
            String userId,
            String conversationId,
            String requestedMessageId,
            AssistantRoutingDecision decision,
            boolean consentGranted,
            String consentPolicyVersion
    ) {
        AssistantConversation conversation = requireConversation(userId, conversationId);
        if (decision == null) {
            throw new BadRequestException("A routing decision is required to start an assistant run.");
        }
        if (requestedMessageId != null && !requestedMessageId.isBlank()) {
            messageRepository.findByIdAndConversationId(requestedMessageId, conversationId)
                    .orElseThrow(() -> new ResourceNotFoundException("Requested assistant message not found."));
        }

        AssistantRun run = new AssistantRun();
        run.setConversationId(conversationId);
        run.setPatientId(conversation.getPatientId());
        run.setStatus(AssistantRunStatus.RUNNING);
        run.setRoutingPolicyVersion(decision.policyVersion());
        run.setSelectedAgentsJson(jsonHelper.toJson(decision.selectedAgents()));
        run.setRoutingReasonsJson(jsonHelper.toJson(decision.reasons()));
        run.setRequestedMessageId(requestedMessageId == null || requestedMessageId.isBlank() ? null : requestedMessageId);
        run.setConsentGranted(consentGranted);
        run.setConsentPolicyVersion(truncate(consentPolicyVersion, 40));
        run.setStartedAt(Instant.now());
        return runRepository.save(run);
    }

    @Transactional
    public AssistantRun completeRun(
            String userId,
            String runId,
            AssistantRunStatus status,
            String errorCode
    ) {
        return completeRun(userId, runId, status, errorCode, false, null);
    }

    @Transactional
    public AssistantRun cancelRun(String userId, String runId) {
        AssistantRun run = requireRun(userId, runId);
        if (run.getStatus() != null && run.getStatus().isTerminal()) {
            return run;
        }
        run.setStatus(AssistantRunStatus.CANCELLED);
        run.setErrorCode("CANCELLED");
        if (run.getCompletedAt() == null) {
            run.setCompletedAt(Instant.now());
        }
        return runRepository.save(run);
    }

    @Transactional
    public AssistantRun completeRun(
            String userId,
            String runId,
            AssistantRunStatus status,
            String errorCode,
            boolean llmUsed,
            String model
    ) {
        AssistantRun run = requireRun(userId, runId);
        if (status == null || !status.isTerminal()) {
            throw new BadRequestException("An assistant run must complete with a terminal status.");
        }
        if (run.getStatus() == AssistantRunStatus.CANCELLED) {
            return run;
        }
        if (run.getStatus() != null && run.getStatus().isTerminal()) {
            throw new BadRequestException("Assistant run is already complete.");
        }
        run.setStatus(status);
        run.setErrorCode(truncate(errorCode, MAX_ERROR_CODE_CHARS));
        run.setLlmUsed(llmUsed);
        run.setModel(truncate(model, 100));
        run.setCompletedAt(Instant.now());
        return runRepository.save(run);
    }

    /**
     * Records only agents that actually executed. This is a compact execution ledger, not a hidden
     * reasoning trace. Agent summaries are not duplicated here.
     */
    @Transactional
    public AssistantRun recordAgentResults(String userId, String runId, List<AssistantAgentResult> results) {
        return recordAgentResults(userId, runId, results, Map.of());
    }

    @Transactional
    public AssistantRun recordAgentResults(
            String userId,
            String runId,
            List<AssistantAgentResult> results,
            Map<AssistantAgentType, AssistantExecutionTracker.AgentSnapshot> liveAgents
    ) {
        AssistantRun run = requireRun(userId, runId);
        List<Map<String, Object>> executions = new ArrayList<>();
        if (results != null) {
            for (AssistantAgentResult result : results) {
                if (result == null) {
                    continue;
                }
                Map<String, Object> execution = new LinkedHashMap<>();
                execution.put("agent", result.agentType().name());
                execution.put("status", result.status().name());
                execution.put("latencyMs", result.latencyMs());
                execution.put("model", result.model());
                execution.put("safetyFlags", safeList(result.safetyFlags(), 6, 300));
                execution.put("summary", truncate(result.summary(), 600));
                execution.put("limitations", safeList(result.limitations(), 6, 400));
                AssistantExecutionTracker.AgentSnapshot snap =
                        liveAgents == null ? null : liveAgents.get(result.agentType());
                if (snap != null) {
                    if (snap.stage() > 0) {
                        execution.put("stage", snap.stage());
                    }
                    if (snap.parallelGroup() != null) {
                        execution.put("parallelGroup", snap.parallelGroup());
                    }
                    if (snap.startedAt() != null) {
                        execution.put("startedAt", snap.startedAt().toString());
                    }
                    if (snap.completedAt() != null) {
                        execution.put("completedAt", snap.completedAt().toString());
                    }
                }
                executions.add(execution);
            }
        }
        run.setAgentResultsJson(jsonHelper.toJson(executions));
        return runRepository.save(run);
    }

    @Transactional
    public AssistantRun attachResponseMessage(String userId, String runId, String responseMessageId) {
        AssistantRun run = requireRun(userId, runId);
        if (responseMessageId == null || responseMessageId.isBlank()) {
            throw new BadRequestException("A response message id is required.");
        }
        messageRepository.findByIdAndConversationId(responseMessageId, run.getConversationId())
                .orElseThrow(() -> new ResourceNotFoundException("Response assistant message not found."));
        run.setResponseMessageId(responseMessageId);
        return runRepository.save(run);
    }

    private PatientProfile requirePatient(String userId) {
        if (userId == null || userId.isBlank()) {
            throw new ResourceNotFoundException("Patient profile not found.");
        }
        return patientProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient profile not found."));
    }

    private AssistantConversation requireConversation(String userId, String conversationId) {
        PatientProfile patient = requirePatient(userId);
        if (conversationId == null || conversationId.isBlank()) {
            throw new ResourceNotFoundException("Assistant conversation not found.");
        }
        return conversationRepository.findByIdAndPatientId(conversationId, patient.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Assistant conversation not found."));
    }

    private AssistantRun requireRun(String userId, String runId) {
        PatientProfile patient = requirePatient(userId);
        if (runId == null || runId.isBlank()) {
            throw new ResourceNotFoundException("Assistant run not found.");
        }
        return runRepository.findByIdAndPatientId(runId, patient.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Assistant run not found."));
    }

    private String normalizeTitle(String title) {
        if (title == null || title.isBlank()) {
            return "Assistant conversation";
        }
        return truncate(title.trim(), MAX_TITLE_CHARS);
    }

    private String normalizeMessageContent(String content) {
        if (content == null || content.isBlank()) {
            throw new BadRequestException("Assistant message content is required.");
        }
        int maxChars = Math.max(1000, appProperties.getAssistant().getMaxMessageChars());
        if (content.length() > maxChars) {
            throw new BadRequestException("Assistant message content exceeds the configured limit.");
        }
        return content.trim();
    }

    private String truncate(String value, int maxChars) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() <= maxChars ? trimmed : trimmed.substring(0, maxChars);
    }

    private static List<String> safeList(List<String> values, int maxItems, int maxChars) {
        if (values == null || values.isEmpty()) {
            return List.of();
        }
        List<String> result = new ArrayList<>();
        for (String value : values) {
            if (result.size() >= maxItems) {
                break;
            }
            String cleaned = value == null ? null : value.trim();
            if (cleaned == null || cleaned.isEmpty()) {
                continue;
            }
            result.add(cleaned.length() <= maxChars ? cleaned : cleaned.substring(0, maxChars));
        }
        return List.copyOf(result);
    }

    /**
     * Returns the most recent turns for the authenticated patient's conversation, excluding the
     * current user message. Used only as limited, scoped context for agent requests.
     */
    @Transactional(readOnly = true)
    public List<AssistantAgentRequest.ConversationTurn> getRecentTurns(
            String userId,
            String conversationId,
            int maxTurns
    ) {
        requireConversation(userId, conversationId);
        List<AssistantMessage> messages = loadOrderedMessages(conversationId);
        int safeMax = Math.max(0, Math.min(maxTurns, 20));
        if (safeMax == 0 || messages.isEmpty()) {
            return List.of();
        }
        // Exclude the last message when it is the current user message just persisted.
        int end = messages.size();
        if (end > 0 && messages.get(end - 1).getRole() == AssistantMessageRole.USER) {
            end = end - 1;
        }
        int start = Math.max(0, end - safeMax);
        List<AssistantAgentRequest.ConversationTurn> turns = new ArrayList<>();
        for (int i = start; i < end; i++) {
            AssistantMessage m = messages.get(i);
            String content = m.getContent();
            if (content == null || content.isBlank()) {
                continue;
            }
            // Cap per-turn content to avoid prompt bloat; keep it deterministic.
            String trimmed = content.length() > 1200 ? content.substring(0, 1200) + "..." : content;
            turns.add(new AssistantAgentRequest.ConversationTurn(m.getRole(), trimmed));
        }
        return turns;
    }

    /**
     * Updates a conversation's title only if it still holds a generic default placeholder title.
     */
    @Transactional
    public void autoTitleIfDefault(String userId, String conversationId, String candidateTitle) {
        if (candidateTitle == null || candidateTitle.isBlank()) {
            return;
        }
        AssistantConversation conversation = requireConversation(userId, conversationId);
        String current = conversation.getTitle();
        if (current == null || current.isBlank()
                || "Assistant conversation".equalsIgnoreCase(current)
                || "New assistant conversation".equalsIgnoreCase(current)
                || "New conversation".equalsIgnoreCase(current)
                || "New health chat".equalsIgnoreCase(current)) {
            String cleaned = candidateTitle.replaceAll("\\s+", " ").trim();
            if (cleaned.length() > 60) {
                cleaned = cleaned.substring(0, 57).trim() + "...";
            }
            conversation.setTitle(truncate(cleaned, MAX_TITLE_CHARS));
            conversationRepository.save(conversation);
        }
    }

    /**
     * Returns report IDs attached or referenced within this patient-owned conversation,
     * ordered most-recent first. Never leaks reports from other conversations or patients.
     */
    @Transactional(readOnly = true)
    public List<String> getConversationReportIds(String userId, String conversationId) {
        requireConversation(userId, conversationId);
        List<AssistantMessage> messages = loadOrderedMessages(conversationId);
        List<String> ordered = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (int i = messages.size() - 1; i >= 0; i--) {
            String json = messages.get(i).getStructuredOutputJson();
            if (json == null || json.isBlank()) {
                continue;
            }
            Map<String, Object> map = jsonHelper.toMap(json);
            if (map == null) {
                continue;
            }
            Object directId = map.get("reportId");
            if (directId instanceof String id && !id.isBlank() && seen.add(id)) {
                ordered.add(id);
            }
            Object attached = map.get("attachedReport");
            if (attached instanceof Map<?, ?> attachedMap) {
                Object attachedId = attachedMap.get("reportId");
                if (attachedId instanceof String id && !id.isBlank() && seen.add(id)) {
                    ordered.add(id);
                }
            }
        }
        return ordered;
    }

    /**
     * Returns the selected agent names from the most recent completed/blocked run in this conversation.
     */
    @Transactional(readOnly = true)
    public List<String> getLastSelectedAgents(String userId, String conversationId) {
        requireConversation(userId, conversationId);
        List<AssistantRun> runs = runRepository.findByConversationIdOrderByCreatedAtAsc(conversationId);
        if (runs.isEmpty()) {
            return List.of();
        }
        AssistantRun latest = runs.get(runs.size() - 1);
        List<String> agents = jsonHelper.toStringList(latest.getSelectedAgentsJson());
        return agents == null ? List.of() : agents;
    }

    /**
     * Returns the last few user message strings in this conversation (most recent first).
     */
    @Transactional(readOnly = true)
    public List<String> getRecentUserMessages(String userId, String conversationId, int limit) {
        requireConversation(userId, conversationId);
        List<AssistantMessage> messages = loadOrderedMessages(conversationId);
        List<String> recent = new ArrayList<>();
        for (int i = messages.size() - 1; i >= 0 && recent.size() < Math.max(1, limit); i--) {
            AssistantMessage msg = messages.get(i);
            if (msg.getRole() == AssistantMessageRole.USER && msg.getContent() != null && !msg.getContent().isBlank()) {
                recent.add(msg.getContent());
            }
        }
        return Collections.unmodifiableList(recent);
    }
}
