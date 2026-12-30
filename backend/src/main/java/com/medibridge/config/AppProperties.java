package com.medibridge.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

@ConfigurationProperties(prefix = "app")
public class AppProperties {

    private Cors cors = new Cors();
    private Jwt jwt = new Jwt();
    private Storage storage = new Storage();
    private Ai ai = new Ai();
    private Assistant assistant = new Assistant();
    private ResearchAi researchAi = new ResearchAi();

    public Cors getCors() {
        return cors;
    }

    public void setCors(Cors cors) {
        this.cors = cors;
    }

    public Jwt getJwt() {
        return jwt;
    }

    public void setJwt(Jwt jwt) {
        this.jwt = jwt;
    }

    public Storage getStorage() {
        return storage;
    }

    public void setStorage(Storage storage) {
        this.storage = storage;
    }

    public Ai getAi() {
        return ai;
    }

    public void setAi(Ai ai) {
        this.ai = ai;
    }

    public Assistant getAssistant() {
        return assistant;
    }

    public void setAssistant(Assistant assistant) {
        this.assistant = assistant;
    }

    public ResearchAi getResearchAi() {
        return researchAi;
    }

    public void setResearchAi(ResearchAi researchAi) {
        this.researchAi = researchAi;
    }

    public static class Cors {
        private List<String> allowedOrigins = List.of("http://localhost:5173");

        public List<String> getAllowedOrigins() {
            return allowedOrigins;
        }

        public void setAllowedOrigins(List<String> allowedOrigins) {
            this.allowedOrigins = allowedOrigins;
        }
    }

    public static class Jwt {
        private String secret;
        private long accessTokenExpirationMs = 900000L;
        private long refreshTokenExpirationMs = 604800000L;

        public String getSecret() {
            return secret;
        }

        public void setSecret(String secret) {
            this.secret = secret;
        }

        public long getAccessTokenExpirationMs() {
            return accessTokenExpirationMs;
        }

        public void setAccessTokenExpirationMs(long accessTokenExpirationMs) {
            this.accessTokenExpirationMs = accessTokenExpirationMs;
        }

        public long getRefreshTokenExpirationMs() {
            return refreshTokenExpirationMs;
        }

        public void setRefreshTokenExpirationMs(long refreshTokenExpirationMs) {
            this.refreshTokenExpirationMs = refreshTokenExpirationMs;
        }
    }

    public static class Storage {
        private String reportsDir = "./data/reports";

        public String getReportsDir() {
            return reportsDir;
        }

        public void setReportsDir(String reportsDir) {
            this.reportsDir = reportsDir;
        }
    }

    /**
     * AI provider configuration. All values are environment-driven.
     * When provider/apiKey/model/baseUrl are missing, AI endpoints return an honest
     * configuration-unavailable response and the backend continues to start normally.
     */
    public static class Ai {
        private String provider = "";
        private String apiKey = "";
        private String model = "";
        private String baseUrl = "";
        private int connectTimeoutMs = 5000;
        private int responseTimeoutMs = 20000;
        private int maxRetries = 1;
        private int maxInputChars = 12000;
        private int maxOutputTokens = 4096;
        private int maxRequestsPerMinute = 10;
        /**
         * Optional reasoning effort for thinking-capable models (e.g. Gemini/OpenAI-compatible "low|medium|high").
         * Default "low" reduces thought-token consumption for structured healthcare JSON responses.
         * Set blank to omit the field.
         */
        private String reasoningEffort = "low";

        public String getProvider() { return provider; }
        public void setProvider(String provider) { this.provider = provider; }
        public String getApiKey() { return apiKey; }
        public void setApiKey(String apiKey) { this.apiKey = apiKey; }
        public String getModel() { return model; }
        public void setModel(String model) { this.model = model; }
        public String getBaseUrl() { return baseUrl; }
        public void setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }
        public int getConnectTimeoutMs() { return connectTimeoutMs; }
        public void setConnectTimeoutMs(int connectTimeoutMs) { this.connectTimeoutMs = connectTimeoutMs; }
        public int getResponseTimeoutMs() { return responseTimeoutMs; }
        public void setResponseTimeoutMs(int responseTimeoutMs) { this.responseTimeoutMs = responseTimeoutMs; }
        public int getMaxRetries() { return maxRetries; }
        public void setMaxRetries(int maxRetries) { this.maxRetries = maxRetries; }
        public int getMaxInputChars() { return maxInputChars; }
        public void setMaxInputChars(int maxInputChars) { this.maxInputChars = maxInputChars; }
        public int getMaxOutputTokens() { return maxOutputTokens; }
        public void setMaxOutputTokens(int maxOutputTokens) { this.maxOutputTokens = maxOutputTokens; }
        public int getMaxRequestsPerMinute() { return maxRequestsPerMinute; }
        public void setMaxRequestsPerMinute(int maxRequestsPerMinute) { this.maxRequestsPerMinute = maxRequestsPerMinute; }
        public String getReasoningEffort() { return reasoningEffort; }
        public void setReasoningEffort(String reasoningEffort) { this.reasoningEffort = reasoningEffort; }

        public boolean isConfigured() {
            return provider != null && !provider.isBlank()
                    && apiKey != null && !apiKey.isBlank()
                    && model != null && !model.isBlank()
                    && baseUrl != null && !baseUrl.isBlank();
        }
    }

    /**
     * Multi-agent assistant configuration.
     *
     * Every capability flag defaults to disabled so the new assistant module cannot become
     * patient-facing until an operator explicitly enables it. Deterministic emergency rules in the
     * existing symptom workflow remain authoritative and are independent of these flags.
     */
    public static class Assistant {
        private boolean enabled = false;
        private boolean symptomAnalysisAgentEnabled = true;
        private boolean reportAnalysisAgentEnabled = true;
        private boolean knowledgeRetrievalAgentEnabled = true;
        private boolean recommendationAgentEnabled = false;
        private boolean explainabilityAgentEnabled = true;
        private boolean generalGuidanceAgentEnabled = true;
        private boolean longTermMemoryEnabled = false;
        private int maxAgentsPerRun = 5;
        private int maxMessageChars = 20000;
        private String routingPolicyVersion = "assistant-routing-v1";
        private String consentPolicyVersion = "assistant-consent-v1";
        private int retentionDays = 90;
        private String retentionCleanupCron = "0 30 3 * * *";

        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
        public boolean isSymptomAnalysisAgentEnabled() { return symptomAnalysisAgentEnabled; }
        public void setSymptomAnalysisAgentEnabled(boolean symptomAnalysisAgentEnabled) { this.symptomAnalysisAgentEnabled = symptomAnalysisAgentEnabled; }
        public boolean isReportAnalysisAgentEnabled() { return reportAnalysisAgentEnabled; }
        public void setReportAnalysisAgentEnabled(boolean reportAnalysisAgentEnabled) { this.reportAnalysisAgentEnabled = reportAnalysisAgentEnabled; }
        public boolean isKnowledgeRetrievalAgentEnabled() { return knowledgeRetrievalAgentEnabled; }
        public void setKnowledgeRetrievalAgentEnabled(boolean knowledgeRetrievalAgentEnabled) { this.knowledgeRetrievalAgentEnabled = knowledgeRetrievalAgentEnabled; }
        public boolean isRecommendationAgentEnabled() { return recommendationAgentEnabled; }
        public void setRecommendationAgentEnabled(boolean recommendationAgentEnabled) { this.recommendationAgentEnabled = recommendationAgentEnabled; }
        public boolean isExplainabilityAgentEnabled() { return explainabilityAgentEnabled; }
        public void setExplainabilityAgentEnabled(boolean explainabilityAgentEnabled) { this.explainabilityAgentEnabled = explainabilityAgentEnabled; }
        public boolean isGeneralGuidanceAgentEnabled() { return generalGuidanceAgentEnabled; }
        public void setGeneralGuidanceAgentEnabled(boolean generalGuidanceAgentEnabled) { this.generalGuidanceAgentEnabled = generalGuidanceAgentEnabled; }
        public boolean isLongTermMemoryEnabled() { return longTermMemoryEnabled; }
        public void setLongTermMemoryEnabled(boolean longTermMemoryEnabled) { this.longTermMemoryEnabled = longTermMemoryEnabled; }
        public int getMaxAgentsPerRun() { return maxAgentsPerRun; }
        public void setMaxAgentsPerRun(int maxAgentsPerRun) { this.maxAgentsPerRun = maxAgentsPerRun; }
        public int getMaxMessageChars() { return maxMessageChars; }
        public void setMaxMessageChars(int maxMessageChars) { this.maxMessageChars = maxMessageChars; }
        public String getRoutingPolicyVersion() { return routingPolicyVersion; }
        public void setRoutingPolicyVersion(String routingPolicyVersion) { this.routingPolicyVersion = routingPolicyVersion; }
        public String getConsentPolicyVersion() { return consentPolicyVersion; }
        public void setConsentPolicyVersion(String consentPolicyVersion) { this.consentPolicyVersion = consentPolicyVersion; }
        public int getRetentionDays() { return retentionDays; }
        public void setRetentionDays(int retentionDays) { this.retentionDays = retentionDays; }
        public String getRetentionCleanupCron() { return retentionCleanupCron; }
        public void setRetentionCleanupCron(String retentionCleanupCron) { this.retentionCleanupCron = retentionCleanupCron; }
    }

    /**
     * Internal Python research AI service configuration (server-to-server only).
     * Disabled by default; never exposed directly to browser clients.
     */
    public static class ResearchAi {
        private boolean enabled = false;
        private String baseUrl = "http://127.0.0.1:8090";
        private int connectTimeoutMs = 5000;
        private int responseTimeoutMs = 180000;
        private String internalToken = "";

        public boolean isEnabled() { return enabled; }
        public void setEnabled(boolean enabled) { this.enabled = enabled; }
        public String getBaseUrl() { return baseUrl; }
        public void setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }
        public int getConnectTimeoutMs() { return connectTimeoutMs; }
        public void setConnectTimeoutMs(int connectTimeoutMs) { this.connectTimeoutMs = connectTimeoutMs; }
        public int getResponseTimeoutMs() { return responseTimeoutMs; }
        public void setResponseTimeoutMs(int responseTimeoutMs) { this.responseTimeoutMs = responseTimeoutMs; }
        public String getInternalToken() { return internalToken; }
        public void setInternalToken(String internalToken) { this.internalToken = internalToken; }

        public boolean isConfigured() {
            return enabled && baseUrl != null && !baseUrl.isBlank();
        }
    }
}
