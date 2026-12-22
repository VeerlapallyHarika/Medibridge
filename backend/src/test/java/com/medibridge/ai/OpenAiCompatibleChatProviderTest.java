package com.medibridge.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.config.AppProperties;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class OpenAiCompatibleChatProviderTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private HttpServer server;

    @AfterEach
    void tearDown() {
        if (server != null) server.stop(0);
    }

    @Test
    void sendsExpectedRequestAndParsesStringContent() throws Exception {
        AtomicReference<String> bodyRef = new AtomicReference<>();
        AtomicReference<String> authRef = new AtomicReference<>();
        server = startServer("/v1beta/openai/chat/completions", 200,
                "{\"model\":\"gemini-test\",\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"role\":\"assistant\",\"content\":\"{\\\"ok\\\":true}\"}}],\"usage\":{\"prompt_tokens\":10,\"completion_tokens\":5,\"total_tokens\":15}}",
                ex -> {
                    bodyRef.set(readBody(ex));
                    authRef.set(ex.getRequestHeaders().getFirst("Authorization"));
                });

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "gemini-test-model", 1200, "low");
        AiProvider.AiProviderResponse resp = provider.complete(new AiProvider.AiProviderRequest(
                "gemini-test-model",
                List.of(new AiProvider.AiMessage("system", "sys"), new AiProvider.AiMessage("user", "usr")),
                1200, 0.1, "json_object", "low"));

        assertEquals("{\"ok\":true}", resp.content());
        assertEquals("gemini-test", resp.model());
        assertEquals(15, resp.totalTokens());

        JsonNode sent = objectMapper.readTree(bodyRef.get());
        assertEquals("gemini-test-model", sent.path("model").asText());
        assertEquals(1200, sent.path("max_tokens").asInt());
        assertEquals("low", sent.path("reasoning_effort").asText());
        assertEquals("json_object", sent.path("response_format").path("type").asText());
        assertEquals(2, sent.path("messages").size());
        assertEquals("Bearer test-key", authRef.get());
    }

    @Test
    void parsesContentAsTextBlocks() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 200,
                "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"{\\\"summary\\\":\\\"ok\\\"}\"}]}}],\"usage\":{\"total_tokens\":9}}",
                ex -> readBody(ex));

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "m", 512, "low");
        AiProvider.AiProviderResponse resp = provider.complete(req("m", 512, "low"));
        assertEquals("{\"summary\":\"ok\"}", resp.content());
    }

    @Test
    void emptyContentWithLengthFinishReasonGivesActionableBudgetError() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 200,
                "{\"choices\":[{\"finish_reason\":\"length\",\"message\":{\"content\":\"\",\"role\":\"assistant\"}}],\"usage\":{\"prompt_tokens\":100,\"completion_tokens\":800,\"total_tokens\":900}}",
                ex -> readBody(ex));

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "gemini-4-hydrogen", 800, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("gemini-4-hydrogen", 800, "low")));
        assertTrue(ex.isClientSafe());
        assertTrue(ex.getMessage().toLowerCase().contains("output budget"));
        assertTrue(ex.getMessage().contains("No AI-generated medical guidance was produced"));
    }

    @Test
    void refusalIsReportedWithoutFabrication() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 200,
                "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":null,\"refusal\":\"safety\"}}],\"usage\":{\"total_tokens\":3}}",
                ex -> readBody(ex));

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "m", 512, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("m", 512, "low")));
        assertTrue(ex.getMessage().toLowerCase().contains("declined"));
    }

    @Test
    void malformedJsonIsReported() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 200, "not-json", ex -> readBody(ex));
        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "m", 512, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("m", 512, "low")));
        assertTrue(ex.getMessage().toLowerCase().contains("invalid response format"));
    }

    @Test
    void providerErrorStatusIsReported() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 500,
                "{\"error\":{\"message\":\"boom\",\"type\":\"server_error\"}}", ex -> readBody(ex));
        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "m", 512, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("m", 512, "low")));
        assertTrue(ex.getMessage().contains("failed"));
        assertFalse(ex.isTimeout());
    }

    @Test
    void providerErrorDiagnosticsPreferSemanticStatusOverNumericCode() throws Exception {
        JsonNode error = objectMapper.readTree(
                "{\"error\":{\"code\":400,\"status\":\"INVALID_ARGUMENT\",\"type\":\"invalid_request\"}}");

        assertEquals("INVALID_ARGUMENT", OpenAiCompatibleChatProvider.extractProviderErrorCode(error));
        assertEquals("invalid_request", OpenAiCompatibleChatProvider.extractProviderErrorType(error));
    }

    @Test
    void timeoutIsReported() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1beta/openai/chat/completions", ex -> {
            readBody(ex);
            try { Thread.sleep(1500); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            byte[] bytes = "{}".getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
        });
        server.start();
        AppProperties props = baseProps(serverUrl("/v1beta/openai/chat/completions"), "m", 512, "low");
        props.getAi().setResponseTimeoutMs(200);
        OpenAiCompatibleChatProvider provider = new OpenAiCompatibleChatProvider(objectMapper, props);
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("m", 512, "low")));
        assertTrue(ex.isTimeout());
        assertTrue(ex.getMessage().toLowerCase().contains("timed out"));
    }

    @Test
    void missingChoicesIsReportedAsInvalidStructure() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 200, "{\"model\":\"m\",\"usage\":{}}", ex -> readBody(ex));
        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "m", 512, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("m", 512, "low")));
        assertTrue(ex.getMessage().toLowerCase().contains("invalid response structure"));
    }

    @Test
    void parsesValidHealthcareJsonResponse() throws Exception {
        String json = "{\"summary\":\"ok\",\"recommendedNextSteps\":[\"rest\"],\"disclaimer\":\"Not a diagnosis.\"}";
        server = startServer("/v1beta/openai/chat/completions", 200,
                "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"" + json.replace("\"","\\\"") + "\"}}],\"usage\":{\"prompt_tokens\":50,\"completion_tokens\":40,\"total_tokens\":90}}",
                ex -> readBody(ex));
        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "gemini-4-hydrogen", 4096, "low");
        AiProvider.AiProviderResponse resp = provider.complete(req("gemini-4-hydrogen", 4096, "low"));
        JsonNode parsed = objectMapper.readTree(resp.content());
        assertEquals("ok", parsed.path("summary").asText());
        assertTrue(parsed.path("recommendedNextSteps").isArray());
    }

    @Test
    void emptyContentWithoutFinishReasonIsReported() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 200,
                "{\"choices\":[{\"message\":{\"content\":\"\"}}],\"usage\":{\"prompt_tokens\":10,\"completion_tokens\":0,\"total_tokens\":10}}",
                ex -> readBody(ex));
        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "m", 4096, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("m", 4096, "low")));
        assertTrue(ex.getMessage().toLowerCase().contains("empty response"));
        assertFalse(ex.isTimeout());
    }

    @Test
    void blockedContentFilterIsReported() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 200,
                "{\"choices\":[{\"finish_reason\":\"content_filter\",\"message\":{\"content\":null}}],\"usage\":{\"total_tokens\":12}}",
                ex -> readBody(ex));
        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "m", 4096, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("m", 4096, "low")));
        assertTrue(ex.getMessage().toLowerCase().contains("safe response"));
    }

    @Test
    void omitsReasoningEffortWhenBlank() throws Exception {
        AtomicReference<String> bodyRef = new AtomicReference<>();
        server = startServer("/v1beta/openai/chat/completions", 200,
                "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"{\\\"ok\\\":true}\"}}]}", ex -> bodyRef.set(readBody(ex)));
        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "m", 512, "");
        provider.complete(new AiProvider.AiProviderRequest("m", List.of(new AiProvider.AiMessage("user", "hi")), 512, 0.1, "json_object", ""));
        JsonNode sent = objectMapper.readTree(bodyRef.get());
        assertFalse(sent.has("reasoning_effort"));
    }

    @Test
    void appendsChatCompletionsWhenBaseUrlIsProviderRoot() throws Exception {
        AtomicReference<String> methodRef = new AtomicReference<>();
        AtomicReference<String> pathRef = new AtomicReference<>();
        AtomicReference<String> authRef = new AtomicReference<>();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            methodRef.set(ex.getRequestMethod());
            pathRef.set(ex.getRequestURI().getPath());
            authRef.set(ex.getRequestHeaders().getFirst("Authorization"));
            readBody(ex);
            byte[] bytes = "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"{\\\"ok\\\":true}\"}}],\"usage\":{\"total_tokens\":1}}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
        });
        server.start();

        // Configured as Gemini OpenAI-compatible base URL (no /chat/completions suffix) with trailing slash.
        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/"), "gemini-3.5-flash-lite", 512, "low");
        AiProvider.AiProviderResponse resp = provider.complete(req("gemini-3.5-flash-lite", 512, "low"));

        assertEquals("{\"ok\":true}", resp.content());
        assertEquals("POST", methodRef.get());
        assertEquals("/v1beta/openai/chat/completions", pathRef.get());
        assertEquals("Bearer test-key", authRef.get());
    }

    @Test
    void appendsChatCompletionsWhenBaseUrlHasNoTrailingSlash() throws Exception {
        AtomicReference<String> pathRef = new AtomicReference<>();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            pathRef.set(ex.getRequestURI().getPath());
            readBody(ex);
            byte[] bytes = "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"ok\"}}],\"usage\":{\"total_tokens\":1}}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
        });
        server.start();

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai"), "m", 512, "low");
        provider.complete(req("m", 512, "low"));

        assertEquals("/v1beta/openai/chat/completions", pathRef.get());
    }

    @Test
    void doesNotDoubleAppendChatCompletionsWhenAlreadyPresent() throws Exception {
        AtomicReference<String> pathRef = new AtomicReference<>();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            pathRef.set(ex.getRequestURI().getPath());
            readBody(ex);
            byte[] bytes = "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"ok\"}}],\"usage\":{\"total_tokens\":1}}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
        });
        server.start();

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions/"), "m", 512, "low");
        provider.complete(req("m", 512, "low"));

        assertEquals("/v1beta/openai/chat/completions", pathRef.get());
    }

    @Test
    void geminiArrayWrapped503IsMarkedRetryableWithClearCodeAndMessage() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 503,
                "[{\"error\":{\"code\":503,\"message\":\"This model is currently experiencing high demand.\",\"status\":\"UNAVAILABLE\"}}]",
                ex -> readBody(ex));

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "gemini-3.5-flash-lite", 512, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("gemini-3.5-flash-lite", 512, "low")));

        assertTrue(ex.isRetryable());
        assertTrue(ex.isClientSafe());
        assertFalse(ex.isTimeout());
        assertEquals("PROVIDER_OVERLOADED", ex.getErrorCode());
        assertTrue(ex.getMessage().toLowerCase().contains("high demand"));
    }

    @Test
    void gemini404ModelNotFoundIsNotRetryable() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 404,
                "[{\"error\":{\"code\":404,\"message\":\"Model not found\",\"status\":\"NOT_FOUND\"}}]",
                ex -> readBody(ex));

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "bad-model", 512, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("bad-model", 512, "low")));

        assertFalse(ex.isRetryable());
        assertEquals("MODEL_OR_ENDPOINT_NOT_FOUND", ex.getErrorCode());
    }

    @Test
    void gemini401AuthFailureIsNotRetryable() throws Exception {
        server = startServer("/v1beta/openai/chat/completions", 401,
                "[{\"error\":{\"code\":401,\"message\":\"Invalid API key\",\"status\":\"UNAUTHENTICATED\"}}]",
                ex -> readBody(ex));

        OpenAiCompatibleChatProvider provider = provider(serverUrl("/v1beta/openai/chat/completions"), "gemini-3.5-flash-lite", 512, "low");
        AiProviderException ex = assertThrows(AiProviderException.class, () -> provider.complete(req("gemini-3.5-flash-lite", 512, "low")));

        assertFalse(ex.isRetryable());
        assertEquals("AUTH_FAILED", ex.getErrorCode());
        assertTrue(ex.getMessage().toLowerCase().contains("authentication failed"));
    }

    private AiProvider.AiProviderRequest req(String model, int maxTokens, String effort) {
        return new AiProvider.AiProviderRequest(model,
                List.of(new AiProvider.AiMessage("system", "s"), new AiProvider.AiMessage("user", "u")),
                maxTokens, 0.1, "json_object", effort);
    }

    private OpenAiCompatibleChatProvider provider(String url, String model, int maxTokens, String effort) {
        return new OpenAiCompatibleChatProvider(objectMapper, baseProps(url, model, maxTokens, effort));
    }

    private AppProperties baseProps(String url, String model, int maxTokens, String effort) {
        AppProperties props = new AppProperties();
        props.getAi().setProvider("openai-compatible");
        props.getAi().setBaseUrl(url);
        props.getAi().setModel(model);
        props.getAi().setApiKey("test-key");
        props.getAi().setMaxOutputTokens(maxTokens);
        props.getAi().setReasoningEffort(effort);
        props.getAi().setConnectTimeoutMs(1000);
        props.getAi().setResponseTimeoutMs(2000);
        return props;
    }

    private HttpServer startServer(String path, int status, String responseBody, ThrowingConsumer<HttpExchange> handler) throws IOException {
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        s.createContext(path, ex -> {
            try {
                handler.accept(ex);
            } catch (Exception ignored) {
                // ensure response still sent
            }
            byte[] bytes = responseBody.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(status, bytes.length);
            try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
        });
        s.start();
        server = s;
        return s;
    }

    private String serverUrl(String path) {
        return "http://127.0.0.1:" + server.getAddress().getPort() + path;
    }

    private static String readBody(HttpExchange ex) throws IOException {
        return new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    }

    @FunctionalInterface
    private interface ThrowingConsumer<T> { void accept(T t) throws Exception; }
}
