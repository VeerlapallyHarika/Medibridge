package com.medibridge.audit;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuditService {

    private final AuditEventRepository auditEventRepository;
    private final AiActivityEventRepository aiActivityEventRepository;

    public AuditService(
            AuditEventRepository auditEventRepository,
            AiActivityEventRepository aiActivityEventRepository
    ) {
        this.auditEventRepository = auditEventRepository;
        this.aiActivityEventRepository = aiActivityEventRepository;
    }

    @Transactional
    public void recordEvent(
            String actorId,
            String actorEmail,
            String actorRole,
            String action,
            String resourceType,
            String resourceId,
            String severity,
            String outcome,
            String details
    ) {
        AuditEvent event = new AuditEvent();
        event.setActorId(actorId);
        event.setActorEmail(actorEmail != null ? actorEmail : "system@medibridge.local");
        event.setActorRole(actorRole != null ? actorRole : "SYSTEM");
        event.setAction(action);
        event.setResourceType(resourceType);
        event.setResourceId(resourceId);
        event.setSeverity(severity);
        event.setOutcome(outcome);
        event.setDetails(details);
        auditEventRepository.save(event);
    }

    @Transactional
    public void recordAiActivity(
            String sessionId,
            String featureType,
            String userRole,
            String urgencyOrStatus,
            boolean emergencyFlagged,
            boolean unclearDataFlagged,
            long latencyMs,
            String modelVersion
    ) {
        AiActivityEvent entry = new AiActivityEvent();
        entry.setSessionId(sessionId);
        entry.setFeatureType(featureType);
        entry.setUserRole(userRole);
        entry.setUrgencyOrStatus(urgencyOrStatus);
        entry.setEmergencyFlagged(emergencyFlagged);
        entry.setUnclearDataFlagged(unclearDataFlagged);
        entry.setLatencyMs(latencyMs);
        entry.setModelVersion(modelVersion);
        entry.setDisclaimerDisplayed(true);
        aiActivityEventRepository.save(entry);
    }
}
