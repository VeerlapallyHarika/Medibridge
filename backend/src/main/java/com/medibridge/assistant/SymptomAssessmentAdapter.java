package com.medibridge.assistant;

import com.medibridge.assessment.SymptomAssessmentDtos;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Adapts assistant conversation input to the existing {@link com.medibridge.assessment.SymptomAssessmentService}
 * contract.
 *
 * <p>The adapter never fills missing clinical fields with guessed values. It reports exactly what
 * is missing so the assistant can ask the patient for it.</p>
 */
@Component
public class SymptomAssessmentAdapter {

    private static final Set<String> VALID_SEVERITIES =
            Set.of("MILD", "MODERATE", "SEVERE", "CRITICAL");

    public Validation validate(String userMessage, AssistantDtos.SymptomContext context) {
        List<String> missingOrInvalid = new ArrayList<>();

        String primarySymptoms = context == null ? null : trimToNull(context.primarySymptoms());
        if (primarySymptoms == null) {
            String message = trimToNull(userMessage);
            if (message != null && message.length() >= 10) {
                primarySymptoms = message;
            }
        }
        if (primarySymptoms == null || primarySymptoms.length() < 10 || primarySymptoms.length() > 4000) {
            missingOrInvalid.add("primarySymptoms");
        }

        String duration = context == null ? null : trimToNull(context.duration());
        if (duration == null || duration.length() < 2 || duration.length() > 120) {
            missingOrInvalid.add("duration");
        }

        String severity = context == null ? null : trimToNull(context.severity());
        if (severity != null) {
            severity = severity.toUpperCase(Locale.ROOT);
            if (!VALID_SEVERITIES.contains(severity)) {
                severity = null;
            }
        }
        if (severity == null) {
            missingOrInvalid.add("severity");
        }

        Integer age = context == null ? null : context.age();
        if (age == null || age < 1 || age > 120) {
            missingOrInvalid.add("age");
        }

        if (context == null || context.redFlagChecklist() == null) {
            missingOrInvalid.add("redFlagChecklist");
        }

        if (!missingOrInvalid.isEmpty()) {
            return new Validation(false, List.copyOf(missingOrInvalid), null);
        }

        SymptomAssessmentDtos.SymptomAssessmentInput input = new SymptomAssessmentDtos.SymptomAssessmentInput(
                primarySymptoms,
                duration,
                severity,
                age,
                trimToNull(context.biologicalSex()),
                trimToNull(context.existingConditions()),
                trimToNull(context.currentMedications()),
                trimToNull(context.allergies()),
                context.redFlagChecklist(),
                Boolean.TRUE
        );
        return new Validation(true, List.of(), input);
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    public record Validation(
            boolean complete,
            List<String> missingFields,
            SymptomAssessmentDtos.SymptomAssessmentInput input
    ) {
    }
}
