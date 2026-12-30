# MediBridge Research AI Service

This Python service is the research AI subsystem for MediBridge. It is being developed against the faculty-provided multi-agent clinical decision-support paper.

The existing React application and Java business APIs are not replaced by this service in the current implementation stage.

## Research Agent Architecture

The service contains five specialized CrewAI agents:

1. Clinical Text Clarifier Agent
2. Symptom RAG Analyzer Agent
3. Evidence-Based Scanner Agent
4. Clinical Data Fusion Agent
5. Adaptive Optimizer Agent

The agents are orchestrated through a sequential workflow.

## Technology Stack

- Python 3.12
- CrewAI
- Google Gemini
- Python HTTP Server
- PyTorch
- Hugging Face Transformers
- Qdrant Client
- PyMuPDF
- LangChain Text Splitters

## Setup

Use Python 3.12 or a compatible version supported by the installed dependencies.

```powershell
cd ai-service
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Configure the following variables in `.env`:

- `GEMINI_API_KEY`: Google Gemini API key.
- `CLARIFIER_MODEL`: Model identifier for the Clarifier Agent.
- `RAG_ANALYZER_MODEL`: Model identifier for the RAG Analyzer Agent.
- `EVIDENCE_SCANNER_MODEL`: Model identifier for the Evidence Scanner Agent.
- `DATA_FUSION_MODEL`: Model identifier for the Data Fusion Agent.
- `ADAPTIVE_OPTIMIZER_MODEL`: Model identifier for the Adaptive Optimizer Agent.

Current configured model identifier:

`gemini/gemini-3.5-flash-lite`

Optional per-agent API keys can override the shared Gemini API key.

Never commit `.env`, real API keys, or patient information.

## Running the Service

Activate the virtual environment and execute:

```powershell
python server.py
```

Default service address:

`http://127.0.0.1:8090`

### Health Endpoint

```http
GET /health
```

### Clinical Analysis Endpoint

```http
POST /api/assistant/analyze
Content-Type: application/json
```

Example request:

```json
{
  "message": "Describe the patient's concern here",
  "patient_context": {},
  "consent": true
}
```

Explicit consent is required.

The endpoint returns the clinical decision-support response, individual agent outputs, integration status and safety disclaimer.

## Testing

Run the complete automated test suite:

```powershell
python -m pytest -v
```

The current test suite verifies:

- HTTP health and endpoint handling.
- Request validation and consent enforcement.
- Safe AI workflow failure handling.
- Five-agent configuration.
- Agent construction.
- Sequential task orchestration.

Tests use mocked agents and workflows where appropriate and do not require live Gemini API calls.

## Current Implementation Status

### Implemented

- [x] Python AI service setup.
- [x] CrewAI integration.
- [x] Five specialized agent definitions.
- [x] Gemini model configuration.
- [x] Sequential multi-agent orchestration.
- [x] Local REST API.
- [x] Request validation and explicit consent enforcement.
- [x] Privacy-conscious error handling and logging.
- [x] Automated backend tests.

### Pending Implementation

- [ ] BioBERT embeddings and Qdrant retrieval.
- [ ] Biomedical document ingestion.
- [ ] PubMed ingestion using NCBI Entrez.
- [ ] Serper-based external evidence search.
- [ ] PDF extraction and recursive text chunking.
- [ ] Adaptive retrieval and re-analysis loop with explicit stopping conditions.
- [ ] Evaluation using the faculty paper's datasets and reproducible metrics.

These pending capabilities must not be represented as operational until implemented and tested.

## Safety and Limitations

MediBridge is a clinical decision-support research prototype, not a diagnostic or prescription service.

AI-generated outputs must not replace qualified clinical judgement.

Emergency symptoms must be handled through the appropriate safety workflow in the main application. This research service must not independently triage emergencies.

Patient information must be handled securely and only with appropriate consent.