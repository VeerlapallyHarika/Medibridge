package com.medibridge.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.medibridge.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Generic OpenAI-compatible chat completions provider.
 *
 * The operator configures AI_BASE_URL as either the provider's OpenAI-compatible base URL
 * (for example https://.../v1beta/openai) or the full chat completions endpoint
 * (for example https://.../v1beta/openai/chat/completions). The provider normalizes the
 * configured value and appends /chat/completions exactly once when needed.
 *
 * No vendor endpoint is invented in code; credentials and URL are environment-provided.
 */
@Component
public class OpenAiCompatibleChatProvider implements AiProvider {

    private static final Logger log = LoggerFactory.getLogger(OpenAiCompatibleChatProvider.class);

    private final ObjectMapper objectMapper;
    private final AppProperties appProperties;

    public OpenAiCompatibleChatProvider(ObjectMapper objectMapper, AppProperties appProperties) {
        this.objectMapper = objectMapper;
        this.appProperties = appProperties;
    }

    @Override
    public String name() {
        return "openai-compatible";
    }

    @Override
    public AiProviderResponse complete(AiProviderRequest request) throws AiProviderException {
        AppProperties.Ai ai = appProperties.getAi();
        if (!ai.isConfigured()) {
            throw new AiProviderException("AI provider is not configured.", false, true);
        }

        ObjectNode payload = objectMapper.createObjectNode();
        payload.put("model", request.model());
        payload.put("temperature", request.temperature());
        // max_tokens is used by OpenAI-compatible endpoints (including Gemini's OpenAI compatibility layer).
        payload.put("max_tokens", request.maxOutputTokens());
        // For thinking-capable models (e.g. Gemini), a low reasoning effort reduces thought-token consumption
        // so structured JSON output fits within the configured output budget.
        if (request.reasoningEffort() != null && !request.reasoningEffort().isBlank()) {
            payload.put("reasoning_effort", request.reasoningEffort().trim());
        }
        ArrayNode messages = payload.putArray("messages");
        for (AiProvider.AiMessage msg : request.messages()) {
            ObjectNode m = messages.addObject();
            m.put("role", msg.role());
            m.put("content", msg.content());
        }
        // Request JSON object response when supported; providers may ignore if unsupported.
        if (request.responseFormatHint() != null && !request.responseFormatHint().isBlank()) {
            ObjectNode responseFormat = payload.putObject("response_format");
            responseFormat.put("type", request.responseFormatHint());
        }

        final String body;
        try {
            body = objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            throw new AiProviderException("Failed to build AI request.", false, false, e);
        }

        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.max(1000, ai.getConnectTimeoutMs())))
                .build();

        URI endpoint = resolveChatCompletionsUri(ai.getBaseUrl());
        HttpRequest httpRequest;
        try {
            httpRequest = HttpRequest.newBuilder()
                    .uri(endpoint)
                    .timeout(Duration.ofMillis(Math.max(1000, ai.getResponseTimeoutMs())))
                    .header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + ai.getApiKey())
                    .POST(HttpRequest.BodyPublishers.ofString(body))
                    .build();
        } catch (IllegalArgumentException e) {
            throw new AiProviderException("AI provider base URL is invalid.", false, true, e);
        }

        try {
            HttpResponse<String> response = client.send(httpRequest, HttpResponse.BodyHandlers.ofString());
            int status = response.statusCode();
            String responseBody = response.body() == null ? "" : response.body();

                        if (status == 401 || status == 403) {
                String providerCode = extractProviderErrorCode(responseBody);
                String providerType = extractProviderErrorType(responseBody);
                log.warn("AI provider rejected credentials (status={}, model={}, errorCode={}, errorType={}).",
                        status, safe(request.model()), safe(providerCode), safe(providerType));
                throw new AiProviderException(
                        "AI provider authentication failed. Check AI_API_KEY configuration.",
                        false, true, false, "AUTH_FAILED");
            }
            if (status == 404) {
                String providerCode = extractProviderErrorCode(responseBody);
                String providerType = extractProviderErrorType(responseBody);
                log.warn("AI provider model or endpoint not found (status={}, model={}, errorCode={}, errorType={}).",
                        status, safe(request.model()), safe(providerCode), safe(providerType));
                throw new AiProviderException(
                        "AI provider endpoint or model was not found. Check AI_BASE_URL and AI_MODEL configuration.",
                        false, true, false, "MODEL_OR_ENDPOINT_NOT_FOUND");
            }
            if (status == 429) {
                String providerCode = extractProviderErrorCode(responseBody);
                String providerType = extractProviderErrorType(responseBody);
                log.warn("AI provider rate limited (status={}, model={}, errorCode={}, errorType={}).",
                        status, safe(request.model()), safe(providerCode), safe(providerType));
                throw new AiProviderException(
                        "AI provider rate limit reached. Please try again shortly.",
                        false, true, false, "RATE_LIMITED");
            }
            if (status == 503) {
                String providerCode = extractProviderErrorCode(responseBody);
                String providerType = extractProviderErrorType(responseBody);
                log.warn("AI provider temporarily overloaded/unavailable (status={}, model={}, errorCode={}, errorType={}).",
                        status, safe(request.model()), safe(providerCode), safe(providerType));
                throw new AiProviderException(
                        "The AI model is temporarily experiencing high demand. No AI-generated medical guidance was produced. Please try again shortly.",
                        false, true, true, "PROVIDER_OVERLOADED");
            }
            if (status == 500 || status == 502 || status == 504) {
                String providerCode = extractProviderErrorCode(responseBody);
                String providerType = extractProviderErrorType(responseBody);
                log.warn("AI provider transient server error (status={}, model={}, errorCode={}, errorType={}).",
                        status, safe(request.model()), safe(providerCode), safe(providerType));
                throw new AiProviderException(
                        "AI provider request failed temporarily (HTTP " + status + "). No AI-generated medical guidance was produced. Please try again.",
                        false, true, true, "PROVIDER_UNAVAILABLE");
            }
            if (status < 200 || status >= 300) {
                String providerCode = extractProviderErrorCode(responseBody);
                String providerType = extractProviderErrorType(responseBody);
                log.warn("AI provider non-success response (status={}, model={}, errorCode={}, errorType={}).",
                        status, safe(request.model()), safe(providerCode), safe(providerType));
                throw new AiProviderException(
                        "AI provider request failed (HTTP " + status + "). No AI-generated medical guidance was produced.",
                        false, true, false, "PROVIDER_ERROR");
            }
            JsonNode root;
            try {
                root = objectMapper.readTree(responseBody);
            } catch (Exception e) {
                log.warn("AI provider returned unreadable JSON (status={}, model={}, bodyLength={}).", status, safe(request.model()), responseBody.length());
                throw new AiProviderException(
                        "AI provider returned an invalid response format. No AI-generated medical guidance was produced.",
                        false, true, false, "INVALID_RESPONSE");
            }

            return parseSuccessResponse(root, status, request);
        } catch (AiProviderException e) {
            throw e;
        } catch (java.net.http.HttpTimeoutException e) {
            log.warn("AI provider request timed out (model={}).", safe(request.model()));
            throw new AiProviderException(
                    "AI provider request timed out. No AI-generated medical guidance was produced.",
                    true, true, true, "TIMEOUT", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AiProviderException(
                    "AI provider request was interrupted. No AI-generated medical guidance was produced.",
                    true, true, false, "INTERRUPTED", e);
        } catch (IOException e) {
            log.warn("AI provider communication error (model={}, type={}).", safe(request.model()), e.getClass().getSimpleName());
            throw new AiProviderException(
                    "AI provider is currently unavailable due to a connection error. No AI-generated medical guidance was produced.",
                    false, true, true, "NETWORK_ERROR", e);
        } catch (Exception e) {
            log.warn("AI provider response handling error (model={}, type={}).", safe(request.model()), e.getClass().getSimpleName());
            throw new AiProviderException(
                    "AI provider returned an invalid response. No AI-generated medical guidance was produced.",
                    false, true, false, "INVALID_RESPONSE", e);
        }
    }

    static URI resolveChatCompletionsUri(String configuredBaseUrl) {
        if (configuredBaseUrl == null || configuredBaseUrl.isBlank()) {
            throw new IllegalArgumentException("AI base URL is blank");
        }
        String trimmed = configuredBaseUrl.trim().replaceAll("/+$", "");
        URI parsed = URI.create(trimmed);
        String path = parsed.getPath() == null ? "" : parsed.getPath().replaceAll("/+$", "");
        if (path.toLowerCase().endsWith("/chat/completions")) {
            return parsed.normalize();
        }
        String newPath = (path.isEmpty() ? "" : path) + "/chat/completions";
        StringBuilder sb = new StringBuilder();
        if (parsed.getScheme() != null) {
            sb.append(parsed.getScheme()).append("://");
        }
        if (parsed.getRawAuthority() != null) {
            sb.append(parsed.getRawAuthority());
        } else if (parsed.getScheme() == null) {
            // Fallback for unusual URI forms; preserve original trimmed value.
            sb.append(trimmed);
            sb.append("/chat/completions");
            return URI.create(sb.toString());
        }
        sb.append(newPath);
        if (parsed.getRawQuery() != null) {
            sb.append('?').append(parsed.getRawQuery());
        }
        if (parsed.getRawFragment() != null) {
            sb.append('#').append(parsed.getRawFragment());
        }
        return URI.create(sb.toString());
    }

    private AiProviderResponse parseSuccessResponse(JsonNode root, int status, AiProviderRequest request) {
        String model = textOrNull(root.path("model"));
        if (model == null || model.isBlank()) {
            model = request.model();
        }

        JsonNode choices = root.path("choices");
        if (!choices.isArray() || choices.isEmpty()) {
            // Some providers return top-level error even with odd status handling; detect it.
            String providerCode = extractProviderErrorCode(root);
            String providerType = extractProviderErrorType(root);
            log.warn("AI provider response missing choices (status={}, model={}, errorCode={}, errorType={}).",
                    status, safe(model), safe(providerCode), safe(providerType));
            throw new AiProviderException("AI provider returned an invalid response structure. No AI-generated medical guidance was produced.", false, true);
        }

        JsonNode choice0 = choices.get(0);
        JsonNode message = choice0.path("message");
        String finishReason = textOrNull(choice0.path("finish_reason"));
        String contentType = describeContentType(message.path("content"));
        String content = extractVisibleContent(message.path("content"));
        String refusal = extractRefusal(message);
        boolean hasToolCalls = message.has("tool_calls") && message.path("tool_calls").isArray() && !message.path("tool_calls").isEmpty();

        Usage usage = extractUsage(root.path("usage"));

        // Safe diagnostics only: no prompts, no content, no secrets.
        log.info("AI provider response (status={}, model={}, finishReason={}, inputTokens={}, outputTokens={}, totalTokens={}, contentType={}, contentLength={}, hasToolCalls={}, hasRefusal={})",
                status, safe(model), safe(finishReason),
                usage.promptTokens, usage.completionTokens, usage.totalTokens,
                contentType, content == null ? 0 : content.length(), hasToolCalls, refusal != null);

        if (content != null && !content.isBlank()) {
            return new AiProviderResponse(content, model, usage.totalTokens);
        }

        // No visible content. Determine actionable reason without fabricating output.
        if (refusal != null && !refusal.isBlank()) {
            log.warn("AI provider refused request (status={}, model={}, finishReason={}, errorCode=refusal).", status, safe(model), safe(finishReason));
            throw new AiProviderException("The AI service declined to generate a response for this request. No AI-generated medical guidance was produced.", false, true);
        }

        if (isContentFilter(finishReason, choice0)) {
            log.warn("AI provider blocked/filtered response (status={}, model={}, finishReason={}, errorCode=content_filter).", status, safe(model), safe(finishReason));
            throw new AiProviderException("The AI service could not return a safe response for this request. No AI-generated medical guidance was produced.", false, true);
        }

        if (isLengthFinish(finishReason) || likelyOutputBudgetExhausted(usage)) {
            log.warn("AI provider exhausted output budget before visible content (status={}, model={}, finishReason={}, inputTokens={}, outputTokens={}, totalTokens={}, contentType={}, contentLength=0, errorCode=output_budget_exhausted).",
                    status, safe(model), safe(finishReason), usage.promptTokens, usage.completionTokens, usage.totalTokens, contentType);
            throw new AiProviderException(
                    "The AI service exhausted its output budget before producing a visible response (this can happen when model reasoning uses the token budget). "
                            + "No AI-generated medical guidance was produced. Try again, or increase AI_MAX_OUTPUT_TOKENS / lower AI_REASONING_EFFORT.",
                    false, true);
        }

        if (hasToolCalls) {
            log.warn("AI provider returned tool calls without visible text (status={}, model={}, finishReason={}, errorCode=tool_call_without_content).", status, safe(model), safe(finishReason));
            throw new AiProviderException("The AI service returned an unsupported response type. No AI-generated medical guidance was produced.", false, true);
        }

        if (choice0.has("error") || root.has("error")) {
            String providerCode = extractProviderErrorCode(root);
            String providerType = extractProviderErrorType(root);
            log.warn("AI provider returned error payload (status={}, model={}, finishReason={}, errorCode={}, errorType={}).",
                    status, safe(model), safe(finishReason), safe(providerCode), safe(providerType));
            throw new AiProviderException("The AI service returned an error response. No AI-generated medical guidance was produced.", false, true);
        }

        log.warn("AI provider returned empty visible content (status={}, model={}, finishReason={}, inputTokens={}, outputTokens={}, totalTokens={}, contentType={}, contentLength=0, errorCode=empty_content).",
                status, safe(model), safe(finishReason), usage.promptTokens, usage.completionTokens, usage.totalTokens, contentType);
        throw new AiProviderException("The AI service returned an empty response. No AI-generated medical guidance was produced.", false, true);
    }

    private String extractVisibleContent(JsonNode contentNode) {
        if (contentNode == null || contentNode.isMissingNode() || contentNode.isNull()) {
            return null;
        }
        if (contentNode.isTextual()) {
            String text = contentNode.asText();
            return text == null || text.isBlank() ? null : text;
        }
        if (contentNode.isArray()) {
            StringBuilder sb = new StringBuilder();
            for (JsonNode part : contentNode) {
                if (part == null || part.isNull() || part.isMissingNode()) continue;
                // Common OpenAI-compatible shapes: {"type":"text","text":"..."}, {"type":"output_text","text":"..."}
                String type = textOrNull(part.path("type"));
                if (type != null) {
                    String t = type.toLowerCase();
                    if (t.contains("thought") || t.contains("reasoning")) {
                        // Never treat hidden reasoning/thought metadata as user-facing output.
                        continue;
                    }
                }
                String text = textOrNull(part.path("text"));
                if (text == null) {
                    text = textOrNull(part.path("content"));
                }
                // Some providers nest text as {text:{value:"..."}}
                if (text == null && part.path("text").isObject()) {
                    text = textOrNull(part.path("text").path("value"));
                }
                if (text != null && !text.isBlank()) {
                    if (sb.length() > 0) sb.append('\n');
                    sb.append(text);
                } else if (part.isTextual()) {
                    String raw = part.asText();
                    if (raw != null && !raw.isBlank()) {
                        if (sb.length() > 0) sb.append('\n');
                        sb.append(raw);
                    }
                }
            }
            String joined = sb.toString().trim();
            return joined.isEmpty() ? null : joined;
        }
        // Unknown shape: do not guess; treat as no visible content.
        return null;
    }

    private String describeContentType(JsonNode contentNode) {
        if (contentNode == null || contentNode.isMissingNode() || contentNode.isNull()) return "missing";
        if (contentNode.isTextual()) return "string";
        if (contentNode.isArray()) return "array";
        if (contentNode.isObject()) return "object";
        return contentNode.getNodeType().name().toLowerCase();
    }

    private String extractRefusal(JsonNode message) {
        if (message == null || message.isMissingNode()) return null;
        String refusal = textOrNull(message.path("refusal"));
        if (refusal != null && !refusal.isBlank()) return refusal;
        // Some providers may place refusal differently; keep minimal/safe.
        return null;
    }

    private boolean isLengthFinish(String finishReason) {
        if (finishReason == null) return false;
        String fr = finishReason.trim().toLowerCase();
        return "length".equals(fr) || "max_tokens".equals(fr) || "max_output_tokens".equals(fr);
    }

    private boolean isContentFilter(String finishReason, JsonNode choice0) {
        if (finishReason != null) {
            String fr = finishReason.trim().toLowerCase();
            if (fr.contains("content_filter") || fr.contains("safety") || fr.contains("blocked") || fr.contains("recitation")) {
                return true;
            }
        }
        // Defensive: some providers include safety/blocking metadata on the choice.
        JsonNode safety = choice0.path("safetyRatings");
        if (safety.isArray() && !safety.isEmpty()) {
            // presence alone isn't a block; only treat as blocked when finish reason indicates it.
            return false;
        }
        return false;
    }

    private boolean likelyOutputBudgetExhausted(Usage usage) {
        // Heuristic: completion tokens consumed but no visible content was returned.
        // We only use this as supporting evidence when finish_reason is missing/ambiguous.
        return usage.completionTokens != null && usage.completionTokens > 0 && usage.totalTokens != null && usage.promptTokens != null
                && usage.completionTokens >= Math.max(64, usage.totalTokens - usage.promptTokens);
    }

    private Usage extractUsage(JsonNode usageNode) {
        if (usageNode == null || usageNode.isMissingNode() || usageNode.isNull() || !usageNode.isObject()) {
            return new Usage(null, null, null);
        }
        Integer prompt = intOrNull(usageNode, "prompt_tokens");
        Integer completion = intOrNull(usageNode, "completion_tokens");
        Integer total = intOrNull(usageNode, "total_tokens");

        // Fallbacks for alternate naming shapes.
        if (prompt == null) prompt = intOrNull(usageNode, "input_tokens");
        if (completion == null) completion = intOrNull(usageNode, "output_tokens");
        return new Usage(prompt, completion, total);
    }

    private Integer intOrNull(JsonNode node, String field) {
        if (node == null || !node.has(field) || node.get(field).isNull() || node.get(field).isMissingNode()) return null;
        JsonNode v = node.get(field);
        if (v.isNumber()) return v.asInt();
        if (v.isTextual()) {
            try { return Integer.parseInt(v.asText().trim()); } catch (Exception ignored) { return null; }
        }
        return null;
    }

    private static String textOrNull(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) return null;
        if (!node.isTextual()) {
            // Avoid coercing objects/arrays into misleading strings.
            return null;
        }
        String v = node.asText();
        return v == null || v.isBlank() ? null : v;
    }

    private String extractProviderErrorCode(String responseBody) {
        JsonNode root = parseErrorResponse(responseBody);
        return extractProviderErrorCode(root);
    }

    /**
     * Prefer the semantic provider status/type over the numeric HTTP code. Gemini, for example,
     * returns error.code=400 together with error.status=INVALID_ARGUMENT; the latter is the useful
     * diagnostic for operators.
     */
    static String extractProviderErrorCode(JsonNode root) {
        JsonNode err = errorNode(root);
        return firstSafeCode(err, "status", "type", "code");
    }

    private String extractProviderErrorType(String responseBody) {
        JsonNode root = parseErrorResponse(responseBody);
        return extractProviderErrorType(root);
    }

    static String extractProviderErrorType(JsonNode root) {
        JsonNode err = errorNode(root);
        return firstSafeCode(err, "type", "status", "code");
    }

    private JsonNode parseErrorResponse(String responseBody) {
        if (responseBody == null || responseBody.isBlank()) return null;
        try {
            return objectMapper.readTree(responseBody);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static JsonNode errorNode(JsonNode root) {
        if (root == null || root.isMissingNode() || root.isNull()) {
            return null;
        }

        // Gemini may wrap errors in a top-level JSON array.
        JsonNode candidate = root.isArray() && !root.isEmpty()
                ? root.get(0)
                : root;

        if (candidate == null || !candidate.isObject()) {
            return null;
        }

        JsonNode err = candidate.path("error");

        if (err.isMissingNode() || err.isNull()) {
            return null;
        }

        return err;
    }

    private static String firstSafeCode(JsonNode node, String... fields) {
        if (node == null) {
            return null;
        }

        for (String field : fields) {
            JsonNode valueNode = node.path(field);

            String value = valueNode.isNumber()
                    ? String.valueOf(valueNode.asInt())
                    : textOrNull(valueNode);

            value = sanitizeCode(value);

            if (value != null) {
                return value;
            }
        }

        return null;
    }

    private static String sanitizeCode(String code) {
        if (code == null) return null;
        String cleaned = code.trim();
        if (cleaned.length() > 60) cleaned = cleaned.substring(0, 60);
        // keep safe chars only
        cleaned = cleaned.replaceAll("[^A-Za-z0-9_\\-.]", "");
        return cleaned.isBlank() ? null : cleaned;
    }

    private String safe(String value) {
        if (value == null) return "unknown";
        String cleaned = value.replaceAll("[\\r\\n\\t]", " ").trim();
        if (cleaned.length() > 120) cleaned = cleaned.substring(0, 120) + "...";
        return cleaned.isEmpty() ? "unknown" : cleaned;
    }

    private record Usage(Integer promptTokens, Integer completionTokens, Integer totalTokens) {}
}
