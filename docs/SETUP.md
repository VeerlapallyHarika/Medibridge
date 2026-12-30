# MediBridge Developer Setup Guide

## Prerequisites

- **Java**: JDK 21 (if multiple JDKs are installed, set `JAVA_HOME` to JDK 21).
- **MySQL**: MySQL 8.0 running on `localhost:3306`.
- **Python**: Python 3.11+ (`ai-service/.venv`).
- **Node.js & npm**: Node.js 20+ (verified with Node `v22.18.0`, npm `11.19.1`).

Never commit `.env` files, API keys, passwords, or real patient data.

## 1. MySQL Database

Ensure MySQL 8.0 is running on port `3306`. The backend JDBC URL creates the `medibridge` database automatically if absent (`createDatabaseIfNotExist=true`), and Flyway automatically validates and applies `V1`–`V8` on startup.

```sql
-- Optional verification only (do NOT drop or reset existing data)
SHOW DATABASES LIKE 'medibridge';
```

## 2. Python Research AI Service (`ai-service/`)

```powershell
cd ai-service
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Configure `ai-service/.env` (use placeholder descriptions below — never commit real values):

| Variable | Required | Default / Example | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | Yes (live) | *(secret)* | Shared Google Gemini API key |
| `CLARIFIER_MODEL` | Yes | `gemini/gemini-3.5-flash-lite` | Agent 1 model identifier |
| `RAG_ANALYZER_MODEL` | Yes | `gemini/gemini-3.5-flash` | Agent 2 model identifier |
| `EVIDENCE_SCANNER_MODEL` | Yes | `gemini/gemini-3.5-flash` | Agent 3 model identifier |
| `DATA_FUSION_MODEL` | Yes | `gemini/gemini-3.5-flash` | Agent 4 model identifier |
| `ADAPTIVE_OPTIMIZER_MODEL` | Yes | `gemini/gemini-3.5-flash-lite` | Agent 5 model identifier |
| `*_API_KEY` (per-agent) | No | *(empty)* | Optional override for individual agents |
| `AI_SERVICE_HOST` | No | `127.0.0.1` | Bind host (keep loopback/private) |
| `AI_SERVICE_PORT` | No | `8090` | Listen port |
| `AI_INTERNAL_TOKEN` | Recommended | *(secret)* | Shared secret required in `X-Internal-Token` |
| `MAX_RETRIEVAL_ITERATIONS` | No | `1` | Bounded retrieval loops (`1`–`10`) |
| `MAX_PROVIDER_RETRIES` | No | `1` | Outer bounded retries on `429`/`503`/`504` (`0`–`2`) |
| `MAX_WORKFLOW_TIME_SECONDS` | No | `150` | Deadline inside Java's `180s` timeout (`10`–`175`) |
| `AI_WARMUP_EMBEDDINGS` | No | `false` | Optional non-fatal background model warmup |
| `QDRANT_URL` / `QDRANT_COLLECTION` | No | `http://localhost:6333` / `medibridge_pubmed` | Qdrant configuration |
| `SERPER_API_KEY` | No | *(empty)* | Optional web search evidence source |
| `NCBI_EMAIL` / `NCBI_API_KEY` | No | *(empty)* | Optional higher PubMed rate limits |

## 3. Java Spring Boot Backend (`backend/`)

Configure environment variables (or a gitignored `backend/.env` loaded by your launcher):

| Variable | Default | Purpose |
|---|---|---|
| `SERVER_PORT` | `8080` | Backend HTTP port |
| `DB_URL` | `jdbc:mysql://localhost:3306/medibridge?...` | MySQL JDBC URL |
| `DB_USERNAME` / `DB_PASSWORD` | `root` / `root` | MySQL credentials (override outside dev) |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed browser origins |
| `JWT_SECRET` | *(dev placeholder)* | **Must** be overridden with a strong secret outside dev |
| `ASSISTANT_ENABLED` | `false` | Master assistant feature flag |
| `RESEARCH_AI_ENABLED` | `false` | Research AI integration flag (requires `ASSISTANT_ENABLED=true`) |
| `RESEARCH_AI_BASE_URL` | `http://127.0.0.1:8090` | Internal Python URL |
| `RESEARCH_AI_CONNECT_TIMEOUT_MS` | `5000` | HTTP connect timeout (ms) |
| `RESEARCH_AI_RESPONSE_TIMEOUT_MS` | `180000` | HTTP response timeout (ms) |
| `RESEARCH_AI_INTERNAL_TOKEN` | *(empty)* | Must match `AI_INTERNAL_TOKEN` on Python |
| `AI_PROVIDER` / `AI_API_KEY` / `AI_MODEL` / `AI_BASE_URL` | *(empty)* | Primary Java AI gateway |

## 4. React Frontend (repository root)

```powershell
npm install
```

Vite dev server proxies `/api` to `VITE_PROXY_TARGET` (default `http://localhost:8080`). Optional variables: `VITE_API_BASE_URL` (default `/api/v1`), `VITE_APP_NAME`, `VITE_APP_TAGLINE`.

## 5. Starting Services (Correct Order)

1. **MySQL 8.0** running on `localhost:3306`.
2. **Python AI Service** (loopback only):
   ```powershell
   cd ai-service
   .\.venv\Scripts\python.exe server.py
   ```
   Verify: `GET http://127.0.0.1:8090/health`.
3. **Java Backend**:
   ```powershell
   cd backend
   $env:JAVA_HOME = "C:\Program Files\Java\jdk-21.0.13.1"
   .\mvnw.cmd spring-boot:run
   ```
   Verify: `GET http://localhost:8080/actuator/health`.
4. **React Frontend**:
   ```powershell
   npm run dev
   ```
   Open `http://localhost:5173`.

## 6. Running Automated Tests

```powershell
# Python full suite (222 tests)
cd ai-service
.\.venv\Scripts\python.exe -m pytest -q

# Java assistant & Research AI tests (90 tests; quote -Dtest in PowerShell)
cd backend
.\mvnw.cmd test "-Dtest=ResearchAiClientTest,AssistantResearchAiIntegrationTest,AssistantPhase1IntegrationTest,AssistantPhase2IntegrationTest,AssistantPhase3RoutingRegressionIntegrationTest,AssistantWorkflowIntegrationTest,AssistantRoutingPolicyTest,AssistantAgentRegistryTest,OpenAiCompatibleChatProviderTest,AiGatewayServiceTest"

# React frontend tests (96 tests), typecheck, and production build
npm test
npm run lint
npm run build
```

## 7. Troubleshooting

- **Python `401 unauthorized`**: Ensure `AI_INTERNAL_TOKEN` (Python) and `RESEARCH_AI_INTERNAL_TOKEN` (Java) match exactly.
- **Python `429 provider_rate_limited`**: Upstream Gemini quota/rate limit reached (`gemini-3.5-flash`). Wait for quota reset or configure approved capacity; Java degrades gracefully to `researchAiStatus: "UNAVAILABLE"`.
- **Assistant returns `503` / disabled message**: Confirm both `ASSISTANT_ENABLED=true` and `RESEARCH_AI_ENABLED=true` in your isolated test environment.
- **Port `8090` already in use**: Check with `Get-NetTCPConnection -LocalPort 8090` and confirm no stale `python.exe server.py` process is running from older code.
- **Frontend timeout**: Ordinary API calls time out at `15s`; assistant `sendMessage` and `uploadReportAndMessage` use `180s` (`env.assistantRequestTimeoutMs`).
