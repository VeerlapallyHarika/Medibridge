package com.medibridge.ai;

import com.medibridge.config.AppProperties;
import com.medibridge.exception.ServiceUnavailableException;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class AiGatewayServiceTest {

    @Test
    void retriesTransientRetryableProviderErrorAndSucceeds() {
        AtomicInteger attempts = new AtomicInteger();
        AiProvider flaky = new AiProvider() {
            @Override public String name() { return "openai-compatible"; }
            @Override public AiProviderResponse complete(AiProviderRequest request) {
                if (attempts.incrementAndGet() < 3) {
                    throw new AiProviderException(
                            "The AI model is temporarily experiencing high demand.",
                            false, true, true, "PROVIDER_OVERLOADED");
                }
                return new AiProviderResponse("{\"summary\":\"ok\"}", "gemini-3.5-flash-lite", 42);
            }
        };

        AiGatewayService gateway = new AiGatewayService(configuredProps(2), List.of(flaky));
        AiProvider.AiProviderResponse response = gateway.complete(
                "user-1", List.of(new AiProvider.AiMessage("user", "What is hydration?")), "TEST");

        assertEquals(3, attempts.get());
        assertEquals("{\"summary\":\"ok\"}", response.content());
    }

    @Test
    void doesNotRetryAuthenticationFailure() {
        AtomicInteger attempts = new AtomicInteger();
        AiProvider authFail = new AiProvider() {
            @Override public String name() { return "openai-compatible"; }
            @Override public AiProviderResponse complete(AiProviderRequest request) {
                attempts.incrementAndGet();
                throw new AiProviderException(
                        "AI provider authentication failed.",
                        false, true, false, "AUTH_FAILED");
            }
        };

        AiGatewayService gateway = new AiGatewayService(configuredProps(2), List.of(authFail));
        ServiceUnavailableException ex = assertThrows(ServiceUnavailableException.class, () ->
                gateway.complete("user-1", List.of(new AiProvider.AiMessage("user", "hi")), "TEST"));

        assertEquals(1, attempts.get());
        assertTrue(ex.getMessage().toLowerCase().contains("authentication failed"));
    }

    @Test
    void throwsClearMessageWhenNotConfigured() {
        AppProperties props = new AppProperties();
        AiGatewayService gateway = new AiGatewayService(props, List.of());
        ServiceUnavailableException ex = assertThrows(ServiceUnavailableException.class, () ->
                gateway.complete("user-1", List.of(new AiProvider.AiMessage("user", "hi")), "TEST"));

        assertTrue(ex.getMessage().toLowerCase().contains("not configured"));
    }

    private AppProperties configuredProps(int maxRetries) {
        AppProperties props = new AppProperties();
        props.getAi().setProvider("openai-compatible");
        props.getAi().setBaseUrl("https://generativelanguage.googleapis.com/v1beta/openai/");
        props.getAi().setModel("gemini-3.5-flash-lite");
        props.getAi().setApiKey("test-key");
        props.getAi().setMaxRetries(maxRetries);
        props.getAi().setMaxRequestsPerMinute(60);
        return props;
    }
}
