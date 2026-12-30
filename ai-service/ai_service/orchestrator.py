from crewai import Crew, Process, Task

from .agents import build_agents
from .config import get_model_config


def run_clinical_support(
    message: str,
    patient_context: dict,
    retrieved_context: str = "No biomedical retrieval has been connected yet.",
    evidence_context: str = "No external evidence search has been connected yet.",
) -> dict:
    if not message.strip():
        raise ValueError("message must not be empty")

    agents = build_agents(get_model_config())
    inputs = {
        "patient_message": message.strip(),
        "patient_context": patient_context,
        "retrieved_context": retrieved_context,
        "evidence_context": evidence_context,
    }

    clarify = Task(
        description=(
            "Clarify the following patient concern without adding facts. "
            "List any clinically relevant missing information.\n"
            "Patient concern: {patient_message}\n"
            "Patient context (unverified input): {patient_context}"
        ),
        expected_output=(
            "A structured summary of only the supplied information, followed "
            "by missing questions and any ambiguity."
        ),
        agent=agents["clarifier"],
    )
    analyze = Task(
        description=(
            "Analyze the clarified concern using only the supplied biomedical "
            "retrieval context.\nConcern: {patient_message}\n"
            "Retrieval context: {retrieved_context}\n"
            "Clarification output: use the preceding task result."
        ),
        expected_output=(
            "A cautious evidence-grounded analysis, with unsupported points "
            "and missing evidence clearly identified."
        ),
        agent=agents["rag_analyzer"],
        context=[clarify],
    )
    scan = Task(
        description=(
            "Review the analysis and the evidence context for quality, "
            "relevance, source limitations and contradictions.\n"
            "Evidence context: {evidence_context}"
        ),
        expected_output=(
            "An evidence-quality review that does not invent sources, dates, "
            "citations or retrieval activity."
        ),
        agent=agents["evidence_scanner"],
        context=[clarify, analyze],
    )
    fuse = Task(
        description=(
            "Synthesize the previous outputs into a patient-friendly summary. "
            "Separate evidence-supported information, uncertainty, and "
            "appropriate next steps. Do not diagnose or prescribe."
        ),
        expected_output=(
            "A concise decision-support response with evidence limitations "
            "and a clear reminder to consult a qualified clinician."
        ),
        agent=agents["data_fusion"],
        context=[clarify, analyze, scan],
    )
    optimize = Task(
        description=(
            "Evaluate whether the fused response has adequate evidence and "
            "clarity. Return: status (STOP or NEED_MORE_EVIDENCE), reason, "
            "missing evidence, and recommended next action. Do not claim a "
            "new retrieval pass has already happened."
        ),
        expected_output=(
            "A structured quality-control decision with status, reason, "
            "missing evidence, and recommended next action."
        ),
        agent=agents["adaptive_optimizer"],
        context=[clarify, analyze, scan, fuse],
    )

    crew = Crew(
        agents=list(agents.values()),
        tasks=[clarify, analyze, scan, fuse, optimize],
        process=Process.sequential,
        verbose=False,
    )
    result = crew.kickoff(inputs=inputs)

    return {
        "answer": str(fuse.output.raw if fuse.output else result),
        "agent_outputs": {
            "clinical_text_clarifier": str(clarify.output.raw) if clarify.output else "",
            "symptom_rag_analyzer": str(analyze.output.raw) if analyze.output else "",
            "evidence_based_scanner": str(scan.output.raw) if scan.output else "",
            "clinical_data_fusion": str(fuse.output.raw) if fuse.output else "",
            "adaptive_optimizer": str(optimize.output.raw) if optimize.output else "",
        },
        "retrieval_status": "not_connected",
        "external_evidence_status": "not_connected",
        "disclaimer": (
            "Research prototype only. This response is not a diagnosis or "
            "medical prescription. For urgent or emergency symptoms, contact "
            "local emergency services or seek immediate medical care."
        ),
    }
