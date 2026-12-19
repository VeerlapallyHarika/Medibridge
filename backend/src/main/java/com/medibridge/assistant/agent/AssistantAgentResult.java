package com.medibridge.assistant.agent;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Typed result returned by a specialist agent.
 *
 * <p>This contract intentionally contains no hidden reasoning field. Future explainability output
 * should be expressed as user-visible observations, evidence, limitations, and next steps rather
 * than chain-of-thought.</p>
 */
public record AssistantAgentResult(
        AssistantAgentType agentType,
        AssistantAgentResultStatus status,
        String summary,
        Map<String, Object> structuredOutput,
        List<String> limitations,
        List<String> safetyFlags,
        long latencyMs,
        String model
) {

    public AssistantAgentResult {
        if (agentType == null) {
            throw new IllegalArgumentException("agentType is required.");
        }
        if (status == null) {
            throw new IllegalArgumentException("status is required.");
        }
        structuredOutput = structuredOutput == null
                ? Map.of()
                : Collections.unmodifiableMap(new LinkedHashMap<>(structuredOutput));
        limitations = limitations == null
                ? List.of()
                : Collections.unmodifiableList(new ArrayList<>(limitations));
        safetyFlags = safetyFlags == null
                ? List.of()
                : Collections.unmodifiableList(new ArrayList<>(safetyFlags));
        latencyMs = Math.max(0L, latencyMs);
        model = model == null || model.isBlank() ? null : model;
    }
}
