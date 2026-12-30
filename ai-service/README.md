# MediBridge Research AI Service

Internal, server-to-server Python subsystem for MediBridge implementing a five-agent CrewAI clinical decision-support research workflow with unified local + external evidence retrieval.

> Browser clients must **never** call this service directly. All browser traffic flows `React (:5173) → Java Spring Boot (:8080) → Python Research AI (127.0.0.1:8090)`.

## Five-Agent Architecture

1. **Clinical Text Clarifier Agent** (`CLARIFIER_MODEL`)
2. **Symptom RAG Analyzer Agent** (`RAG_ANALYZER_MODEL`)
3. **Evidence-Based Scanner Agent** (`EVIDENCE_SCANNER_MODEL`)
4. **Clinical Data Fusion Agent** (`DATA_FUSION_MODEL`)
5. **Adaptive Optimizer Agent** (`ADAPTIVE_OPTIMIZER_MODEL`)

## Implemented Modules (`ai_service/`)

- `ingestion.py` — PyMuPDF extraction, biomedical Unicode-safe cleaning, LangChain `RecursiveCharacterTextSplitter` chunking, stable IDs, metadata safety.
- `embeddings.py` — Reusable biomedical embedder (`pritamdeka/S-PubMedBert-MS-MARCO`, 768-dim, mean pooling, L2 normalized, lazy CPU/GPU loading).
- `vector_store.py` — Persistent local Qdrant vector store with dimension validation, filtering, delete-by-document, and collection info.
- `pubmed_client.py` — Official NCBI E-utilities client with calendar/leap-year date validation, retries, rate limiting, and sanitized errors.
- `serper_client.py` — Optional Serper web search client (`SERPER_API_KEY`) clearly distinguished from PubMed records.
- `evidence.py` — Validated unified `EvidenceItem` model supporting `pubmed`, `qdrant`, and `web_search` without assuming peer-review or clinical validation.
- `adaptive_retrieval.py` — Bounded adaptive retrieval controller (`STOP` / `NEED_MORE_EVIDENCE`), deduplication, and loop prevention.
- `retrieval_pipeline.py` — Unified Qdrant + PubMed + Serper coordinator; checks empty Qdrant before loading embeddings; enforces privacy validation before external retrieval.
- `orchestrator.py` — Five-agent CrewAI orchestration with `timings_ms`, output sanitization, bounded outer retries (`MAX_PROVIDER_RETRIES`), `Retry-After` handling, and workflow deadline (`MAX_WORKFLOW_TIME_SECONDS`).
- `server.py` — Loopback HTTP API (`GET /health`, `POST /api/assistant/analyze`) with optional constant-time `X-Internal-Token` enforcement, no browser CORS headers (`OPTIONS` → `405`), `SanitizingLogFilter`, and optional non-fatal embedding warmup (`AI_WARMUP_EMBEDDINGS`).

## Setup & Configuration

```powershell
cd ai-service
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Key environment variables (never commit `.env` or real keys):
- `GEMINI_API_KEY`, `CLARIFIER_MODEL`, `RAG_ANALYZER_MODEL`, `EVIDENCE_SCANNER_MODEL`, `DATA_FUSION_MODEL`, `ADAPTIVE_OPTIMIZER_MODEL`
- Current configured models: `gemini/gemini-3.5-flash-lite` (Clarifier, Adaptive Optimizer) and `gemini/gemini-3.5-flash` (RAG Analyzer, Evidence Scanner, Data Fusion)
- `AI_SERVICE_HOST=127.0.0.1`, `AI_SERVICE_PORT=8090`
- `AI_INTERNAL_TOKEN` (optional shared secret checked in `X-Internal-Token`)
- `MAX_RETRIEVAL_ITERATIONS=1` (allowed `1`–`10`)
- `MAX_PROVIDER_RETRIES=1` (hard cap `2`), `MAX_WORKFLOW_TIME_SECONDS=150` (cap `175`)
- `AI_WARMUP_EMBEDDINGS=false`
- Optional: `SERPER_API_KEY`, `NCBI_EMAIL`, `NCBI_API_KEY`, `QDRANT_URL`, `QDRANT_COLLECTION`

## Running & Testing

```powershell
python server.py
python -m pytest -q
```

Verified suite: **222 passed** (unit + local persistent Qdrant integration tests; no live API keys required for pytest).

## Safety & Limitations

- Research prototype only — not a diagnosis or prescription service.
- Emergency triage runs in Java before this service is invoked.
- Automated privacy/PHI checks cannot guarantee complete PHI detection; callers must submit de-identified queries only.
- Live `gemini-3.5-flash` calls are subject to upstream Gemini rate limits (`HTTP 429`), which return sanitized `429 provider_rate_limited` responses.
- `SERPER_API_KEY` is optional/unset by default and `qdrant_data/` must be populated before local corpus hits appear.
