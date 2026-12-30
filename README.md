# MediBridge AI

MediBridge is an explainable AI-powered healthcare navigation and clinical decision-support research prototype built as a three-tier system:

- **React Frontend** (`src/`): React 18, TypeScript, Vite, Tailwind CSS, Radix UI, Lucide icons, Vitest.
- **Java Backend Control Plane** (`backend/`): Spring Boot 3.4.1, Java 21, Spring Security with JWT (`jjwt` 0.12.6), Spring Data JPA, Flyway migrations (`V1`–`V8`), MySQL 8.0, Apache PDFBox 3.0.3.
- **Python Research AI Service** (`ai-service/`): Python 3.11+, CrewAI five-agent workflow, Google Gemini (`google-genai`), PyTorch + Hugging Face Transformers (`pritamdeka/S-PubMedBert-MS-MARCO`, 768-dim), Qdrant client (local persistent storage), PyMuPDF, LangChain text splitters, NCBI PubMed E-utilities, optional Serper web search.

> **Important safety notice:** MediBridge provides informational healthcare guidance only. It is **not** a medical diagnosis or prescription tool. Deterministic local emergency screening always runs before any AI processing. Both `ASSISTANT_ENABLED` and `RESEARCH_AI_ENABLED` default to `false` in `backend/src/main/resources/application.yml`.

## Documentation

- [Architecture & Data Flows](docs/ARCHITECTURE.md) — System overview, request lifecycle, consent, emergency screening, five-agent research pipeline, provenance, persistence, and fallbacks.
- [Developer Setup Guide](docs/SETUP.md) — Local environment setup, environment variables, startup order, test commands, and troubleshooting.
- [API Reference](docs/API.md) — Existing Auth, Assistant (Java), and internal Research AI (Python) endpoints, schemas, errors, and timeouts.
- [Security & Deployment Checklist](docs/SECURITY_AND_DEPLOYMENT.md) — Implemented controls vs. pre-production recommendations.
- [Synthetic Demonstration Guide](docs/DEMO_GUIDE.md) — Step-by-step demo script using synthetic data only.
- [Python AI Service README](ai-service/README.md) — AI-service modules, retrieval sources, and testing details.

## Repository Structure

```text
Medibridge/
├── src/                    # React + TypeScript frontend
│   ├── components/         # UI, layout, common, voice components
│   ├── config/             # env.ts (global 15s & assistant 180s timeouts)
│   ├── hooks/              # API query and voice conversation hooks
│   ├── lib/                # utilities, researchEvidence.ts sanitization/provenance
│   ├── pages/              # auth, patient, doctor, admin, public pages
│   ├── schemas/            # Zod validation schemas
│   ├── services/           # api/client.ts, api/assistantService.ts, voice/
│   └── types/              # TypeScript domain & Research AI contracts
├── backend/                # Spring Boot 3.4.1 / Java 21 control plane
│   ├── src/main/java/com/medibridge/
│   │   ├── ai/ appointment/ assessment/ assistant/ audit/ auth/
│   │   ├── common/ config/ consent/ directory/ doctor/ exception/
│   │   └── hospital/ notification/ patient/ report/ security/ user/
│   └── src/main/resources/
│       ├── application.yml
│       └── db/migration/   # Flyway V1–V8
├── ai-service/             # Internal server-to-server Python Research AI
│   ├── server.py           # Loopback HTTP API, X-Internal-Token, no CORS
│   ├── ai_service/         # agents, orchestrator, ingestion, embeddings,
│   │                       # vector_store, pubmed_client, serper_client,
│   │                       # evidence, adaptive_retrieval, retrieval_pipeline
│   └── tests/              # pytest suite (222 tests)
└── docs/                   # Phase 9 architecture, setup, API, security, demo docs
```

## Current Verified Status

| Layer | Automated Tests | Status |
|---|---|---|
| React Frontend | `npm test` — 10 files, 96 passed; `tsc --noEmit` & `vite build` pass | Verified |
| Java Backend | Assistant & Research AI suite — 10 classes, 90 passed | Verified |
| Python AI Service | `pytest -q` — 222 passed | Verified |
| Live Integration | `React → Java → Python → MySQL` verified with synthetic data, JWT, consent audit, emergency short-circuit, and graceful fallback on live Gemini `HTTP 429` | Staging/pilot ready; live `gemini-3.5-flash` enrichment subject to upstream quota |
