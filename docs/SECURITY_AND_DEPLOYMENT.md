# Security and Deployment Checklist

Clearly distinguishes **implemented protections** from **pre-production recommendations**.

## 1. Authentication & Authorization
- [x] **Implemented**: Stateless JWT auth (`jjwt 0.12.6`) with role enforcement (`ROLE_PATIENT`, `ROLE_DOCTOR`, `ROLE_HOSPITAL_ADMIN`, `ROLE_PLATFORM_ADMIN`).
- [x] **Implemented**: Patient identity always derived from authenticated principal; client-supplied patient IDs ignored.
- [ ] **Recommendation**: Replace default development `JWT_SECRET` in `application.yml` with a high-entropy secret from a secret manager and enforce rotation.

## 2. Internal Python Service Authentication
- [x] **Implemented**: Optional `X-Internal-Token` header on `POST /api/assistant/analyze`, validated with constant-time `hmac.compare_digest` when `AI_INTERNAL_TOKEN` is set (`401` on missing/invalid token).
- [x] **Implemented**: Java `ResearchAiClient` sends `X-Internal-Token` only when `RESEARCH_AI_INTERNAL_TOKEN` is configured.
- [x] **Implemented**: `/health` intentionally remains unauthenticated for liveness probes and returns only minimal metadata.
- [ ] **Recommendation**: Always set identical strong random values for `AI_INTERNAL_TOKEN` and `RESEARCH_AI_INTERNAL_TOKEN` in staging/production.

## 3. Network Isolation & CORS
- [x] **Implemented**: Python `server.py` binds to `127.0.0.1:8090` by default, emits **zero** `Access-Control-*` headers, and returns `405` on `OPTIONS`.
- [x] **Implemented**: React frontend has zero references to port `8090`/`8091` and calls Java `/api/v1/...` only.
- [ ] **Recommendation**: Enforce firewall/security-group rules blocking all public ingress to port `8090`; deploy TLS termination in front of React/Java.

## 4. Explicit Consent & Auditability
- [x] **Implemented**: Per-request `aiConsentGranted` enforced in Java and Python (`consent is True`, HTTP `403`).
- [x] **Implemented**: React presents an unchecked affirmative consent checkbox only on `CONSENT_REQUIRED`, never persists consent in browser storage, and never inherits consent across turns.
- [x] **Implemented**: `assistant_runs` persists `consent_granted` and `consent_policy_version` (`assistant-consent-v1`).
- [ ] **Recommendation**: Have legal/compliance review disclosure text and the 90-day retention policy before general release.

## 5. Emergency Handling
- [x] **Implemented**: Deterministic `EmergencyScreeningRules` runs locally **before** consent prompts, LLM calls, or Python requests.

## 6. PHI Minimization & De-Identification Limitations
- [x] **Implemented**: Java screens text via `AiInputSecurityService` and constructs minimal de-identified `patient_context` (no `userId`, `patientId`, `name`, `email`, `phone`, `DOB`, `MRN`, `reportId`).
- [x] **Implemented**: `ResearchAiClient.stripIdentifierKeys(...)` strips forbidden ID keys recursively as defense-in-depth.
- [x] **Implemented**: Python enforces explicit `privacy_validator` before external PubMed/Serper calls and sanitizes echoed literals in responses.
- [ ] **Limitation / Recommendation**: Automated regex/pattern checks reduce risk but **cannot guarantee complete PHI removal** from arbitrary free text. Maintain user guidance, clinical governance, and data-processing agreements (BAAs) with external LLM providers where applicable.

## 7. Logging & Secret Management
- [x] **Implemented**: Python `SanitizingLogFilter` redacts configured API keys, `AI_INTERNAL_TOKEN`, URL query keys, Bearer tokens, Google API keys, and verbose provider error payloads (preserving HTTP status codes).
- [x] **Implemented**: Java `ResearchAiClient` and `AssistantOrchestrationService` never log tokens, patient data, or raw response bodies.
- [x] **Implemented**: `.env` files and `qdrant_data/` are in `.gitignore`; zero hardcoded keys in source.
- [ ] **Recommendation**: Add centralized monitoring/alerting for `429`/`503`/`504` rates and failed auth spikes.

## 8. Provider Reliability, Timeouts & Rate Limits
- [x] **Implemented**: Default `MAX_RETRIEVAL_ITERATIONS=1`; empty Qdrant skips embedding model load.
- [x] **Implemented**: Bounded outer retries (`MAX_PROVIDER_RETRIES`, default `1`, cap `2`), `Retry-After` handling (capped at `20s`), and workflow deadline (`MAX_WORKFLOW_TIME_SECONDS=150s`).
- [x] **Implemented**: Zero automatic POST retries from React or Java.
- [x] **Implemented**: Graceful fallback preserving normal assistant responses on `429`/`503`/timeout/`VALIDATION_FAILED`.
- [ ] **Recommendation (Blocker for scale)**: Provision adequate Gemini quota for `gemini-3.5-flash` (observed live `HTTP 429` in Phases 6 & 8) and evaluate async job polling instead of synchronous ~98s–180s HTTP requests.

## 9. Production Feature Flags & Optional Sources
- [x] **Implemented**: `ASSISTANT_ENABLED` and `RESEARCH_AI_ENABLED` both default to `false` in `application.yml`.
- [ ] **Recommendation**: Populate `qdrant_data/` and configure `SERPER_API_KEY` / `NCBI_EMAIL` / `NCBI_API_KEY` only after verifying licensing, quality curation, and privacy approvals.
