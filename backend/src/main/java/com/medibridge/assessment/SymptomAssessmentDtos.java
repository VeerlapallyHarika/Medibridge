package com.medibridge.assessment;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;

public final class SymptomAssessmentDtos {

    private SymptomAssessmentDtos() {}

    public record RedFlagChecklist(
            boolean chestPainOrPressure,
            boolean difficultyBreathing,
            boolean suddenWeaknessOrNumbness,
            boolean severeBleeding,
            boolean lossOfConsciousness,
            boolean suicidalOrSelfHarmThoughts
    ) {}

    public record SymptomAssessmentInput(
            @NotBlank(message = "Primary symptoms description is required") @Size(min = 10, max = 4000) String primarySymptoms,
            @NotBlank(message = "Symptom duration is required") @Size(min = 2, max = 120) String duration,
            @NotBlank(message = "Severity is required") String severity,
            @NotNull(message = "Age is required") @Min(value = 1, message = "Age must be between 1 and 120") @Max(value = 120, message = "Age must be between 1 and 120") Integer age,
            String biologicalSex,
            String existingConditions,
            String currentMedications,
            String allergies,
            @NotNull @Valid RedFlagChecklist redFlagChecklist,
            Boolean aiProcessingConsentGranted
    ) {}

    public record SymptomReasoningFactor(
            String factor,
            String impact,
            String explanation
    ) {}

    public record SymptomAssessmentResult(
            String sessionId,
            Instant createdAt,
            String urgencyLevel,
            boolean emergencyAlertTriggered,
            String emergencyGuidance,
            String summary,
            List<SymptomReasoningFactor> explainableFactors,
            List<String> recommendedSpecialties,
            List<String> recommendedNextSteps,
            List<String> questionsForDoctor,
            String uncertaintyNotes,
            String disclaimer
    ) {}

    public record SymptomSessionSummary(
            String sessionId,
            String primarySymptoms,
            String severity,
            String urgencyLevel,
            Instant createdAt
    ) {}
}
