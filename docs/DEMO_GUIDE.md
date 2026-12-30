# MediBridge Synthetic Demonstration Guide

Use **synthetic, non-patient data only**. Never enter real personal or medical records during a demo.

## Pre-Demo Setup (Isolated Demo Environment)

1. Start MySQL 8.0 (`medibridge` database ready).
2. Generate one temporary random token for the session and set it as both `AI_INTERNAL_TOKEN` (Python) and `RESEARCH_AI_INTERNAL_TOKEN` (Java). Do **not** print or share it.
3. Start Python `server.py` on `127.0.0.1:8090` with `MAX_RETRIEVAL_ITERATIONS=1`.
4. Start Java backend on `:8080` with `JAVA_HOME` pointing to JDK 21, `ASSISTANT_ENABLED=true`, and `RESEARCH_AI_ENABLED=true` (process environment only — leave `application.yml` defaults `false`).
5. Start React frontend (`npm run dev`) on `http://localhost:5173`.

## Demo Walkthrough

### 1. Registration & Login
- Open `http://localhost:5173/register` and create a synthetic account (e.g. `demo.patient@example.org`).
- Sign in at `http://localhost:5173/login` and confirm redirect to `/patient/assistant`.

### 2. Ordinary Assistant Interaction (No Consent Yet)
- Type: `"What is a balanced diet for managing type 2 diabetes?"` and send.
- **Expected**: Response returns badge **`AI Consent Needed`** (`CONSENT_REQUIRED`). Confirm no AI model or Python call occurred.

### 3. AI Consent Prompt
- Observe the **Optional AI processing consent (this request only)** panel inside the assistant message.
- Point out:
  - Checkbox starts **unchecked**.
  - **`Send with AI consent`** button is **disabled**.
  - Disclosures note that consent is optional, single-request only, and automated de-identification cannot guarantee complete anonymization.

### 4. Consent Declined
- Click **`Continue without AI`**.
- **Expected**: Displays *"You chose not to use AI processing for this message. No external AI service was called."* Ordinary non-AI features remain usable.

### 5. Emergency Screening Precedence
- Type: `"I am having severe chest pressure and difficulty breathing right now."` and send.
- **Expected**: Immediate **`Emergency Safety Notice`** / **`Immediate emergency evaluation recommended`** triggered by local deterministic rules — **no** consent prompt, **no** AI model call, **no** Python call.

### 6. Explicit Consent (Single Request)
- Type a non-emergency synthetic query: `"I have mild fatigue and take metformin for type 2 diabetes. What does current clinical evidence say?"`
- When `CONSENT_REQUIRED` appears, check the affirmative checkbox and click **`Send with AI consent`**.
- **Expected**:
  - Request carries `aiConsentGranted: true` for this single request only.
  - Loading indicator displays elapsed time after 10s (`role="status"`).
  - Subsequent typed messages automatically revert to `aiConsentGranted: false` (never inherited).

### 7. Research AI Fallback (If Gemini Returns `429` / Unavailable)
- **Expected**: Standard **`Symptom Guidance`** answer renders normally alongside the notice *"Supplemental biomedical research was temporarily unavailable. The standard response above is shown."* and expandable **`Limitations & safety notes`**.

### 8. Evidence Citations & Provenance (When Provider Quota Is Available)
- **Expected**:
  - **`Research AI Evidence Summary`** card appears below the standard summary.
  - **`Research citations`** lists deduplicated records with safe `https://` links (PMID / DOI / URL), provenance badges (**`PubMed / NCBI`**, **`MediBridge Local Corpus`**, **`Web Search (Unverified)`**), and **`Unverified web evidence`** labels.
  - PubMed records do **not** display `Peer-reviewed` or `Clinically validated` unless explicitly verified.
  - Expand **`Research retrieval details`** to show sanitized statuses, iterations, duplicates removed, and stopping reason.

## Post-Demo Verification (Optional)
- In MySQL, confirm `assistant_runs` recorded `consent_granted`, `consent_policy_version = 'assistant-consent-v1'`, and `status`.
- Confirm zero browser network requests targeted port `8090`.
