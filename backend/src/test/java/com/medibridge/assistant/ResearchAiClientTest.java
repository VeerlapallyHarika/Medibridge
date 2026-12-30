package com.medibridge.assistant;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.config.AppProperties;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ServiceUnavailableException;
import com.medibridge.exception.UnauthorizedAccessException;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.OutputStream;
import java.net.Authenticator;
import java.net.CookieHandler;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.ServerSocket;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLParameters;

import static org.junit.jupiter.api.Assertions.*;

class ResearchAiClientTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private HttpServer server;

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void healthCheckSucceedsAndSendsOptionalInternalToken() throws Exception {
        AtomicReference<String> tokenHeader = new AtomicReference<>();
        server = startServer("/health", 200,
                "{\"status\":\"ok\",\"service\":\"medibridge-research-ai\",\"workflow\":\"five_agent_retrieval\"}",
                ex -> tokenHeader.set(ex.getRequestHeaders().getFirst(ResearchAiClient.INTERNAL_TOKEN_HEADER)));

        ResearchAiClient client = clientFor(baseUrl(), "secret-internal-token-99", 5000, 5000);
        ResearchAiDtos.HealthResponse response = client.health();

        assertTrue(response.isHealthy());
        assertEquals("medibridge-research-ai", response.service());
        assertEquals("five_agent_retrieval", response.workflow());
        assertEquals("secret-internal-token-99", tokenHeader.get());
    }

    @Test
    void omitsInternalTokenHeaderWhenUnconfigured() throws Exception {
        AtomicReference<String> tokenHeader = new AtomicReference<>("SENTINEL");
        server = startServer("/api/assistant/analyze", 200,
                "{\"answer\":\"Summary\"}",
                ex -> tokenHeader.set(ex.getRequestHeaders().getFirst(ResearchAiClient.INTERNAL_TOKEN_HEADER)));

        ResearchAiClient client = clientFor(baseUrl(), "", 5000, 5000);
        ResearchAiDtos.AnalyzeResponse response = client.analyze(
                new ResearchAiDtos.AnalyzeRequest("Diabetes query", true, Map.of(), null)
        );

        assertEquals("Summary", response.answer());
        assertNull(tokenHeader.get());
    }

    @Test
    void parsesFullAnalyzeResponseAndStripsPatientIdentifiers() throws Exception {
        AtomicReference<String> sentBody = new AtomicReference<>();
        AtomicReference<String> contentType = new AtomicReference<>();
        AtomicReference<String> tokenHeader = new AtomicReference<>();

        String pythonResponse = """
                {
                  "answer": "Evidence summary text.",
                  "agent_outputs": {
                    "clinical_text_clarifier": "Clarified",
                    "adaptive_optimizer": "{\\"status\\":\\"STOP\\"}"
                  },
                  "evidence": [{"evidence_id": "ev-1", "source_type": "pubmed"}],
                  "evidence_by_source": {"pubmed": [{"evidence_id": "ev-1"}]},
                  "citations": [{
                    "evidence_id": "ev-1",
                    "source_type": "pubmed",
                    "source_name": "pubmed",
                    "title": "Metformin Trial",
                    "pmid": "38763510",
                    "doi": "10.4093/dmj.2023.0077",
                    "peer_reviewed": null,
                    "clinically_validated": false
                  }],
                  "retrieval_status": "empty",
                  "external_evidence_status": "partial",
                  "source_statuses": [{
                    "source": "pubmed",
                    "status": "ok",
                    "retrieved_count": 1,
                    "added_count": 1
                  }],
                  "iterations_completed": 1,
                  "duplicate_count": 0,
                  "stopping_reason": "evaluator_stop",
                  "retrieval_metadata": {"pubmed_count": 1},
                  "disclaimer": "Research prototype only.",
                  "unknown_future_field": "ignored"
                }
                """;

        server = startServer("/api/assistant/analyze", 200, pythonResponse, ex -> {
            sentBody.set(readBody(ex));
            contentType.set(ex.getRequestHeaders().getFirst("Content-Type"));
            tokenHeader.set(ex.getRequestHeaders().getFirst(ResearchAiClient.INTERNAL_TOKEN_HEADER));
        });

        Map<String, Object> ctx = new LinkedHashMap<>();
        ctx.put("userId", "SECRET_USER_ID");
        ctx.put("patientId", "SECRET_PATIENT_ID");
        ctx.put("email", "patient@example.com");
        ctx.put("mrn", "MRN-998877");
        ctx.put("severity", "MILD");
        ctx.put("nested", Map.of("name", "SECRET_NAME", "duration", "3 days"));

        ResearchAiClient client = clientFor(baseUrl(), "internal-tok-abc", 5000, 5000);
        ResearchAiDtos.AnalyzeResponse resp = client.analyze(
                new ResearchAiDtos.AnalyzeRequest(
                        "Type 2 diabetes metformin evidence",
                        true,
                        ctx,
                        "type 2 diabetes metformin"
                )
        );

        assertEquals("application/json", contentType.get());
        assertEquals("internal-tok-abc", tokenHeader.get());
        assertEquals("Evidence summary text.", resp.answer());
        assertEquals("Clarified", resp.agentOutputs().get("clinical_text_clarifier"));
        assertEquals(1, resp.evidence().size());
        assertEquals(1, resp.evidenceBySource().get("pubmed").size());
        assertEquals("38763510", resp.citations().get(0).pmid());
        assertNull(resp.citations().get(0).peerReviewed());
        assertEquals(Boolean.FALSE, resp.citations().get(0).clinicallyValidated());
        assertEquals("empty", resp.retrievalStatus());
        assertEquals("partial", resp.externalEvidenceStatus());
        assertEquals(1, resp.sourceStatuses().size());
        assertEquals("ok", resp.sourceStatuses().get(0).status());
        assertEquals(1, resp.iterationsCompleted());
        assertEquals(0, resp.duplicateCount());
        assertEquals("evaluator_stop", resp.stoppingReason());
        assertEquals(1, resp.retrievalMetadata().get("pubmed_count"));
        assertEquals("Research prototype only.", resp.disclaimer());

        JsonNode sentJson = objectMapper.readTree(sentBody.get());
        assertTrue(sentJson.path("consent").asBoolean());
        assertEquals("type 2 diabetes metformin", sentJson.path("research_query").asText());
        assertFalse(sentJson.path("patient_context").has("userId"));
        assertFalse(sentJson.path("patient_context").has("patientId"));
        assertFalse(sentJson.path("patient_context").has("email"));
        assertFalse(sentJson.path("patient_context").has("mrn"));
        assertEquals("MILD", sentJson.path("patient_context").path("severity").asText());
        assertFalse(sentJson.path("patient_context").path("nested").has("name"));
        assertEquals("3 days", sentJson.path("patient_context").path("nested").path("duration").asText());
    }

    @Test
    void handlesMissingOptionalResponseFieldsSafely() throws Exception {
        server = startServer("/api/assistant/analyze", 200, "{}", ex -> {});

        ResearchAiClient client = clientFor(baseUrl(), "", 5000, 5000);
        ResearchAiDtos.AnalyzeResponse resp = client.analyze(
                new ResearchAiDtos.AnalyzeRequest("Minimal query", true, null, null)
        );

        assertEquals("", resp.answer());
        assertTrue(resp.agentOutputs().isEmpty());
        assertTrue(resp.evidence().isEmpty());
        assertTrue(resp.evidenceBySource().isEmpty());
        assertTrue(resp.citations().isEmpty());
        assertTrue(resp.sourceStatuses().isEmpty());
        assertTrue(resp.retrievalMetadata().isEmpty());
        assertNull(resp.iterationsCompleted());
        assertNull(resp.stoppingReason());
    }

    @Test
    void mapsHttp400_403_And500WithoutRetriesOrSensitiveLeaks() throws Exception {
        Logger clientLogger = (Logger) LoggerFactory.getLogger(ResearchAiClient.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        clientLogger.addAppender(appender);

        try {
            AtomicInteger calls = new AtomicInteger();
            String secretToken = "ULTRA_SECRET_INTERNAL_TOKEN";
            String sensitiveMsg = "SENSITIVE_PATIENT_CONCERN_XYZ";
            String pythonLeak = "RAW_PYTHON_TRACEBACK_AND_KEY";

            server = startServer("/api/assistant/analyze", 400, "{\"error\":\"" + pythonLeak + "\"}",
                    ex -> calls.incrementAndGet());
            ResearchAiClient client400 = clientFor(baseUrl(), secretToken, 5000, 5000);
            BadRequestException ex400 = assertThrows(BadRequestException.class, () ->
                    client400.analyze(new ResearchAiDtos.AnalyzeRequest(sensitiveMsg, true, Map.of("note", sensitiveMsg), null)));
            assertFalse(ex400.getMessage().contains(pythonLeak));
            assertEquals(1, calls.get());
            server.stop(0);

            calls.set(0);
            server = startServer("/api/assistant/analyze", 403, "{\"error\":\"" + pythonLeak + "\"}",
                    ex -> calls.incrementAndGet());
            ResearchAiClient client403 = clientFor(baseUrl(), secretToken, 5000, 5000);
            UnauthorizedAccessException ex403 = assertThrows(UnauthorizedAccessException.class, () ->
                    client403.analyze(new ResearchAiDtos.AnalyzeRequest(sensitiveMsg, true, Map.of(), null)));
            assertFalse(ex403.getMessage().contains(pythonLeak));
            assertEquals(1, calls.get());
            server.stop(0);

            calls.set(0);
            server = startServer("/api/assistant/analyze", 500, "{\"error\":\"" + pythonLeak + "\"}",
                    ex -> calls.incrementAndGet());
            ResearchAiClient client500 = clientFor(baseUrl(), secretToken, 5000, 5000);
            ServiceUnavailableException ex500 = assertThrows(ServiceUnavailableException.class, () ->
                    client500.analyze(new ResearchAiDtos.AnalyzeRequest(sensitiveMsg, true, Map.of(), null)));
            assertFalse(ex500.getMessage().contains(pythonLeak));
            // Must NOT retry POST requests.
            assertEquals(1, calls.get());

            for (ILoggingEvent event : appender.list) {
                String msg = event.getFormattedMessage();
                assertFalse(msg.contains(secretToken), "Secret token leaked in logs");
                assertFalse(msg.contains(sensitiveMsg), "Patient message leaked in logs");
                assertFalse(msg.contains(pythonLeak), "Raw Python body leaked in logs");
            }
        } finally {
            clientLogger.detachAppender(appender);
            appender.stop();
        }
    }

    @Test
    void handlesConnectionRefused() throws Exception {
        int unusedPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            unusedPort = socket.getLocalPort();
        }
        ResearchAiClient client = clientFor("http://127.0.0.1:" + unusedPort, "", 2000, 2000);

        ServiceUnavailableException ex = assertThrows(ServiceUnavailableException.class, () ->
                client.analyze(new ResearchAiDtos.AnalyzeRequest("Diabetes", true, Map.of(), null)));
        assertTrue(ex.getMessage().toLowerCase().contains("unreachable"));
    }

    @Test
    void handlesConnectionTimeout() {
        HttpClient timeoutClient = new FailingHttpClient(new HttpConnectTimeoutException("connect timed out"));

        ResearchAiClient client = new ResearchAiClient(
                objectMapper,
                props("http://127.0.0.1:8090", "", 500, 1000),
                timeoutClient
        );

        ServiceUnavailableException ex = assertThrows(ServiceUnavailableException.class, () ->
                client.analyze(new ResearchAiDtos.AnalyzeRequest("Diabetes", true, Map.of(), null)));
        assertTrue(ex.getMessage().toLowerCase().contains("connection timed out"));
    }

    private static final class FailingHttpClient extends HttpClient {
        private final IOException failure;

        private FailingHttpClient(IOException failure) {
            this.failure = failure;
        }

        @Override public Optional<CookieHandler> cookieHandler() { return Optional.empty(); }
        @Override public Optional<Duration> connectTimeout() { return Optional.empty(); }
        @Override public Redirect followRedirects() { return Redirect.NEVER; }
        @Override public Optional<ProxySelector> proxy() { return Optional.empty(); }
        @Override public SSLContext sslContext() { return null; }
        @Override public SSLParameters sslParameters() { return null; }
        @Override public Optional<Authenticator> authenticator() { return Optional.empty(); }
        @Override public Version version() { return Version.HTTP_1_1; }
        @Override public Optional<Executor> executor() { return Optional.empty(); }

        @Override
        public <T> HttpResponse<T> send(HttpRequest request, HttpResponse.BodyHandler<T> handler) throws IOException {
            throw failure;
        }

        @Override
        public <T> CompletableFuture<HttpResponse<T>> sendAsync(HttpRequest request, HttpResponse.BodyHandler<T> handler) {
            return CompletableFuture.failedFuture(failure);
        }

        @Override
        public <T> CompletableFuture<HttpResponse<T>> sendAsync(
                HttpRequest request,
                HttpResponse.BodyHandler<T> handler,
                HttpResponse.PushPromiseHandler<T> pushPromiseHandler
        ) {
            return CompletableFuture.failedFuture(failure);
        }
    }

    @Test
    void handlesResponseTimeout() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/assistant/analyze", ex -> {
            try {
                Thread.sleep(1500);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            writeResponse(ex, 200, "{\"answer\":\"late\"}");
        });
        server.start();

        ResearchAiClient client = clientFor(baseUrl(), "", 5000, 500);
        ServiceUnavailableException ex = assertThrows(ServiceUnavailableException.class, () ->
                client.analyze(new ResearchAiDtos.AnalyzeRequest("Diabetes", true, Map.of(), null)));
        assertTrue(ex.getMessage().toLowerCase().contains("timed out"));
    }

    @Test
    void rejectsDisabledOrMissingConsent() {
        AppProperties disabledProps = new AppProperties();
        ResearchAiClient disabled = new ResearchAiClient(objectMapper, disabledProps);
        assertFalse(disabled.isEnabled());
        assertThrows(ServiceUnavailableException.class, disabled::health);

        ResearchAiClient enabled = clientFor("http://127.0.0.1:8090", "", 2000, 2000);
        assertThrows(UnauthorizedAccessException.class, () ->
                enabled.analyze(new ResearchAiDtos.AnalyzeRequest("Diabetes", false, Map.of(), null)));
        assertThrows(BadRequestException.class, () ->
                enabled.analyze(new ResearchAiDtos.AnalyzeRequest("   ", true, Map.of(), null)));
    }

    private ResearchAiClient clientFor(String baseUrl, String token, int connectMs, int responseMs) {
        return new ResearchAiClient(objectMapper, props(baseUrl, token, connectMs, responseMs));
    }

    private AppProperties props(String baseUrl, String token, int connectMs, int responseMs) {
        AppProperties app = new AppProperties();
        AppProperties.ResearchAi cfg = new AppProperties.ResearchAi();
        cfg.setEnabled(true);
        cfg.setBaseUrl(baseUrl);
        cfg.setInternalToken(token);
        cfg.setConnectTimeoutMs(connectMs);
        cfg.setResponseTimeoutMs(responseMs);
        app.setResearchAi(cfg);
        return app;
    }

    private String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    private HttpServer startServer(
            String path,
            int status,
            String body,
            ExchangeInspector inspector
    ) throws IOException {
        HttpServer httpServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        httpServer.createContext(path, ex -> {
            inspector.inspect(ex);
            writeResponse(ex, status, body);
        });
        httpServer.start();
        return httpServer;
    }

    private void writeResponse(HttpExchange ex, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(bytes);
        }
    }

    private String readBody(HttpExchange ex) throws IOException {
        return new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    }

    @FunctionalInterface
    private interface ExchangeInspector {
        void inspect(HttpExchange exchange) throws IOException;
    }
}
