# MediBridge Architecture

## 1. High-Level System Architecture

Java Spring Boot is the authoritative control plane. The browser communicates **only** with the authenticated Java API (via Vite dev proxy `/api` in development). The Python Research AI service is strictly internal, server-to-server, binds to `127.0.0.1:8090` by default, and emits no browser CORS headers.

```mermaid
flowchart LR
    Browser["React Frontend (:5173)"] -->|"HTTPS / JWT (/api/v1/...)"| Java["Spring Boot Backend (:8080)"]
    Java -->|"JPA / Flyway V1-V8"| MySQL[("MySQL 8.0 (medibridge)")]
    Java -->|"Primary LLM (optional)"| PrimaryLLM["OpenAI-Compatible Gateway"]
    Java -->|"Server-to-Server HTTP + X-Internal-Token (127.0.0.1:8090)"| Python["Python Research AI Service"]
    Python -->|"CrewAI 5 Agents"| Gemini["Google Gemini API"]
    Python -->|"E-utilities (de-identified query)"| PubMed["PubMed / NCBI"]
    Python -->|"Optional (SERPER_API_KEY)"| Serper["Serper Web Search"]
    Python -->|"Local Persistent Store"| Qdrant[("Qdrant (qdrant_data/)")]
```

## 2. React → Java → Python Request Flow

1. User submits a message in [MultiAgentAssistantPage.tsx](../src/pages/patient/MultiAgentAssistantPage.tsx) through [assistantService.ts](../src/services/api/assistantService.ts).
2. [client.ts](../src/services/api/client.ts) sends `POST /api/v1/patient/assistant/conversations/{conversationId}/messages` with the JWT `Authorization: Bearer <token>` header and an assistant-specific `180000 ms` timeout (global timeout remains `15000 ms`). No automatic POST retries occur.
3. Spring Security (`SecurityConfig.java`) validates the stateless JWT and enforces `ROLE_PATIENT` on `/api/v1/patient/**`.
4. [AssistantController.java](../backend/src/main/java/com/medibridge/assistant/AssistantController.java) derives user identity solely from `SecurityUtils.requireCurrentUser()` (never from client-supplied IDs).
5. [AssistantOrchestrationService.java](../backend/src/main/java/com/medibridge/assistant/AssistantOrchestrationService.java) runs:
   - Deterministic emergency screening (`EmergencyScreeningRules`).
   - Explicit consent check (`aiConsentGranted == true`).
   - Feature gate check (`AssistantFeatureGate.isResearchAiEnabled()` requires **both** `app.assistant.enabled=true` and `app.research-ai.enabled=true`).
   - Input security screening (`AiInputSecurityService`).
   - Minimal de-identified `patient_context` construction (clinical fields only; strips IDs, names, emails, phones, DOB, MRN, `reportId`).
   - Server-to-server `ResearchAiClient.analyze(...)` call with optional `X-Internal-Token` and no automatic POST retries.
   - Output validation (`AiOutputValidator`) on the returned `answer`.
   - Persistence of conversation, run (with consent audit), and message records in MySQL.
6. React renders the standard response, optional `Research AI Evidence Summary`, deduplicated `Research citations`, sanitized `Research retrieval details`, limitations, and disclaimers via [researchEvidence.ts](../src/lib/researchEvidence.ts).

## 3. Authentication & Authorization

- Stateless JWT sessions (`SessionCreationPolicy.STATELESS`) via `jjwt 0.12.6`.
- Role-based route rules in `SecurityConfig.java`:
  - `/api/v1/patient/**` → `ROLE_PATIENT`
  - `/api/v1/doctor/**` → `ROLE_DOCTOR`
  - `/api/v1/hospital-admin/**` → `ROLE_HOSPITAL_ADMIN`
  - `/api/v1/admin/**` → `ROLE_PLATFORM_ADMIN`
- Internal Python service accepts optional `X-Internal-Token` checked with constant-time `hmac.compare_digest` when `AI_INTERNAL_TOKEN` is configured. `OPTIONS` returns `405` and no `Access-Control-*` headers are emitted.

## 4. Explicit Per-Request AI Consent Flow

```mermaid
sequenceDiagram
    participant U as Patient (Browser)
    participant R as React UI
    participant J as Java Backend
    participant P as Python Research AI

    U->>R: Submit message
    R->>J: POST /messages (aiConsentGranted: false)
    J->>J: Run local deterministic emergency screening
    alt Emergency detected
        J-->>R: EMERGENCY_ESCALATION (no AI, no Python)
    else Non-emergency, no consent
        J->>J: Persist run (BLOCKED, consent_granted=0, policy=assistant-consent-v1)
        J-->>R: CONSENT_REQUIRED
        R-->>U: Show unchecked per-request consent prompt
        alt User declines
            U->>R: Click "Continue without AI"
            R-->>U: Show declined note (zero AI calls)
        else User checks box & affirms
            U->>R: Check box + click "Send with AI consent"
            R->>J: POST /messages (aiConsentGranted: true)
            J->>J: Persist consent_granted=1 + policy version
            J->>P: POST /api/assistant/analyze (de-identified context)
            P-->>J: Structured response + citations + statuses
            J-->>R: AssistantResponse (validated)
        end
    end
```

- Consent is **never** preselected, **never** stored in `localStorage`/`sessionStorage`, and **never** inherited by later messages.

## 5. Five-Agent Research Workflow (`ai-service/`)

```mermaid
flowchart TD
    In["De-identified message + clinical context"] --> C["1. Clinical Text Clarifier (clarifier)"]
    C -->|"RESEARCH_QUERY + privacy_validator"| Ret["RetrievalPipeline"]
    Ret --> Q["Qdrant (local persistent)"]
    Ret --> PM["PubMed / NCBI E-utilities"]
    Ret --> S["Serper Web Search (optional)"]
    Q & PM & S --> Dedup["Unified EvidenceItem + Dedup"]
    Dedup --> RAG["2. Symptom RAG Analyzer"]
    RAG --> Scan["3. Evidence-Based Scanner"]
    Scan --> Fuse["4. Clinical Data Fusion"]
    Fuse --> Opt["5. Adaptive Optimizer (STOP / NEED_MORE_EVIDENCE)"]
    Opt -->|"max_iterations default=1"| Out["Sanitized JSON response + citations + timings_ms"]
```

- **Default `MAX_RETRIEVAL_ITERATIONS=1`** keeps runtime predictable under the 180s budget (configurable `1–10`).
- **Empty Qdrant short-circuit**: `RetrievalPipeline._retrieve_qdrant()` checks `get_collection_info()` before loading `pritamdeka/S-PubMedBert-MS-MARCO`.
- **Bounded retries**: `_execute_with_bounded_retry(...)` enforces `MAX_PROVIDER_RETRIES` (default `1`, hard cap `2`), respects `Retry-After` headers (clamped to `20s`), and enforces `MAX_WORKFLOW_TIME_SECONDS` (default `150s`, cap `175s`).

## 6. Evidence Provenance & Citation Handling

- Supported `source_type` values in `ai_service/evidence.py`: `pubmed`, `qdrant`, `web_search`.
- Deduplication priority: **PubMed > Qdrant > web_search** (by PMID, normalized DOI, normalized URL).
- `peer_reviewed` remains nullable (`null`) unless explicitly verified — PubMed indexing is **never** assumed to mean peer-reviewed.
- `clinically_validated` is `true` only when explicitly reported `true` by the source, and **never** `true` for `web_search`.
- React [researchEvidence.ts](../src/lib/researchEvidence.ts) enforces `https://`-only URLs (blocking `javascript:`, `data:`, `http:`, and embedded credentials), builds safe PMID/DOI links, deduplicates citations and `knowledgeSources`, and omits raw `errorMessage` strings from `sourceStatuses`.

## 7. Database Persistence & Flyway Migrations

Schema is managed in `backend/src/main/resources/db/migration/`:
- `V1__init_schema.sql` — Core users, profiles, reports, appointments, assessments, consent, audit tables.
- `V2__governance_config.sql` — Governance settings.
- `V3__real_directory_and_claims.sql` — Directory & clinician claims.
- `V4__hyderabad_directory_external_ids_and_listing_fields.sql` — Directory external IDs & fields.
- `V5__appointment_request_workflow.sql` — Appointment workflow.
- `V6__assistant_core.sql` — `assistant_conversations`, `assistant_messages`, `assistant_runs`.
- `V7__assistant_phase1.sql` — Consent (`consent_granted`, `consent_policy_version`), model metadata, agent results JSON.
- `V8__assistant_timestamp_precision.sql` — Millisecond timestamp precision.

No new migrations were required for Research AI integration; fields live inside `assistant_messages.structured_output_json`.

## 8. Error Handling & Graceful Fallback

- **Python unreachable / timeout / `429` / `500` / invalid output**: Java catches the error, logs only the status or exception class name, keeps the standard assistant response intact, sets `structuredOutput.researchAiUsed = false` and `researchAiStatus = "UNAVAILABLE"` (or `"VALIDATION_FAILED"` / `"INPUT_REJECTED"`), and appends a safe limitation note.
- **Partial retrieval failures**: Qdrant, PubMed, and Serper fail independently; healthy sources remain in `evidence` and `sourceStatuses`.
- **Frontend errors**: [formatSafeAssistantError](../src/lib/researchEvidence.ts) displays sanitized user-friendly messages and offers a user-initiated `"Try again"` button only for safe retryable errors.
