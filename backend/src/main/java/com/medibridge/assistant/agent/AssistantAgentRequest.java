package com.medibridge.assistant.agent;

import com.medibridge.assistant.conversation.AssistantMessageRole;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Typed input to a specialist agent.
 *
 * <p>Only data explicitly supplied by the orchestrator is exposed. Agents must not retrieve
 * additional patient records on their own; future context assembly belongs to the orchestrator and
 * must respect consent and minimum-necessary access.</p>
 */
public record AssistantAgentRequest(
        String runId,
        String conversationId,
        String patientId,
        String userMessage,
        String locale,
        Set<AssistantCapability> requestedCapabilities,
        boolean aiConsentGranted,
        boolean longTermMemoryAllowed,
        List<ConversationTurn> recentTurns,
        Map<String, Object> patientContext,
        Instant requestedAt
) {

    public AssistantAgentRequest {
        if (runId == null || runId.isBlank()) {
            throw new IllegalArgumentException("runId is required.");
        }
        if (conversationId == null || conversationId.isBlank()) {
            throw new IllegalArgumentException("conversationId is required.");
        }
        if (patientId == null || patientId.isBlank()) {
            throw new IllegalArgumentException("patientId is required.");
        }
        if (userMessage == null || userMessage.isBlank()) {
            throw new IllegalArgumentException("userMessage is required.");
        }
        locale = locale == null || locale.isBlank() ? "en" : locale;
        requestedCapabilities = requestedCapabilities == null
                ? Set.of()
                : Collections.unmodifiableSet(new LinkedHashSet<>(requestedCapabilities));
        recentTurns = recentTurns == null
                ? List.of()
                : Collections.unmodifiableList(new ArrayList<>(recentTurns));
        patientContext = patientContext == null
                ? Map.of()
                : Collections.unmodifiableMap(new LinkedHashMap<>(patientContext));
        requestedAt = requestedAt == null ? Instant.now() : requestedAt;
    }

    /**
     * Minimal conversation turn representation for agent context. Persistence linkage stays in the
     * conversation package; agents receive only role/content pairs.
     */
    public record ConversationTurn(AssistantMessageRole role, String content) {
        public ConversationTurn {
            if (role == null) {
                throw new IllegalArgumentException("role is required.");
            }
        }
    }
}
