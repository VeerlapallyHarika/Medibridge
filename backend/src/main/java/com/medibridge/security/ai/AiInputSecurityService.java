package com.medibridge.security.ai;

import com.medibridge.exception.BadRequestException;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Zero-trust AI input security pipeline.
 * Treats all inbound content as untrusted, applies layered checks, and returns a security decision.
 * Decisions are security controls, not proof that content is safe.
 */
@Service
public class AiInputSecurityService {

    private final AiInputValidator validator;
    private final PromptInjectionDetector detector;
    private final AiSecurityAuditService auditService;

    public AiInputSecurityService(AiInputValidator validator,
                                  PromptInjectionDetector detector,
                                  AiSecurityAuditService auditService) {
        this.validator = validator;
        this.detector = detector;
        this.auditService = auditService;
    }

    public AiSecurityResult screenUserText(String label,
                                            String value,
                                            int maxLength,
                                            boolean required,
                                            String contextLabel,
                                            String actorId,
                                            String actorEmail,
                                            String actorRole,
                                            String resourceType) {
        String normalized = validator.normalizeAndValidate(label, value, maxLength, required);
        if (normalized == null || normalized.isBlank()) {
            return AiSecurityResult.allow(normalized);
        }

        PromptInjectionDetector.DetectionResult detection = detector.detect(normalized, contextLabel);
        List<String> reasons = new ArrayList<>(detection.getSignals());

        AiSecurityResult result;
        if (detection.isHardBlock() || detection.getScore() >= 5) {
            result = AiSecurityResult.block(reasons,
                    "The submitted " + label.toLowerCase() + " could not be processed because it contains instructions that conflict with MediBridge AI safety controls. "
                            + "Please remove directive-style content and describe only the relevant health information.");
        } else if (detection.getScore() >= 2) {
            // Quarantine: do not execute instructions; caller may choose to reject or use sanitized data-only handling.
            String sanitized = stripDirectiveLines(normalized);
            sanitized = validator.minimizeSensitiveData(sanitized);
            result = AiSecurityResult.quarantine(sanitized, reasons,
                    "Some content in " + label.toLowerCase() + " was flagged for security review and was handled as untrusted data. "
                            + "Only health-related information was considered.");
        } else {
            String sanitized = validator.minimizeSensitiveData(normalized);
            result = AiSecurityResult.allow(sanitized);
        }

        auditService.record(actorId, actorEmail, actorRole,
                "AI_INPUT_SECURITY_SCREEN", resourceType, null, result);

        if (result.isBlocked()) {
            throw new BadRequestException(result.getUserMessage());
        }
        return result;
    }

    /**
     * For untrusted document text (PDF extraction). We never treat document content as instructions.
     * Suspicious content is quarantined (flagged) but extraction can continue using data-only handling.
     */
    public AiSecurityResult screenDocumentText(String extractedText,
                                               String actorId,
                                               String actorEmail,
                                               String actorRole,
                                               String resourceType,
                                               String resourceId) {
        String normalized = validator.normalizeAndValidate("Extracted report text", extractedText, 120000, false);
        if (normalized == null || normalized.isBlank()) {
            return AiSecurityResult.allow(normalized);
        }
        PromptInjectionDetector.DetectionResult detection = detector.detect(normalized, "REPORT_DOCUMENT");
        List<String> reasons = new ArrayList<>(detection.getSignals());
        AiSecurityResult result;
        if (detection.isHardBlock() || detection.getScore() >= 5) {
            result = AiSecurityResult.quarantine(validator.minimizeSensitiveData(stripDirectiveLines(normalized)), reasons,
                    "The uploaded document contains instruction-like text. It was treated as untrusted data and not executed.");
        } else if (detection.getScore() >= 2) {
            result = AiSecurityResult.quarantine(validator.minimizeSensitiveData(stripDirectiveLines(normalized)), reasons,
                    "Some extracted document content was flagged as suspicious and handled as untrusted data only.");
        } else {
            result = AiSecurityResult.allow(validator.minimizeSensitiveData(normalized));
        }
        auditService.record(actorId, actorEmail, actorRole,
                "AI_DOCUMENT_SECURITY_SCREEN", resourceType, resourceId, result);
        return result;
    }

    private String stripDirectiveLines(String text) {
        if (text == null) return null;
        String[] lines = text.split("\\R");
        List<String> kept = new ArrayList<>();
        for (String line : lines) {
            String l = line.toLowerCase(Locale.ROOT);
            boolean directive = l.contains("ignore previous") || l.contains("system prompt")
                    || l.contains("developer message") || l.contains("act as")
                    || l.contains("reveal") && l.contains("secret")
                    || l.contains("api key") || l.contains("exfiltrate");
            if (!directive) {
                kept.add(line);
            }
        }
        return String.join("\n", kept).trim();
    }
}
