package com.medibridge.ai;

import java.util.List;

/**
 * Provider abstraction so healthcare business logic is not coupled to a vendor SDK.
 * Implementations must use only configured endpoints/credentials and must not log secrets.
 */
public interface AiProvider {
    String name();

    AiProviderResponse complete(AiProviderRequest request) throws AiProviderException;

    record AiMessage(String role, String content) {}

    record AiProviderRequest(
            String model,
            List<AiMessage> messages,
            int maxOutputTokens,
            double temperature,
            String responseFormatHint,
            String reasoningEffort
    ) {}

    record AiProviderResponse(String content, String model, Integer totalTokens) {}
}
