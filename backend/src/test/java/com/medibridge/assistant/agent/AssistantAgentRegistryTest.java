package com.medibridge.assistant.agent;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AssistantAgentRegistryTest {

    @Test
    void resolvesAgentsByTypeAndCapability() {
        AssistantAgent symptomAgent = new StubAgent(
                AssistantAgentType.SYMPTOM_ANALYSIS,
                Set.of(AssistantCapability.SYMPTOM_ANALYSIS));
        AssistantAgent safetyAgent = new StubAgent(
                AssistantAgentType.SAFETY,
                Set.of(AssistantCapability.EMERGENCY_SCREENING));

        AssistantAgentRegistry registry = new AssistantAgentRegistry(List.of(symptomAgent, safetyAgent));

        assertThat(registry.find(AssistantAgentType.SYMPTOM_ANALYSIS)).containsSame(symptomAgent);
        assertThat(registry.find(AssistantAgentType.REPORT_ANALYSIS)).isEmpty();
        assertThat(registry.supporting(AssistantCapability.SYMPTOM_ANALYSIS))
                .containsExactly(symptomAgent);
        assertThat(registry.supporting(AssistantCapability.EMERGENCY_SCREENING))
                .containsExactly(safetyAgent);
        assertThat(registry.registeredTypes())
                .containsExactlyInAnyOrder(AssistantAgentType.SYMPTOM_ANALYSIS, AssistantAgentType.SAFETY);
    }

    @Test
    void rejectsDuplicateAgentTypesAtStartup() {
        AssistantAgent first = new StubAgent(
                AssistantAgentType.SAFETY,
                Set.of(AssistantCapability.EMERGENCY_SCREENING));
        AssistantAgent second = new StubAgent(
                AssistantAgentType.SAFETY,
                Set.of(AssistantCapability.EMERGENCY_SCREENING));

        assertThatThrownBy(() -> new AssistantAgentRegistry(List.of(first, second)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Duplicate assistant agent registration");
    }

    private static final class StubAgent implements AssistantAgent {

        private final AssistantAgentType type;
        private final Set<AssistantCapability> capabilities;

        private StubAgent(AssistantAgentType type, Set<AssistantCapability> capabilities) {
            this.type = type;
            this.capabilities = capabilities;
        }

        @Override
        public AssistantAgentType type() {
            return type;
        }

        @Override
        public Set<AssistantCapability> capabilities() {
            return capabilities;
        }

        @Override
        public boolean supports(AssistantAgentRequest request) {
            return true;
        }

        @Override
        public AssistantAgentResult execute(AssistantAgentRequest request) {
            return new AssistantAgentResult(
                    type,
                    AssistantAgentResultStatus.SUCCEEDED,
                    "stub",
                    null,
                    null,
                    null,
                    0L,
                    null
            );
        }
    }
}
