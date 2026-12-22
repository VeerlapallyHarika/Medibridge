package com.medibridge.ai;

import com.medibridge.config.AppProperties;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ServiceUnavailableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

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
    private final AtomicBoolean configurationLogged = new AtomicBoolean(false);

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
        logConfigurationOnce();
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

    /**
     * Log a safe fingerprint once per JVM so operators can tell a stale/misconfigured process from a
     * live provider failure. Never logs the API key, full URL/query string, prompts, or patient data.
     */
    private void logConfigurationOnce() {
        if (!configurationLogged.compareAndSet(false, true)) {
            return;
        }
        AppProperties.Ai ai = appProperties.getAi();
        log.info("AI gateway configuration provider={}, model={}, baseUrlHost={}, apiKeyConfigured={}, maxOutputTokens={}, reasoningEffort={}",
                safeConfig(ai.getProvider()),
                safeConfig(ai.getModel()),
                safeEndpointHost(ai.getBaseUrl()),
                ai.getApiKey() != null && !ai.getApiKey().isBlank(),
                ai.getMaxOutputTokens(),
                safeConfig(ai.getReasoningEffort()));
    }

    private String safeConfig(String value) {
        if (value == null || value.isBlank()) {
            return "unconfigured";
        }
        return value.replaceAll("[\\r\\n\\t]", " ").trim();
    }

    private String safeEndpointHost(String baseUrl) {
        if (baseUrl == null || baseUrl.isBlank()) {
            return "unconfigured";
        }
        try {
            URI uri = URI.create(baseUrl.trim());
            String host = uri.getHost();
            if (host == null || host.isBlank()) {
                return "invalid";
            }
            StringBuilder value = new StringBuilder();
            if (uri.getScheme() != null) {
                value.append(uri.getScheme()).append("://");
            }
            value.append(host);
            if (uri.getPort() > 0) {
                value.append(':').append(uri.getPort());
            }
            return value.toString();
        } catch (Exception e) {
            return "invalid";
        }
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
