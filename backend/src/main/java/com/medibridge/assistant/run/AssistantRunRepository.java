package com.medibridge.assistant.run;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AssistantRunRepository extends JpaRepository<AssistantRun, String> {

    Optional<AssistantRun> findByIdAndPatientId(String id, String patientId);

    Optional<AssistantRun> findByIdAndConversationIdAndPatientId(String id, String conversationId, String patientId);

    List<AssistantRun> findByConversationIdOrderByCreatedAtAsc(String conversationId);

    List<AssistantRun> findByPatientIdOrderByCreatedAtDesc(String patientId);

    long deleteByCreatedAtBefore(Instant cutoff);
}
