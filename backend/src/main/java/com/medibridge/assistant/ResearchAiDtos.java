package com.medibridge.assistant;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Typed request/response contracts for server-to-server communication with the internal
 * Python MediBridge research AI service ({@code GET /health} and {@code POST /api/assistant/analyze}).
 *
 * <p>All response records ignore unknown fields and normalize missing collections/maps to empty
 * immutable instances so optional fields never cause deserialization or null-pointer failures.</p>
 */
public final class ResearchAiDtos {

    private ResearchAiDtos() {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record AnalyzeRequest(
            @JsonProperty("message") String message,
            @JsonProperty("consent") boolean consent,
            @JsonProperty("patient_context") Map<String, Object> patientContext,
            @JsonProperty("research_query") String researchQuery
    ) {
        public AnalyzeRequest {
            patientContext = patientContext == null
                    ? Map.of()
                    : Collections.unmodifiableMap(new LinkedHashMap<>(patientContext));
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record HealthResponse(
            @JsonProperty("status") String status,
            @JsonProperty("service") String service,
            @JsonProperty("workflow") String workflow
    ) {
        public boolean isHealthy() {
            return "ok".equalsIgnoreCase(status);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Citation(
            @JsonProperty("evidence_id") String evidenceId,
            @JsonProperty("source_type") String sourceType,
            @JsonProperty("source_name") String sourceName,
            @JsonProperty("title") String title,
            @JsonProperty("pmid") String pmid,
            @JsonProperty("doi") String doi,
            @JsonProperty("url") String url,
            @JsonProperty("document_name") String documentName,
            @JsonProperty("page_number") Integer pageNumber,
            @JsonProperty("publication_date") String publicationDate,
            @JsonProperty("journal") String journal,
            @JsonProperty("peer_reviewed") Boolean peerReviewed,
            @JsonProperty("clinically_validated") Boolean clinicallyValidated
    ) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SourceStatus(
            @JsonProperty("source") String source,
            @JsonProperty("status") String status,
            @JsonProperty("retrieved_count") Integer retrievedCount,
            @JsonProperty("added_count") Integer addedCount,
            @JsonProperty("error_code") String errorCode,
            @JsonProperty("error_message") String errorMessage
    ) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AnalyzeResponse(
            @JsonProperty("answer") String answer,
            @JsonProperty("agent_outputs") Map<String, String> agentOutputs,
            @JsonProperty("evidence") List<Map<String, Object>> evidence,
            @JsonProperty("evidence_by_source") Map<String, List<Map<String, Object>>> evidenceBySource,
            @JsonProperty("citations") List<Citation> citations,
            @JsonProperty("retrieval_status") String retrievalStatus,
            @JsonProperty("external_evidence_status") String externalEvidenceStatus,
            @JsonProperty("source_statuses") List<SourceStatus> sourceStatuses,
            @JsonProperty("iterations_completed") Integer iterationsCompleted,
            @JsonProperty("duplicate_count") Integer duplicateCount,
            @JsonProperty("stopping_reason") String stoppingReason,
            @JsonProperty("retrieval_metadata") Map<String, Object> retrievalMetadata,
            @JsonProperty("disclaimer") String disclaimer
    ) {
        public AnalyzeResponse {
            answer = answer == null ? "" : answer;
            agentOutputs = agentOutputs == null
                    ? Map.of()
                    : Collections.unmodifiableMap(new LinkedHashMap<>(agentOutputs));
            evidence = evidence == null ? List.of() : List.copyOf(evidence);
            if (evidenceBySource == null) {
                evidenceBySource = Map.of();
            } else {
                Map<String, List<Map<String, Object>>> copied = new LinkedHashMap<>();
                for (Map.Entry<String, List<Map<String, Object>>> entry : evidenceBySource.entrySet()) {
                    copied.put(entry.getKey(), entry.getValue() == null ? List.of() : List.copyOf(entry.getValue()));
                }
                evidenceBySource = Collections.unmodifiableMap(copied);
            }
            citations = citations == null ? List.of() : List.copyOf(citations);
            sourceStatuses = sourceStatuses == null ? List.of() : List.copyOf(sourceStatuses);
            retrievalMetadata = retrievalMetadata == null
                    ? Map.of()
                    : Collections.unmodifiableMap(new LinkedHashMap<>(retrievalMetadata));
        }
    }
}
