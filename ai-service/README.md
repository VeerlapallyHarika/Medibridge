# MediBridge research AI service

This Python service is the research AI subsystem for MediBridge. It is being
implemented against the faculty-provided multi-agent clinical decision-support
paper. The React application and existing Java business APIs are not replaced
by this service in this first stage.

## Research agent roles

1. Clinical Text Clarifier Agent
2. Symptom RAG Analyzer Agent
3. Evidence-Based Scanner Agent
4. Clinical Data Fusion Agent
5. Adaptive Optimizer Agent

The first milestone establishes the CrewAI orchestration boundary and a local
JSON REST endpoint. Biomedical retrieval (BioBERT + Qdrant), PubMed/NCBI
Entrez, Serper web evidence, PDF ingestion, and adaptive evidence re-querying
are separate implementation milestones; they must not be represented as
available until implemented and tested.

## Setup

Use Python 3.11 or a compatible version supported by the installed CrewAI and
PyTorch releases.

```powershell
cd ai-service
py -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

Fill the model identifiers and API keys in the local `.env` file. Do not
commit `.env` or patient information. The model names in the paper must be
checked against current provider access and CrewAI/LiteLLM model identifiers
before deployment.

## Run

```powershell
python server.py
```

The service listens on `http://127.0.0.1:8090` by default.

POST `/api/assistant/analyze` with JSON:

```json
{
  "message": "Describe the patient's concern here",
  "patient_context": {},
  "consent": true
}
```

The endpoint is a research prototype, not a diagnostic service. It returns
agent-generated decision-support text and a safety disclaimer. Emergency
symptoms must be handled by the existing deterministic safety workflow in
the main application; this prototype must not be used to triage emergencies.

## Current milestone status

- [x] Python/CrewAI service boundary and five paper-aligned agent roles
- [x] Local REST endpoint for integration testing
- [ ] BioBERT embeddings and Qdrant retrieval
- [ ] PubMed ingestion using NCBI Entrez
- [ ] Serper evidence search
- [ ] PyMuPDF extraction and recursive chunking
- [ ] Adaptive retrieval/re-analysis loop with explicit stop conditions
- [ ] Evaluation using the paper's datasets and reproducible metrics
