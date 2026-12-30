# MediBridge API Reference

Only existing, verified endpoints are documented below. Browser clients call the **Java API** (`/api/v1/...`) only. The **Python API** (`127.0.0.1:8090`) is internal server-to-server only.

---

## 1. Authentication API (`/api/v1/auth`)

Source: [AuthController.java](../backend/src/main/java/com/medibridge/auth/AuthController.java)

| Method | Path | Auth | Notes |
|---|---|---|---|
| `POST` | `/api/v1/auth/register/patient` | Public | Creates a patient account (`201 Created`). |
| `POST` | `/api/v1/auth/register/doctor` | Public | Submits clinician application (`201 Created`). |
| `POST` | `/api/v1/auth/login` | Public | Returns `{ accessToken, refreshToken, ... }` (`200 OK`). |
| `POST` | `/api/v1/auth/refresh` | Public | Exchanges refresh token for new access token (`200 OK`). |
| `POST` | `/api/v1/auth/logout` | Bearer JWT | Invalidates session (`204 No Content`). |
| `GET` | `/api/v1/auth/me` | Bearer JWT | Returns current authenticated user. |
| `POST` | `/api/v1/auth/forgot-password` | Public | Initiates password reset flow. |
| `POST` | `/api/v1/auth/reset-password` | Public | Completes password reset. |
| `POST` | `/api/v1/auth/change-password` | Bearer JWT | Updates password. |

---

## 2. Patient Assistant API (`/api/v1/patient/assistant`)

Source: [AssistantController.java](../backend/src/main/java/com/medibridge/assistant/AssistantController.java)
All endpoints require `Authorization: Bearer <JWT>` with `ROLE_PATIENT`.

| Method | Path | Timeout (UI) | Description |
|---|---|---|---|
| `GET` | `/status` | `15s` | Feature flags, disclosures (`aiConsentDisclosure`, `emergencyScreeningDisclosure`), retention policy. |
| `POST` | `/conversations` | `15s` | Creates a conversation (`201`). Optional `{ title }`. |
| `GET` | `/conversations` | `15s` | Lists patient's conversations. |
| `DELETE` | `/conversations/{conversationId}` | `15s` | Deletes a conversation (`204`). |
| `GET` | `/conversations/{conversationId}/messages` | `15s` | Lists messages chronologically. |
| `POST` | `/conversations/{conversationId}/messages` | **`180s`** | Sends a message and runs emergency screening, consent check, orchestration, and optional Research AI (`201`). |
| `GET` | `/conversations/{conversationId}/reports` | `15s` | Lists reports attached to the conversation. |
| `POST` | `/conversations/{conversationId}/reports` | **`180s`** | Multipart PDF upload + optional message (`aiConsentGranted` defaults `false`, `201`). |
| `GET` | `/conversations/{conversationId}/workflow` | `15s` | Latest workflow snapshot. |
| `GET` | `/conversations/{conversationId}/workflow/stream` | SSE | Live Server-Sent Events workflow updates. |
| `GET` | `/runs/{runId}/workflow` | `15s` | Workflow snapshot for a specific run. |
| `POST` | `/conversations/{conversationId}/runs/cancel` | `15s` | Cancels active run in conversation. |
| `POST` | `/runs/{runId}/cancel` | `15s` | Cancels specific run. |

### `POST /messages` Request Body

```json
{
  "message": "string (required, max 20000 chars)",
  "aiConsentGranted": false,
  "locale": "en-IN",
  "reportId": "optional",
  "symptomContext": {
    "primarySymptoms": "optional",
    "duration": "optional",
    "severity": "MILD | MODERATE | SEVERE | CRITICAL",
    "age": 48,
    "biologicalSex": "optional",
    "existingConditions": "optional",
    "currentMedications": "optional",
    "allergies": "optional",
    "redFlagChecklist": {
      "chestPainOrPressure": false,
      "difficultyBreathing": false,
      "suddenWeaknessOrNumbness": false,
      "severeBleeding": false,
      "lossOfConsciousness": false,
      "suicidalOrSelfHarmThoughts": false
    }
  }
}
```

### `AssistantResponse` (`structuredOutput` Research AI fields)

Existing top-level fields (`conversationId`, `runId`, `runStatus`, `message`, `responseType`, `urgencyLevel`, `emergencyAlertTriggered`, `aiConsentGranted`, `llmUsed`, `model`, `selectedAgents`, `executedAgents`, `routingReasons`, `summary`, `keyPoints`, `limitations`, `nextSteps`, `questionsForDoctor`, `recommendedSpecialties`, `emergencyGuidance`, `structuredOutput`, `disclaimer`, `retentionDays`, `createdAt`) remain unchanged.

Optional Research AI fields inside `structuredOutput`:
- `researchAiUsed` (`boolean`)
- `researchAiStatus` (`"SUCCEEDED" | "UNAVAILABLE" | "VALIDATION_FAILED" | "INPUT_REJECTED"`)
- `researchAiAnswer` (`string`)
- `citations` (`Citation[]`: `evidenceId`, `sourceType`, `sourceName`, `title`, `pmid`, `doi`, `url`, `documentName`, `pageNumber`, `publicationDate`, `journal`, `peerReviewed` nullable boolean, `clinicallyValidated` boolean)
- `evidence`, `evidenceBySource`, `retrievalStatus`, `externalEvidenceStatus`, `sourceStatuses`, `iterationsCompleted`, `duplicateCount`, `stoppingReason`, `retrievalMetadata`, `researchDisclaimer`, `limitations`
- `knowledgeSources` (merged with deduplicated safe links labeled `PubMed / NCBI`, `MediBridge Local Corpus`, `Web Search (Unverified)`)

### Common Java Error Codes

- `400`: Invalid payload / validation error
- `401`: Missing, invalid, or expired JWT
- `403`: Forbidden (wrong role or ownership)
- `499` (client-side): Aborted by user `AbortSignal`
- `503`: Assistant disabled (`ASSISTANT_ENABLED=false`) or service unavailable
- `504` (client-side): Timeout (`15s` global, `180s` assistant)

---

## 3. Internal Python Research AI API (`http://127.0.0.1:8090`)

Source: [server.py](../ai-service/server.py) — **Not exposed to browsers (no CORS headers; `OPTIONS` returns `405`).**

| Method | Path | Auth | Timeout (from Java) | Description |
|---|---|---|---|---|
| `GET` | `/health` | None (liveness only) | `5s` | Returns `{"status": "ok", "service": "medibridge-research-ai", "workflow": "five_agent_retrieval"}`. |
| `POST` | `/api/assistant/analyze` | `X-Internal-Token` (when `AI_INTERNAL_TOKEN` is set) | `180s` (no POST retry) | Runs five-agent retrieval workflow and returns structured evidence response. |

### `POST /api/assistant/analyze` Request Body

```json
{
  "message": "de-identified concern (required)",
  "consent": true,
  "patient_context": {},
  "research_query": "optional de-identified query"
}
```

### Python Error Responses (Sanitized)

- `400`: `message_required`, `empty_request_body`, `invalid_json`, `patient_context_must_be_object`, `research_query_must_be_string`, `privacy_validation_failed`
- `401`: `unauthorized` (missing or invalid `X-Internal-Token` when configured)
- `403`: `explicit_consent_required` (`consent` is not strictly `true`)
- `404`: `not_found`
- `405`: `method_not_allowed` (`OPTIONS`)
- `413`: `invalid_request_size` (> `1,000,000` bytes)
- `429`: `provider_rate_limited` (upstream LLM rate limit/quota exhausted)
- `503`: `provider_unavailable` (upstream LLM temporary overload)
- `500`: `ai_workflow_failed` (sanitized message; exception class name logged only)
