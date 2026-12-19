package com.medibridge.assistant.agent;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Resolves registered agents by type or capability. Duplicate agent types fail fast at startup so a
 * deployment cannot silently route to an unintended implementation.
 */
@Component
public class AssistantAgentRegistry {

    private final Map<AssistantAgentType, AssistantAgent> agentsByType;

    public AssistantAgentRegistry(List<AssistantAgent> agents) {
        Map<AssistantAgentType, AssistantAgent> registered = new EnumMap<>(AssistantAgentType.class);
        if (agents != null) {
            for (AssistantAgent agent : agents) {
                if (agent == null) {
                    continue;
                }
                AssistantAgentType type = agent.type();
                if (type == null) {
                    throw new IllegalStateException("An assistant agent declared a null type.");
                }
                if (agent.capabilities() == null) {
                    throw new IllegalStateException("Assistant agent " + type + " returned null capabilities.");
                }
                AssistantAgent previous = registered.putIfAbsent(type, agent);
                if (previous != null) {
                    throw new IllegalStateException(
                            "Duplicate assistant agent registration for type " + type + ".");
                }
            }
        }
        this.agentsByType = Collections.unmodifiableMap(registered);
    }

    public Optional<AssistantAgent> find(AssistantAgentType type) {
        if (type == null) {
            return Optional.empty();
        }
        return Optional.ofNullable(agentsByType.get(type));
    }

    public List<AssistantAgent> supporting(AssistantCapability capability) {
        if (capability == null) {
            return List.of();
        }
        List<AssistantAgent> matches = new ArrayList<>();
        for (AssistantAgent agent : agentsByType.values()) {
            if (agent.capabilities().contains(capability)) {
                matches.add(agent);
            }
        }
        return Collections.unmodifiableList(matches);
    }

    public Set<AssistantAgentType> registeredTypes() {
        return Collections.unmodifiableSet(new LinkedHashSet<>(agentsByType.keySet()));
    }
}
