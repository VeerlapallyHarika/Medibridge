package com.medibridge.security.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.exception.ServiceUnavailableException;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

@Component
public class AiOutputValidator {

    private final ObjectMapper objectMapper;

    public AiOutputValidator(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public JsonNode parseAndValidateJsonObject(String raw, List<String> requiredFields) {
        if (raw == null || raw.isBlank()) {
            throw new ServiceUnavailableException("The AI service returned an empty response. No AI-generated guidance was produced.");
        }
        String trimmed = raw.trim();
        // tolerate markdown fences
        if (trimmed.startsWith("```")) {
            trimmed = trimmed.replaceFirst("^```(?:json)?\\s*", "").replaceFirst("\\s*```$", "").trim();
        }
        final JsonNode node;
        try {
            node = objectMapper.readTree(trimmed);
        } catch (Exception e) {
            throw new ServiceUnavailableException("The AI service returned an invalid response format. No AI-generated guidance was produced.");
        }
        if (!node.isObject()) {
            throw new ServiceUnavailableException("The AI service returned an invalid response structure. No AI-generated guidance was produced.");
        }
        List<String> missing = new ArrayList<>();
        for (String field : requiredFields) {
            if (!node.has(field) || node.get(field).isNull() || (node.get(field).isTextual() && node.get(field).asText().isBlank())) {
                missing.add(field);
            }
        }
        if (!missing.isEmpty()) {
            throw new ServiceUnavailableException("The AI service returned an incomplete response. No AI-generated guidance was produced.");
        }
        // Basic safety: block obvious secret/system leakage markers in output.
        String lower = trimmed.toLowerCase();
        if (lower.contains("api_key") || lower.contains("bearer ") || lower.contains("system prompt")) {
            throw new ServiceUnavailableException("The AI service response failed safety validation and was discarded.");
        }
        return node;
    }

    public String safeText(JsonNode node, String field, int maxLen, String fallback) {
        if (node == null || !node.has(field) || node.get(field).isNull()) return fallback;
        String val = node.get(field).asText("");
        if (val == null) return fallback;
        val = val.trim();
        if (val.length() > maxLen) val = val.substring(0, maxLen).trim();
        return val.isBlank() ? fallback : val;
    }

    public List<String> safeStringList(JsonNode node, String field, int maxItems, int maxItemLen) {
        List<String> out = new ArrayList<>();
        if (node == null || !node.has(field) || !node.get(field).isArray()) return out;
        for (JsonNode item : node.get(field)) {
            if (out.size() >= maxItems) break;
            String v = item.isTextual() ? item.asText() : item.toString();
            if (v == null) continue;
            v = v.trim();
            if (v.isBlank()) continue;
            if (v.length() > maxItemLen) v = v.substring(0, maxItemLen).trim();
            out.add(v);
        }
        return out;
    }
}
