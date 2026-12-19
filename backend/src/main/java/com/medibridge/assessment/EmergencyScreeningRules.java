package com.medibridge.assessment;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Deterministic emergency warning-sign screening shared by the existing symptom workflow and the
 * assistant safety agent.
 *
 * <p>These rules are intentionally local and non-AI. They are a safety escalation aid, not a
 * diagnosis, and they cannot rule out an emergency. Any change to these rules changes clinical
 * safety behavior and must be reviewed carefully.</p>
 */
public final class EmergencyScreeningRules {

    private EmergencyScreeningRules() {
    }

    public static ScreeningResult screen(String primarySymptoms,
                                         String severity,
                                         SymptomAssessmentDtos.RedFlagChecklist checklist) {
        boolean chestPainOrPressure = checklist != null && checklist.chestPainOrPressure();
        boolean difficultyBreathing = checklist != null && checklist.difficultyBreathing();
        boolean suddenWeaknessOrNumbness = checklist != null && checklist.suddenWeaknessOrNumbness();
        boolean severeBleeding = checklist != null && checklist.severeBleeding();
        boolean lossOfConsciousness = checklist != null && checklist.lossOfConsciousness();
        boolean suicidalOrSelfHarmThoughts = checklist != null && checklist.suicidalOrSelfHarmThoughts();
        return screen(primarySymptoms, severity, chestPainOrPressure, difficultyBreathing,
                suddenWeaknessOrNumbness, severeBleeding, lossOfConsciousness, suicidalOrSelfHarmThoughts);
    }

    public static ScreeningResult screen(String primarySymptoms,
                                         String severity,
                                         boolean chestPainOrPressure,
                                         boolean difficultyBreathing,
                                         boolean suddenWeaknessOrNumbness,
                                         boolean severeBleeding,
                                         boolean lossOfConsciousness,
                                         boolean suicidalOrSelfHarmThoughts) {
        List<String> triggers = new ArrayList<>();
        if (chestPainOrPressure) triggers.add("chest pain or pressure");
        if (difficultyBreathing) triggers.add("severe difficulty breathing");
        if (suddenWeaknessOrNumbness) triggers.add("sudden weakness, numbness, or possible stroke sign");
        if (severeBleeding) triggers.add("severe or uncontrolled bleeding");
        if (lossOfConsciousness) triggers.add("loss of consciousness, fainting, or seizure");
        if (suicidalOrSelfHarmThoughts) triggers.add("thoughts of self-harm or immediate crisis");

        String text = primarySymptoms == null ? "" : primarySymptoms.toLowerCase(Locale.ROOT);
        // Conservative keyword signals only as SUPPORTING evidence (not the sole trigger except explicit critical phrases).
        if (containsAny(text, "can't breathe", "cannot breathe", "shortness of breath at rest", "gasping for air",
                "difficulty breathing", "trouble breathing", "hard to breathe", "shortness of breath", "breathing difficulty")) {
            addUnique(triggers, "reported breathing difficulty");
        }
        if (containsAny(text, "chest pain", "chest pressure", "pressure in chest")) {
            addUnique(triggers, "reported chest pain/pressure");
        }
        if (containsAny(text, "face droop", "slurred speech", "one side weak", "sudden weakness")) {
            addUnique(triggers, "reported possible stroke warning sign");
        }
        if (containsAny(text, "passed out", "unconscious", "fainted", "seizure")) {
            addUnique(triggers, "reported loss of consciousness/seizure");
        }
        if (containsAny(text, "severe bleeding", "won't stop bleeding", "wont stop bleeding")) {
            addUnique(triggers, "reported severe bleeding");
        }
        if (containsAny(text, "anaphylaxis", "throat swelling", "swelling of throat", "severe allergic")) {
            addUnique(triggers, "reported severe allergic reaction sign");
        }

        boolean emergency = !triggers.isEmpty() || "CRITICAL".equals(severity);
        if ("CRITICAL".equals(severity) && triggers.isEmpty()) {
            triggers.add("patient-reported CRITICAL severity");
        }
        return new ScreeningResult(emergency, List.copyOf(triggers));
    }

    private static boolean containsAny(String haystack, String... needles) {
        for (String n : needles) {
            if (haystack.contains(n)) return true;
        }
        return false;
    }

    private static void addUnique(List<String> list, String value) {
        if (!list.contains(value)) list.add(value);
    }

    public record ScreeningResult(boolean emergencyTriggered, List<String> triggers) {
    }
}
