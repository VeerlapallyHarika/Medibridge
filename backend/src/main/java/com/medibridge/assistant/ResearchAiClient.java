package com.medibridge.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.config.AppProperties;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ServiceUnavailableException;
import com.medibridge.exception.UnauthorizedAccessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.ConnectException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Server-to-server HTTP client for the internal Python MediBridge research AI service.
 *
 * <p>Never expose this client or the Python service directly to browser clients. Requests do not
 * retry automatically on POST to prevent duplicate LLM calls and double latency. Tokens, patient
 * data, and raw response bodies are never written to logs or exception messages.</p>
 */
@Component
public class ResearchAiClient {

    private static final Logger log = LoggerFactory.getLogger(ResearchAiClient.class);

    static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";
    private static final String HEALTH_PATH = "/health";
    private static final String ANALYZE_PATH = "/api/assistant/analyze";

    private static final Set<String> FORBIDDEN_CONTEXT_KEYS = Set.of(
            "userid", "user_id",
            "patientid", "patient_id",
            "reportid", "report_id",
            "email", "name", "fullname", "full_name",
            "firstname", "first_name", "lastname", "last_name",
            "phone", "phonenumber", "phone_number", "mobile",
            "address", "dob", "dateofbirth", "date_of_birth",
            "mrn", "medicalrecordnumber", "medical_record_number",
            "ssn", "aadhaar", "passport", "nationalid", "national_id"
    );

    private final ObjectMapper objectMapper;
    private final AppProperties appProperties;
    private final HttpClient customHttpClient;

    @Autowired
    public ResearchAiClient(ObjectMapper objectMapper, AppProperties appProperties) {
        this(objectMapper, appProperties, null);
    }

    ResearchAiClient(ObjectMapper objectMapper, AppProperties appProperties, HttpClient httpClient) {
        this.objectMapper = objectMapper;
        this.appProperties = appProperties;
        this.customHttpClient = httpClient;
    }

    public boolean isEnabled() {
        return appProperties.getResearchAi().isConfigured();
    }

    /**
     * Checks {@code GET /health} on the internal Python AI service.
     */
    public ResearchAiDtos.HealthResponse health() {
        AppProperties.ResearchAi cfg = requireConfigured();
        URI uri = buildUri(cfg.getBaseUrl(), HEALTH_PATH);
        HttpRequest request = applyOptionalToken(
                HttpRequest.newBuilder()
                        .uri(uri)
                        .timeout(Duration.ofMillis(Math.max(500, cfg.getConnectTimeoutMs())))
                        .header("Accept", "application/json")
                        .GET(),
                cfg
        ).build();

        HttpClient client = resolveClient(cfg);
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            int status = response.statusCode();
            if (status < 200 || status >= 300) {
                log.warn("Research AI health check returned non-2xx status={}.", status);
                throw new ServiceUnavailableException("The research AI service health check failed.");
            }
            String body = response.body() == null ? "" : response.body();
            return objectMapper.readValue(body, ResearchAiDtos.HealthResponse.class);
        } catch (HttpConnectTimeoutException e) {
            log.warn("Research AI health check connection timed out.");
            throw new ServiceUnavailableException("The research AI service connection timed out.");
        } catch (HttpTimeoutException e) {
            log.warn("Research AI health check timed out.");
            throw new ServiceUnavailableException("The research AI service timed out.");
        } catch (ConnectException e) {
            log.warn("Research AI service connection refused.");
            throw new ServiceUnavailableException("The research AI service is unreachable.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("Research AI health check was interrupted.");
            throw new ServiceUnavailableException("The research AI service request was interrupted.");
        } catch (IOException e) {
            log.warn("Research AI health check failed ({}).", e.getClass().getSimpleName());
            throw new ServiceUnavailableException("The research AI service is temporarily unavailable.");
        }
    }

    /**
     * Calls {@code POST /api/assistant/analyze} without automatic retries.
     *
     * <p>Strips known patient-identifier keys from {@code patient_context} as defense-in-depth;
     * callers remain responsible for sending only de-identified clinical context.</p>
     */
    public ResearchAiDtos.AnalyzeResponse analyze(ResearchAiDtos.AnalyzeRequest request) {
        AppProperties.ResearchAi cfg = requireConfigured();
        if (request == null || request.message() == null || request.message().isBlank()) {
            throw new BadRequestException("A message is required for research AI analysis.");
        }
        if (!request.consent()) {
            throw new UnauthorizedAccessException("Explicit AI processing consent is required.");
        }

        ResearchAiDtos.AnalyzeRequest sanitizedRequest = new ResearchAiDtos.AnalyzeRequest(
                request.message().trim(),
                true,
                stripIdentifierKeys(request.patientContext()),
                request.researchQuery() == null || request.researchQuery().isBlank()
                        ? null
                        : request.researchQuery().trim()
        );

        final String payloadJson;
        try {
            payloadJson = objectMapper.writeValueAsString(sanitizedRequest);
        } catch (IOException e) {
            log.warn("Failed to serialize research AI request ({}).", e.getClass().getSimpleName());
            throw new ServiceUnavailableException("Failed to prepare the research AI request.");
        }

        URI uri = buildUri(cfg.getBaseUrl(), ANALYZE_PATH);
        HttpRequest httpRequest = applyOptionalToken(
                HttpRequest.newBuilder()
                        .uri(uri)
                        .timeout(Duration.ofMillis(Math.max(500, cfg.getResponseTimeoutMs())))
                        .header("Content-Type", "application/json")
                        .header("Accept", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(payloadJson)),
                cfg
        ).build();

        HttpClient client = resolveClient(cfg);
        try {
            HttpResponse<String> response = client.send(httpRequest, HttpResponse.BodyHandlers.ofString());
            int status = response.statusCode();
            if (status == 400 || status == 413 || status == 422) {
                log.warn("Research AI rejected request (status={}).", status);
                throw new BadRequestException("The research AI service rejected the request.");
            }
            if (status == 401 || status == 403) {
                log.warn("Research AI denied request (status={}).", status);
                throw new UnauthorizedAccessException("The research AI request was not authorized.");
            }
            if (status < 200 || status >= 300) {
                log.warn("Research AI request failed (status={}).", status);
                throw new ServiceUnavailableException("The research AI service is temporarily unavailable.");
            }

            String body = response.body() == null ? "" : response.body();
            if (body.isBlank()) {
                log.warn("Research AI returned an empty response body.");
                throw new ServiceUnavailableException("The research AI service returned an empty response.");
            }
            return objectMapper.readValue(body, ResearchAiDtos.AnalyzeResponse.class);
        } catch (HttpConnectTimeoutException e) {
            log.warn("Research AI connection timed out.");
            throw new ServiceUnavailableException("The research AI service connection timed out.");
        } catch (HttpTimeoutException e) {
            log.warn("Research AI response timed out.");
            throw new ServiceUnavailableException("The research AI service timed out. Please try again.");
        } catch (ConnectException e) {
            log.warn("Research AI connection refused.");
            throw new ServiceUnavailableException("The research AI service is unreachable.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("Research AI request was interrupted.");
            throw new ServiceUnavailableException("The research AI service request was interrupted.");
        } catch (IOException e) {
            log.warn("Research AI request failed ({}).", e.getClass().getSimpleName());
            throw new ServiceUnavailableException("The research AI service returned an unreadable response.");
        }
    }

    private AppProperties.ResearchAi requireConfigured() {
        AppProperties.ResearchAi cfg = appProperties.getResearchAi();
        if (cfg == null || !cfg.isEnabled()) {
            throw new ServiceUnavailableException("The research AI service is not enabled in this deployment.");
        }
        if (cfg.getBaseUrl() == null || cfg.getBaseUrl().isBlank()) {
            throw new ServiceUnavailableException("The research AI service base URL is not configured.");
        }
        return cfg;
    }

    private HttpClient resolveClient(AppProperties.ResearchAi cfg) {
        if (customHttpClient != null) {
            return customHttpClient;
        }
        return HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.max(500, cfg.getConnectTimeoutMs())))
                .build();
    }

    private HttpRequest.Builder applyOptionalToken(HttpRequest.Builder builder, AppProperties.ResearchAi cfg) {
        String token = cfg.getInternalToken();
        if (token != null && !token.isBlank()) {
            builder.header(INTERNAL_TOKEN_HEADER, token.trim());
        }
        return builder;
    }

    private URI buildUri(String baseUrl, String path) {
        String trimmed = baseUrl.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        try {
            URI uri = URI.create(trimmed + path);
            String scheme = uri.getScheme();
            if (scheme == null || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))) {
                throw new ServiceUnavailableException("The research AI service base URL scheme is invalid.");
            }
            if (uri.getHost() == null || uri.getHost().isBlank()) {
                throw new ServiceUnavailableException("The research AI service base URL is invalid.");
            }
            return uri;
        } catch (IllegalArgumentException e) {
            throw new ServiceUnavailableException("The research AI service base URL is invalid.");
        }
    }

    private Map<String, Object> stripIdentifierKeys(Map<String, Object> rawContext) {
        if (rawContext == null || rawContext.isEmpty()) {
            return Map.of();
        }
        Map<String, Object> cleaned = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : rawContext.entrySet()) {
            String key = entry.getKey();
            if (key == null) {
                continue;
            }
            String normalizedKey = key.trim().toLowerCase(Locale.ROOT);
            if (FORBIDDEN_CONTEXT_KEYS.contains(normalizedKey)) {
                continue;
            }
            Object value = entry.getValue();
            if (value instanceof Map<?, ?> nestedMap) {
                Map<String, Object> stringKeyed = new LinkedHashMap<>();
                for (Map.Entry<?, ?> nestedEntry : nestedMap.entrySet()) {
                    if (nestedEntry.getKey() instanceof String nestedKey) {
                        stringKeyed.put(nestedKey, nestedEntry.getValue());
                    }
                }
                cleaned.put(key, stripIdentifierKeys(stringKeyed));
            } else {
                cleaned.put(key, value);
            }
        }
        return cleaned;
    }
}
