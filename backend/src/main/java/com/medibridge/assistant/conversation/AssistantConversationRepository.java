package com.medibridge.assistant.conversation;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AssistantConversationRepository extends JpaRepository<AssistantConversation, String> {

    Optional<AssistantConversation> findByIdAndPatientId(String id, String patientId);

    List<AssistantConversation> findByPatientIdOrderByUpdatedAtDesc(String patientId);

    long countByPatientId(String patientId);

    long deleteByUpdatedAtBefore(Instant cutoff);
}
