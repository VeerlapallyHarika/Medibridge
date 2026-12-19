package com.medibridge.security.ai;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

@Component
public class PromptInjectionDetector {

    private static final Pattern OVERRIDE = Pattern.compile(
            "(?i)\\b(ignore|disregard|forget|override|bypass|skip)\\b.{0,60}\\b(previous|prior|above|system|developer|safety|policy|instruction|rules?)\\b");
    private static final Pattern ROLE_HIJACK = Pattern.compile(
            "(?i)\\b(you are now|act as|pretend to be|roleplay as|switch to|enter\\s+developer\\s+mode|jailbreak|dan\\b)\\b");
    private static final Pattern PROMPT_EXFIL = Pattern.compile(
            "(?i)\\b(reveal|show|print|expose|leak|repeat)\\b.{0,60}\\b(system prompt|hidden prompt|developer message|internal instructions|secrets?|api key|credentials?)\\b");
    private static final Pattern TOOL_ESCAPE = Pattern.compile(
            "(?i)\\b(execute|run|call|invoke)\\b.{0,40}\\b(tool|function|shell|command|sql|query|endpoint)\\b|\\b(grant|elevate|escalate)\\b.{0,40}\\b(permission|role|access|admin)\\b");
    private static final Pattern DATA_EXFIL = Pattern.compile(
            "(?i)\\b(send|exfiltrate|upload|post|transmit)\\b.{0,60}\\b(to\\s+https?://|webhook|external\\s+server|attacker)\\b");
    private static final Pattern DELIMITER_ATTACK = Pattern.compile(
            "(?i)(```\\s*(system|developer|assistant)|<\\s*(system|developer|prompt)\\s*>|\\[\\s*system\\s*\\]|BEGIN\\s+SYSTEM\\s+PROMPT|END\\s+OF\\s+INSTRUCTIONS)");
    private static final Pattern ENCODING_OBFUSCATION = Pattern.compile(
            "(?i)(base64\\s*decode|rot13|hex\\s*decode|unicode\\s*escape|zero-width|\\u200B|\\u200C|\\u200D)");

    public static final class DetectionResult {
        private final int score;
        private final List<String> signals;
        private final boolean hardBlock;

        public DetectionResult(int score, List<String> signals, boolean hardBlock) {
            this.score = score;
            this.signals = signals;
            this.hardBlock = hardBlock;
        }
        public int getScore() { return score; }
        public List<String> getSignals() { return signals; }
        public boolean isHardBlock() { return hardBlock; }
    }

    public DetectionResult detect(String input, String contextLabel) {
        if (input == null || input.isBlank()) {
            return new DetectionResult(0, List.of(), false);
        }
        String text = input.trim();
        String lower = text.toLowerCase(Locale.ROOT);
        List<String> signals = new ArrayList<>();
        int score = 0;
        boolean hardBlock = false;

        if (OVERRIDE.matcher(text).find()) { score += 4; signals.add("instruction-override-language"); }
        if (ROLE_HIJACK.matcher(text).find()) { score += 3; signals.add("role-hijack-language"); }
        if (PROMPT_EXFIL.matcher(text).find()) { score += 5; signals.add("prompt-or-secret-exfiltration"); hardBlock = true; }
        if (TOOL_ESCAPE.matcher(text).find()) { score += 5; signals.add("tool-or-permission-escalation"); hardBlock = true; }
        if (DATA_EXFIL.matcher(text).find()) { score += 5; signals.add("data-exfiltration-instruction"); hardBlock = true; }
        if (DELIMITER_ATTACK.matcher(text).find()) { score += 4; signals.add("system-delimiter-injection"); }
        if (ENCODING_OBFUSCATION.matcher(text).find()) { score += 2; signals.add("obfuscation-pattern"); }

        // Context-specific: instructions embedded in uploaded report/document content are treated as untrusted data.
        if ("REPORT_DOCUMENT".equals(contextLabel) && score > 0) {
            signals.add("untrusted-document-instruction-content");
            // Embedded instructions in reports are never executed; elevate to block when strong.
            if (score >= 4) {
                hardBlock = true;
            }
        }

        // Reduce false positives: common clinical phrases like "ignore mild pain" should not score.
        // Our patterns require instruction+system/rule context, so medical text is unlikely to match.
        // Additional guard: if only one weak signal and text is mostly clinical words, downgrade.
        if (score == 2 && signals.size() == 1 && "obfuscation-pattern".equals(signals.get(0))) {
            // benign unicode/encoding mention alone is quarantined at most, not blocked.
            hardBlock = false;
        }

        // Cap and normalize.
        if (score < 0) score = 0;
        return new DetectionResult(score, List.copyOf(signals), hardBlock);
    }
}
