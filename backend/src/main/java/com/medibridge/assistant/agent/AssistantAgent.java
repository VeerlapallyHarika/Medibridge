package com.medibridge.assistant.agent;

import java.util.Set;

/**
 * Contract implemented by every specialist agent.
 *
 * <p>Phase 0 defines the contract only. Agent implementations must not be registered until their
 * safety, consent, and evaluation requirements are approved.</p>
 */
public interface AssistantAgent {

    AssistantAgentType type();

    Set<AssistantCapability> capabilities();

    /**
     * Cheap, deterministic relevance check used by adaptive routing. Implementations must not call an
     * LLM, database, or external service from this method.
     */
    boolean supports(AssistantAgentRequest request);

    AssistantAgentResult execute(AssistantAgentRequest request);
}
