package com.medibridge.security.ai;

import com.medibridge.exception.BadRequestException;
import org.springframework.stereotype.Component;

import java.util.regex.Pattern;

@Component
public class AiInputValidator {

    private static final Pattern CONTROL_CHARS = Pattern.compile("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]");
    private static final Pattern EMAIL = Pattern.compile("(?i)\\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}\\b");
    private static final Pattern PHONE = Pattern.compile("(?<!\\d)(?:\\+?\\d[\\d\\-\\s().]{8,}\\d)(?!\\d)");
    private static final Pattern US_SSN = Pattern.compile("\\b\\d{3}-\\d{2}-\\d{4}\\b");

    public String normalizeAndValidate(String label, String value, int maxLength, boolean required) {
        if (value == null) {
            if (required) {
                throw new BadRequestException(label + " is required.");
            }
            return null;
        }
        String normalized = CONTROL_CHARS.matcher(value).replaceAll(" ").trim();
        normalized = normalized.replaceAll("\\s{3,}", "  ");
        if (required && normalized.isBlank()) {
            throw new BadRequestException(label + " is required.");
        }
        if (normalized.length() > maxLength) {
            throw new BadRequestException(label + " exceeds the maximum allowed length (" + maxLength + " characters).");
        }
        return normalized;
    }

    /**
     * Minimizes obvious sensitive identifiers before sending text to an external AI provider.
     * This is a safety control, not proof of de-identification.
     */
    public String minimizeSensitiveData(String text) {
        if (text == null || text.isBlank()) {
            return text;
        }
        String redacted = EMAIL.matcher(text).replaceAll("[redacted-email]");
        redacted = US_SSN.matcher(redacted).replaceAll("[redacted-id]");
        redacted = PHONE.matcher(redacted).replaceAll("[redacted-phone]");
        return redacted;
    }
}
