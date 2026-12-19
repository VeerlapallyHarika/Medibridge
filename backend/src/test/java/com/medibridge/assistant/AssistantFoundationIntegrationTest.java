package com.medibridge.assistant;

import com.medibridge.assistant.agent.AssistantAgentType;
import com.medibridge.assistant.agent.AssistantRoutingDecision;
import com.medibridge.assistant.conversation.AssistantConversation;
import com.medibridge.assistant.conversation.AssistantConversationStatus;
import com.medibridge.assistant.conversation.AssistantMessage;
import com.medibridge.assistant.conversation.AssistantMessageRole;
import com.medibridge.assistant.run.AssistantRun;
import com.medibridge.assistant.run.AssistantRunRepository;
import com.medibridge.assistant.run.AssistantRunStatus;
import com.medibridge.config.AppProperties;
import com.medibridge.exception.ResourceNotFoundException;
import com.medibridge.exception.ServiceUnavailableException;
import com.medibridge.patient.PatientProfile;
import com.medibridge.patient.PatientProfileRepository;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.UserRole;
import com.medibridge.user.UserStatus;
import com.medibridge.user.VerificationStatus;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:assistant_foundation_test;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        // Pin defaults explicitly so the test is deterministic even when a developer shell exports ASSISTANT_* vars.
        "app.assistant.enabled=false",
        "app.assistant.symptom-analysis-agent-enabled=false",
        "app.assistant.report-analysis-agent-enabled=false",
        "app.assistant.knowledge-retrieval-agent-enabled=false",
        "app.assistant.recommendation-agent-enabled=false",
        "app.assistant.explainability-agent-enabled=false",
        "app.assistant.general-guidance-agent-enabled=false",
        "app.assistant.long-term-memory-enabled=false"
})
class AssistantFoundationIntegrationTest {

    @Autowired private AppProperties appProperties;
    @Autowired private AssistantFeatureGate featureGate;
    @Autowired private AssistantPersistenceService persistenceService;
    @Autowired private AssistantOrchestrationService orchestrationService;
    @Autowired private AssistantRunRepository runRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private PatientProfileRepository patientProfileRepository;
    @Autowired private PasswordEncoder passwordEncoder;

    @Test
    void assistantFeatureFlagsDefaultToDisabled() {
        AppProperties.Assistant assistant = appProperties.getAssistant();

        assertThat(assistant.isEnabled()).isFalse();
        assertThat(assistant.isSymptomAnalysisAgentEnabled()).isFalse();
        assertThat(assistant.isReportAnalysisAgentEnabled()).isFalse();
        assertThat(assistant.isKnowledgeRetrievalAgentEnabled()).isFalse();
        assertThat(assistant.isRecommendationAgentEnabled()).isFalse();
        assertThat(assistant.isExplainabilityAgentEnabled()).isFalse();
        assertThat(assistant.isGeneralGuidanceAgentEnabled()).isFalse();
        assertThat(assistant.isLongTermMemoryEnabled()).isFalse();
        assertThat(assistant.getRetentionDays()).isEqualTo(90);
        assertThat(assistant.getConsentPolicyVersion()).isEqualTo("assistant-consent-v1");

        assertThat(featureGate.isEnabled()).isFalse();
        assertThat(featureGate.isLongTermMemoryEnabled()).isFalse();
        for (AssistantAgentType type : AssistantAgentType.values()) {
            assertThat(featureGate.isAgentEnabled(type)).isFalse();
        }

        AssistantDtos.AssistantStatus status = orchestrationService.status();
        assertThat(status.enabled()).isFalse();
        assertThat(status.retentionDays()).isEqualTo(90);
        assertThat(status.emergencyScreeningDisclosure()).contains("does not require AI consent");
        assertThat(status.aiConsentDisclosure()).contains("explicit consent");

        assertThatThrownBy(featureGate::assertEnabled)
                .isInstanceOf(ServiceUnavailableException.class)
                .hasMessageContaining("not enabled");
    }

    @Test
    void persistsConversationMessagesAndRunsWithStrictPatientIsolation() {
        User patientOne = createPatient("one");
        User patientTwo = createPatient("two");
        String patientOneProfileId = profileIdOf(patientOne);
        String patientTwoProfileId = profileIdOf(patientTwo);

        AssistantConversation conversation = persistenceService.createConversation(
                patientOne.getId(), "  Headache follow-up  ");
        assertThat(conversation.getTitle()).isEqualTo("Headache follow-up");
        assertThat(conversation.getStatus()).isEqualTo(AssistantConversationStatus.ACTIVE);
        assertThat(conversation.getPatientId()).isNotBlank();

        AssistantMessage userMessage = persistenceService.appendMessage(
                patientOne.getId(),
                conversation.getId(),
                AssistantMessageRole.USER,
                "Mild headache for two days.",
                null
        );

        AssistantRoutingDecision decision = new AssistantRoutingDecision(
                "assistant-routing-v1",
                List.of(AssistantAgentType.SAFETY, AssistantAgentType.SYMPTOM_ANALYSIS),
                List.of("symptom terms requested deterministic screening"),
                true
        );
        AssistantRun run = persistenceService.startRun(
                patientOne.getId(), conversation.getId(), userMessage.getId(), decision);

        assertThat(run.getStatus()).isEqualTo(AssistantRunStatus.RUNNING);
        assertThat(run.getStartedAt()).isNotNull();
        assertThat(run.getRequestedMessageId()).isEqualTo(userMessage.getId());
        assertThat(run.getSelectedAgentsJson()).contains("SAFETY", "SYMPTOM_ANALYSIS");
        assertThat(run.getRoutingReasonsJson()).contains("deterministic screening");

        AssistantMessage assistantMessage = persistenceService.appendMessage(
                patientOne.getId(),
                conversation.getId(),
                AssistantMessageRole.ASSISTANT,
                "Informational guidance only. This is not a diagnosis.",
                run.getId()
        );
        persistenceService.attachResponseMessage(patientOne.getId(), run.getId(), assistantMessage.getId());

        AssistantRun completed = persistenceService.completeRun(
                patientOne.getId(), run.getId(), AssistantRunStatus.COMPLETED, null);
        assertThat(completed.getStatus()).isEqualTo(AssistantRunStatus.COMPLETED);
        assertThat(completed.getCompletedAt()).isNotNull();
        assertThat(completed.getResponseMessageId()).isEqualTo(assistantMessage.getId());

        List<AssistantMessage> messages = persistenceService.listMessages(
                patientOne.getId(), conversation.getId());
        assertThat(messages).extracting(AssistantMessage::getRole)
                .containsExactly(AssistantMessageRole.USER, AssistantMessageRole.ASSISTANT);
        assertThat(messages.get(0).getContent()).isEqualTo("Mild headache for two days.");

        assertThat(persistenceService.listConversations(patientOne.getId()))
                .extracting(AssistantConversation::getId)
                .contains(conversation.getId());
        assertThat(run.getPatientId()).isEqualTo(patientOneProfileId);
        assertThat(runRepository.findByIdAndPatientId(run.getId(), patientOneProfileId)).isPresent();

        assertThatThrownBy(() -> persistenceService.getConversation(patientTwo.getId(), conversation.getId()))
                .isInstanceOf(ResourceNotFoundException.class);
        assertThatThrownBy(() -> persistenceService.listMessages(patientTwo.getId(), conversation.getId()))
                .isInstanceOf(ResourceNotFoundException.class);
        assertThatThrownBy(() -> persistenceService.appendMessage(
                patientTwo.getId(), conversation.getId(), AssistantMessageRole.USER, "blocked", null))
                .isInstanceOf(ResourceNotFoundException.class);
        assertThatThrownBy(() -> persistenceService.startRun(
                patientTwo.getId(), conversation.getId(), null, decision))
                .isInstanceOf(ResourceNotFoundException.class);
        assertThatThrownBy(() -> persistenceService.completeRun(
                patientTwo.getId(), run.getId(), AssistantRunStatus.COMPLETED, null))
                .isInstanceOf(ResourceNotFoundException.class);
        assertThat(runRepository.findByIdAndPatientId(run.getId(), patientTwoProfileId)).isEmpty();
    }

    private String profileIdOf(User user) {
        return patientProfileRepository.findByUserId(user.getId())
                .orElseThrow(() -> new IllegalStateException("Patient profile was not created for test user."))
                .getId();
    }

    private User createPatient(String label) {
        User user = new User();
        user.setEmail("assistant." + label + "+" + UUID.randomUUID() + "@example.org");
        user.setPasswordHash(passwordEncoder.encode("StrongPass!2026"));
        user.setFullName("Assistant Test Patient " + label);
        user.setRole(UserRole.PATIENT);
        user.setAccountStatus(UserStatus.ACTIVE);
        user.setVerificationStatus(VerificationStatus.VERIFIED);
        user.setEmailVerified(true);
        user = userRepository.save(user);

        PatientProfile profile = new PatientProfile();
        profile.setUserId(user.getId());
        profile.setDateOfBirth(LocalDate.of(1990, 1, 1));
        profile.setGender("Unspecified");
        patientProfileRepository.save(profile);
        return user;
    }
}
