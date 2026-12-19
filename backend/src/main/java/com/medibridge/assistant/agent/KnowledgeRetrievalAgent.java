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
 * Deterministic knowledge-retrieval agent.
 *
 * <p>Returns only curated, traceable medical sources (name + URL + publisher). It never fabricates
 * sources, never calls an LLM, and never presents retrieved links as clinical validation.</p>
 */
@Component
public class KnowledgeRetrievalAgent implements AssistantAgent {

    private static final List<KnowledgeSource> SOURCES = KnowledgeSource.curated();

    @Override
    public AssistantAgentType type() {
        return AssistantAgentType.KNOWLEDGE_RETRIEVAL;
    }

    @Override
    public Set<AssistantCapability> capabilities() {
        return Set.of(AssistantCapability.KNOWLEDGE_RETRIEVAL);
    }

    @Override
    public boolean supports(AssistantAgentRequest request) {
        if (request.requestedCapabilities().contains(AssistantCapability.KNOWLEDGE_RETRIEVAL)) {
            return true;
        }
        String text = request.userMessage().toLowerCase(Locale.ROOT);
        for (KnowledgeSource source : SOURCES) {
            for (String token : source.topic().toLowerCase(Locale.ROOT).split("\\s+")) {
                if (token.length() >= 4 && text.contains(token)) {
                    return true;
                }
            }
        }
        return false;
    }

    @Override
    public AssistantAgentResult execute(AssistantAgentRequest request) {
        long start = System.nanoTime();
        String text = ((request.userMessage() == null ? "" : request.userMessage()) + " " + contextText(request))
                .toLowerCase(Locale.ROOT);

        List<Map<String, String>> matched = new ArrayList<>();
        LinkedHashSet<String> seenUrls = new LinkedHashSet<>();
        for (KnowledgeSource source : SOURCES) {
            if (matches(text, source) && seenUrls.add(source.url())) {
                Map<String, String> item = new LinkedHashMap<>();
                item.put("name", source.name());
                item.put("url", source.url());
                item.put("publisher", source.publisher());
                matched.add(item);
            }
            if (matched.size() >= 5) {
                break;
            }
        }

        // Safe fallback: if nothing matched, provide general trusted entry points (not fabricated).
        if (matched.isEmpty()) {
            matched.add(sourceMap("MedlinePlus - Health Topics", "https://medlineplus.gov/healthtopics.html", "MedlinePlus / National Library of Medicine"));
            matched.add(sourceMap("World Health Organization - Health Topics", "https://www.who.int/health-topics", "World Health Organization (WHO)"));
        }

        Map<String, Object> output = new LinkedHashMap<>();
        output.put("sources", matched);
        output.put("sourceCount", matched.size());
        output.put("retrievalMode", "CURATED_TRACEABLE_SOURCES");
        output.put("aiUsed", false);

        List<String> limitations = List.of(
                "Sources are curated trusted references selected by keyword match; they may not cover your specific situation.",
                "Source links are provided for information only and are not clinical validation of this response.",
                "Open and review sources directly; do not rely on this summary as a substitute for professional care."
        );

        String summary = matched.isEmpty()
                ? "No specific trusted sources matched this request."
                : "Trusted health information sources relevant to your request (review original pages for full context).";

        long latencyMs = Math.max(1L, (System.nanoTime() - start) / 1_000_000L);
        return new AssistantAgentResult(
                type(),
                AssistantAgentResultStatus.SUCCEEDED,
                summary,
                output,
                limitations,
                List.of(),
                latencyMs,
                null
        );
    }

    private boolean matches(String text, KnowledgeSource source) {
        for (String token : source.topic().toLowerCase(Locale.ROOT).split("\\s+")) {
            String t = token.trim();
            if (t.length() < 4) continue;
            if (text.contains(t)) return true;
        }
        // also match display name tokens
        for (String token : source.name().toLowerCase(Locale.ROOT).split("\\s+")) {
            String t = token.replaceAll("[^a-z0-9]", "");
            if (t.length() < 5) continue;
            if (text.contains(t)) return true;
        }
        return false;
    }

    private String contextText(AssistantAgentRequest request) {
        Object ctx = request.patientContext().get("reportContext");
        if (ctx instanceof String s) return s;
        return "";
    }

    private Map<String, String> sourceMap(String name, String url, String publisher) {
        Map<String, String> item = new LinkedHashMap<>();
        item.put("name", name);
        item.put("url", url);
        item.put("publisher", publisher);
        return item;
    }
}
