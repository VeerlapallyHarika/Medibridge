package com.medibridge.assistant;

import com.medibridge.assistant.conversation.AssistantConversationRepository;
import com.medibridge.assistant.conversation.AssistantMessageRepository;
import com.medibridge.assistant.run.AssistantRunRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

/**
 * Enforces the configured assistant retention window for conversations, messages, and run records.
 *
 * <p>Cleanup is ordered to respect foreign keys: messages first, then runs, then conversations.
 * Structured emergency-screening output is deleted with its message. Audit records are separate and
 * follow the platform audit-retention policy.</p>
 */
@Service
public class AssistantRetentionService {

    private static final Logger log = LoggerFactory.getLogger(AssistantRetentionService.class);

    private final AssistantConversationRepository conversationRepository;
    private final AssistantMessageRepository messageRepository;
    private final AssistantRunRepository runRepository;
    private final AssistantFeatureGate featureGate;

    public AssistantRetentionService(
            AssistantConversationRepository conversationRepository,
            AssistantMessageRepository messageRepository,
            AssistantRunRepository runRepository,
            AssistantFeatureGate featureGate
    ) {
        this.conversationRepository = conversationRepository;
        this.messageRepository = messageRepository;
        this.runRepository = runRepository;
        this.featureGate = featureGate;
    }

    @Scheduled(cron = "${app.assistant.retention-cleanup-cron:0 30 3 * * *}")
    public void scheduledCleanup() {
        try {
            RetentionCleanupResult result = cleanupExpired();
            if (result.totalDeleted() > 0) {
                log.info("Assistant retention cleanup deleted messages={}, runs={}, conversations={}",
                        result.messagesDeleted(), result.runsDeleted(), result.conversationsDeleted());
            }
        } catch (RuntimeException ex) {
            log.error("Assistant retention cleanup failed. No data was reported deleted.", ex);
        }
    }

    @Transactional
    public RetentionCleanupResult cleanupExpired() {
        Instant cutoff = Instant.now().minus(Duration.ofDays(featureGate.retentionDays()));
        return cleanupBefore(cutoff);
    }

    @Transactional
    public RetentionCleanupResult cleanupBefore(Instant cutoff) {
        if (cutoff == null) {
            throw new IllegalArgumentException("A retention cutoff is required.");
        }
        long messages = messageRepository.deleteByCreatedAtBefore(cutoff);
        long runs = runRepository.deleteByCreatedAtBefore(cutoff);
        long conversations = conversationRepository.deleteByUpdatedAtBefore(cutoff);
        return new RetentionCleanupResult(messages, runs, conversations);
    }

    public record RetentionCleanupResult(long messagesDeleted, long runsDeleted, long conversationsDeleted) {
        public long totalDeleted() {
            return messagesDeleted + runsDeleted + conversationsDeleted;
        }
    }
}
