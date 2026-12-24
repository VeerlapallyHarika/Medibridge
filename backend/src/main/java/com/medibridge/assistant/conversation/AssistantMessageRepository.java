package com.medibridge.assistant.conversation;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AssistantMessageRepository extends JpaRepository<AssistantMessage, String> {

    Optional<AssistantMessage> findByIdAndConversationId(String id, String conversationId);

    List<AssistantMessage> findByConversationIdOrderByCreatedAtAsc(String conversationId);

    long countByConversationId(String conversationId);

    long deleteByConversationId(String conversationId);

    long deleteByCreatedAtBefore(Instant cutoff);
}
