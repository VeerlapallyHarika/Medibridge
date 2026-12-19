package com.medibridge.support;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/**
 * Opt-in test configuration for future assistant tests.
 *
 * <p>Import this class explicitly and set {@code app.ai.provider=mock} (with non-blank model, key,
 * and base URL) when a test needs deterministic AI responses.</p>
 */
@TestConfiguration(proxyBeanMethods = false)
public class MockAiProviderConfiguration {

    @Bean
    @Primary
    public MockAiProvider mockAiProvider() {
        return new MockAiProvider();
    }
}
