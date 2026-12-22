package com.medibridge.ai;

import com.medibridge.config.AppProperties;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ServiceUnavailableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Central AI gateway. Enforces configuration checks, request limits, rate limits,
 * safe retries, and provider selection. Business services must not call providers directly.
 */
@Service
public class AiGatewayService {

    private static final Logger log = LoggerFactory.getLogger(AiGatewayService.class);

    private final AppProperties appProperties;
    private final List<AiProvider> providers;
    private final Map<String, Deque<Long>> rateBuckets = new ConcurrentHashMap<>();

    public AiGatewayService(AppProperties appProperties, List<AiProvider> providers) {
        this.appProperties = appProperties;
        this.providers = providers;
    }

    public boolean isConfigured() {
        return appProperties.getAi().isConfigured() && resolveProvider() != null;
    }

    public String configuredModel() {
        return appProperties.getAi().getModel();
    }

    public void assertConfigured() {
        if (!appProperties.getAi().isConfigured()) {
            throw new ServiceUnavailableException(
                    "AI service is not configured. An administrator must set AI_PROVIDER, AI_BASE_URL, AI_MODEL, and AI_API_KEY before AI-assisted features can run.");
        }
        if (resolveProvider() == null) {
            throw new ServiceUnavailableException(
                    "AI service is not available: the configured AI_PROVIDER is not supported by this deployment.");
        }
    }

    public AiProvider.AiProviderResponse complete(String userId, List<AiProvider.AiMessage> messages, String featureName) {
        assertConfigured();
        enforceRateLimit(userId, featureName);
        enforceInputSize(messages);

        AppProperties.Ai ai = appProperties.getAi();
        AiProvider provider = resolveProvider();
        int maxAttempts = Math.max(1, Math.min(ai.getMaxRetries() + 1, 4));
        // Cap to a sane upper bound while allowing configured budgets (Gemini thinking models may consume tokens for thoughts).
        int maxOutputTokens = Math.max(256, Math.min(ai.getMaxOutputTokens(), 8192));
        String reasoningEffort = ai.getReasoningEffort() == null ? "" : ai.getReasoningEffort().trim().toLowerCase();

        AiProvider.AiProviderRequest request = new AiProvider.AiProviderRequest(
                ai.getModel().trim(),
                messages,
                maxOutputTokens,
                0.1,
                "json_object",
                reasoningEffort
        );

        AiProviderException last = null;
        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                return provider.complete(request);
            } catch (AiProviderException e) {
                last = e;
                // Retry only transient failures (timeouts, network errors, HTTP 500/502/503/504 high-demand spikes).
                // Never retry auth (401/403), model-not-found (404), rate-limit (429), or invalid-response errors.
                boolean retryable = e.isRetryable() || e.isTimeout();
                if (retryable && attempt < maxAttempts) {
                    long backoffMs = Math.min(2000L, 400L * attempt * attempt);
                    log.info("Retrying AI request after transient failure (attempt {}/{}, backoffMs={}, feature={}, model={}, errorCode={}).",
                            attempt, maxAttempts, backoffMs, featureName, ai.getModel().trim(),
                            e.getErrorCode() == null ? "transient" : e.getErrorCode());
                    try {
                        Thread.sleep(backoffMs);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                    continue;
                }
                log.warn("AI request failed (attempt {}/{}, feature={}, model={}, errorCode={}, retryable={}).",
                        attempt, maxAttempts, featureName, ai.getModel().trim(),
                        e.getErrorCode() == null ? "unknown" : e.getErrorCode(), retryable);
                break;
            }
        }

        if (last != null && last.isTimeout()) {
            throw new ServiceUnavailableException("The AI service timed out. Please try again. No AI-generated medical guidance was produced.");
        }
        if (last != null && last.isClientSafe()) {
            throw new ServiceUnavailableException(last.getMessage());
        }
        throw new ServiceUnavailableException("The AI service is temporarily unavailable. No AI-generated medical guidance was produced.");
    }

    private AiProvider resolveProvider() {
        String configured = appProperties.getAi().getProvider();
        if (configured == null || configured.isBlank()) {
            return null;
        }
        String needle = configured.trim().toLowerCase();
        for (AiProvider provider : providers) {
            String name = provider.name() == null ? "" : provider.name().toLowerCase();
            if (name.equals(needle)) {
                return provider;
            }
            // Allow "openai-compatible" to match common env values.
            if (("openai".equals(needle) || "openai-compatible".equals(needle) || "openai_compatible".equals(needle))
                    && "openai-compatible".equals(name)) {
                return provider;
            }
        }
        return null;
    }

    private void enforceRateLimit(String userId, String featureName) {
        int maxPerMinute = Math.max(1, Math.min(appProperties.getAi().getMaxRequestsPerMinute(), 120));
        long now = Instant.now().toEpochMilli();
        long windowStart = now - 60_000L;
        String key = (userId == null ? "anon" : userId) + ":" + featureName;
        Deque<Long> bucket = rateBuckets.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (bucket) {
            while (!bucket.isEmpty() && bucket.peekFirst() < windowStart) {
                bucket.pollFirst();
            }
            if (bucket.size() >= maxPerMinute) {
                throw new BadRequestException("AI request rate limit exceeded. Please wait a moment before trying again.");
            }
            bucket.addLast(now);
        }
    }

    private void enforceInputSize(List<AiProvider.AiMessage> messages) {
        int maxChars = Math.max(1000, appProperties.getAi().getMaxInputChars());
        int total = 0;
        for (AiProvider.AiMessage m : messages) {
            if (m.content() != null) total += m.content().length();
        }
        if (total > maxChars) {
            throw new BadRequestException("AI input is too large. Please shorten the provided information and try again.");
        }
    }
}
