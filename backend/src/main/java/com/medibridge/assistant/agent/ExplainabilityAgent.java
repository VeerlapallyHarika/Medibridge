package com.medibridge.assistant.agent;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Deterministic explainability agent.
 *
 * <p>Produces a user-facing evidence/reasoning summary, uncertainty, and limitations from actual
 * agent outputs already produced for the same run. It does not expose chain-of-thought and does not
 * call an LLM.</p>
 */
@Component
public class ExplainabilityAgent implements AssistantAgent {

    @Override
    public AssistantAgentType type() {
        return AssistantAgentType.EXPLAINABILITY;
    }

    @Override
    public Set<AssistantCapability> capabilities() {
        return Set.of(AssistantCapability.EXPLANATION);
    }

    @Override
    public boolean supports(AssistantAgentRequest request) {
        if (request.requestedCapabilities().contains(AssistantCapability.EXPLANATION)) {
            return true;
        }
        String msg = request.userMessage() == null ? "" : request.userMessage().toLowerCase(Locale.ROOT);
        return msg.contains("why") || msg.contains("explain") || msg.contains("how sure")
                || msg.contains("uncertain") || msg.contains("evidence") || msg.contains("limitation")
                || msg.contains("reason");
    }

    @Override
    public AssistantAgentResult execute(AssistantAgentRequest request) {
        long start = System.nanoTime();

        @SuppressWarnings("unchecked")
        List<AssistantAgentResult> priorResults = request.patientContext().get("priorAgentResults") instanceof List<?> list
                ? (List<AssistantAgentResult>) list : List.of();

        List<Map<String, Object>> evidence = new ArrayList<>();
        LinkedHashSet<String> limitations = new LinkedHashSet<>();
        LinkedHashSet<String> uncertainties = new LinkedHashSet<>();
        List<String> reasoningSummary = new ArrayList<>();
        List<String> usedAgents = new ArrayList<>();

        for (AssistantAgentResult r : priorResults) {
            if (r == null || r.agentType() == AssistantAgentType.SAFETY || r.agentType() == AssistantAgentType.EXPLAINABILITY) {
                continue;
            }
            usedAgents.add(r.agentType().name());
            reasoningSummary.add(r.agentType().name() + ": " + safe(r.summary()));

            if (r.limitations() != null) {
                limitations.addAll(r.limitations());
            }
            // collect evidence from structured output when present
            Object ev = r.structuredOutput().get("evidence");
            if (ev instanceof List<?> evList) {
                for (Object item : evList) {
                    if (item instanceof Map<?, ?> map) {
                        Map<String, Object> copy = new LinkedHashMap<>();
                        map.forEach((k, v) -> copy.put(String.valueOf(k), v));
                        evidence.add(copy);
                    }
                }
            }
            // report grounded metrics become evidence summary
            if (r.agentType() == AssistantAgentType.REPORT_ANALYSIS) {
                Object metrics = r.structuredOutput().get("extractedMetrics");
                if (metrics instanceof List<?> metricList && metricList.isEmpty()) {
                    uncertainties.add("No extracted report metrics were available for explanation.");
                }
                Object status = r.structuredOutput().get("analysisStatus");
                if (status != null && !"COMPLETED".equals(String.valueOf(status))) {
                    uncertainties.add("Report analysis status was " + status + "; extracted data may be incomplete.");
                }
            }
            if (r.agentType() == AssistantAgentType.SYMPTOM_ANALYSIS) {
                Object u = r.structuredOutput().get("uncertaintyNotes");
                if (u instanceof String s && !s.isBlank()) {
                    uncertainties.add(s);
                } else if (u instanceof List<?> list) {
                    for (Object item : list) { if (item != null && !String.valueOf(item).isBlank()) uncertainties.add(String.valueOf(item)); }
                }
                uncertainties.add("Symptom guidance is based only on information you provided and is not a diagnosis.");
            }
            if (r.agentType() == AssistantAgentType.KNOWLEDGE_RETRIEVAL) {
                Object sources = r.structuredOutput().get("sources");
                if (sources instanceof List<?> sourceList) {
                    int n = 0;
                    for (Object item : sourceList) {
                        if (item instanceof Map<?, ?> map && n < 5) {
                            Map<String, Object> evItem = new LinkedHashMap<>();
                            evItem.put("type", "SOURCE");
                            evItem.put("name", map.get("name"));
                            evItem.put("url", map.get("url"));
                            evItem.put("publisher", map.get("publisher"));
                            evidence.add(evItem);
                            n++;
                        }
                    }
                }
            }
            if (r.status() == AssistantAgentResultStatus.FAILED) {
                uncertainties.add(r.agentType().name() + " was unavailable or failed; its output was not used as clinical evidence.");
            }
            if (r.status() == AssistantAgentResultStatus.BLOCKED) {
                uncertainties.add(r.agentType().name() + " was blocked (missing required input or consent); no fabricated output was used.");
            }
        }

        if (reasoningSummary.isEmpty()) {
            reasoningSummary.add("Only local safety screening was applied; no specialist AI/report evidence was used.");
        }
        limitations.add("This explanation summarizes available evidence and system limitations; it is not clinical validation.");
        limitations.add("No hidden chain-of-thought is exposed; only user-visible evidence and limitations are shown.");
        if (uncertainties.isEmpty()) {
            uncertainties.add("Confidence is limited because this is not a clinical examination and may be based on incomplete information.");
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("reasoningSummary", reasoningSummary);
        out.put("evidence", evidence);
        out.put("uncertainties", new ArrayList<>(uncertainties));
        out.put("limitations", new ArrayList<>(limitations));
        out.put("explainedAgents", usedAgents);
        out.put("aiUsed", false);

        String summary = "Explanation: based on " + (usedAgents.isEmpty() ? "local safety screening only" : String.join(", ", usedAgents))
                + ". Evidence and limitations are shown; no diagnosis or clinical validation is claimed.";

        return new AssistantAgentResult(
                type(),
                AssistantAgentResultStatus.SUCCEEDED,
                summary,
                out,
                new ArrayList<>(limitations),
                List.of(),
                Math.max(1L, (System.nanoTime() - start) / 1_000_000L),
                null
        );
    }

    private static String safe(String v) {
        if (v == null) return "";
        return v.length() > 300 ? v.substring(0, 300) + "..." : v;
    }
}
