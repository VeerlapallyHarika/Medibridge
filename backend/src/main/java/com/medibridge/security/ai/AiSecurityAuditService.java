package com.medibridge.security.ai;

import com.medibridge.audit.AuditService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class AiSecurityAuditService {

    private static final Logger log = LoggerFactory.getLogger(AiSecurityAuditService.class);
    private final AuditService auditService;

    public AiSecurityAuditService(AuditService auditService) {
        this.auditService = auditService;
    }

    public void record(String actorId, String actorEmail, String actorRole, String action,
                       String resourceType, String resourceId, AiSecurityResult result) {
        String severity = switch (result.getDecision()) {
            case BLOCK -> "HIGH";
            case QUARANTINE -> "MEDIUM";
            case ALLOW -> "LOW";
        };
        String outcome = result.getDecision() == AiSecurityResult.Decision.BLOCK ? "BLOCKED"
                : (result.getDecision() == AiSecurityResult.Decision.QUARANTINE ? "QUARANTINED" : "ALLOWED");
        String details = "decision=" + result.getDecision()
                + "; reasons=" + String.join(",", result.getReasons());
        // Never log raw user content or secrets.
        log.info("AI security decision action={} outcome={} resourceType={} reasonsCount={}",
                action, outcome, resourceType, result.getReasons().size());
        auditService.recordEvent(
                actorId,
                actorEmail,
                actorRole,
                action,
                resourceType,
                resourceId,
                severity,
                outcome,
                details
        );
    }
}
