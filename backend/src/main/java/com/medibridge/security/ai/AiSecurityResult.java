package com.medibridge.security.ai;

import java.util.Collections;
import java.util.List;

public class AiSecurityResult {
    public enum Decision { ALLOW, QUARANTINE, BLOCK }

    private final Decision decision;
    private final List<String> reasons;
    private final String sanitizedInput;
    private final String userMessage;

    private AiSecurityResult(Decision decision, List<String> reasons, String sanitizedInput, String userMessage) {
        this.decision = decision;
        this.reasons = reasons == null ? List.of() : List.copyOf(reasons);
        this.sanitizedInput = sanitizedInput;
        this.userMessage = userMessage;
    }

    public static AiSecurityResult allow(String sanitizedInput) {
        return new AiSecurityResult(Decision.ALLOW, List.of(), sanitizedInput, null);
    }

    public static AiSecurityResult quarantine(String sanitizedInput, List<String> reasons, String userMessage) {
        return new AiSecurityResult(Decision.QUARANTINE, reasons, sanitizedInput, userMessage);
    }

    public static AiSecurityResult block(List<String> reasons, String userMessage) {
        return new AiSecurityResult(Decision.BLOCK, reasons, null, userMessage);
    }

    public Decision getDecision() { return decision; }
    public List<String> getReasons() { return Collections.unmodifiableList(reasons); }
    public String getSanitizedInput() { return sanitizedInput; }
    public String getUserMessage() { return userMessage; }
    public boolean isAllowed() { return decision == Decision.ALLOW; }
    public boolean isBlocked() { return decision == Decision.BLOCK; }
    public boolean isQuarantined() { return decision == Decision.QUARANTINE; }
}
