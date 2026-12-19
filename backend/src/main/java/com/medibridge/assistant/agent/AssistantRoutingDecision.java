package com.medibridge.assistant.agent;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;

/**
 * Result of adaptive routing for one request. The decision is persisted with the run for audit and
 * later evaluation; it is not a fixed agent sequence.
 */
public record AssistantRoutingDecision(
        String policyVersion,
        List<AssistantAgentType> selectedAgents,
        List<String> reasons,
        boolean deterministicSafetyRequired
) {

    public AssistantRoutingDecision {
        if (policyVersion == null || policyVersion.isBlank()) {
            throw new IllegalArgumentException("policyVersion is required.");
        }
        selectedAgents = selectedAgents == null
                ? List.of()
                : List.copyOf(new LinkedHashSet<>(selectedAgents));
        reasons = reasons == null
                ? List.of()
                : Collections.unmodifiableList(new ArrayList<>(reasons));
    }
}
