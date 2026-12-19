package com.medibridge.assistant.agent;

import com.medibridge.assistant.AssistantDtos;
import com.medibridge.report.MedicalReport;
import com.medibridge.report.MedicalReportRepository;
import com.medibridge.report.ReportDtos;
import com.medibridge.report.ReportService;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Report-analysis agent grounded in existing patient-owned report extraction data.
 *
 * <p>It does not call an LLM, does not fabricate metrics, and does not expose other patients'
 * reports. It summarizes extracted values/findings already stored by the report pipeline.</p>
 */
@Component
public class ReportAnalysisAgent implements AssistantAgent {

    private static final Pattern UUID_PATTERN = Pattern.compile(
            "\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\b");

    private final MedicalReportRepository reportRepository;
    private final ReportService reportService;

    public ReportAnalysisAgent(MedicalReportRepository reportRepository, ReportService reportService) {
        this.reportRepository = reportRepository;
        this.reportService = reportService;
    }

    @Override
    public AssistantAgentType type() {
        return AssistantAgentType.REPORT_ANALYSIS;
    }

    @Override
    public Set<AssistantCapability> capabilities() {
        return Set.of(AssistantCapability.REPORT_ANALYSIS);
    }

    @Override
    public boolean supports(AssistantAgentRequest request) {
        if (request.requestedCapabilities().contains(AssistantCapability.REPORT_ANALYSIS)) {
            return true;
        }
        String msg = request.userMessage() == null ? "" : request.userMessage().toLowerCase(Locale.ROOT);
        return msg.contains("report") || msg.contains("lab") || msg.contains("blood test")
                || msg.contains("result") || msg.contains("pdf") || msg.contains("cbc")
                || msg.contains("cholesterol") || msg.contains("glucose") || msg.contains("hba1c");
    }

    @Override
    public AssistantAgentResult execute(AssistantAgentRequest request) {
        long start = System.nanoTime();
        String patientId = request.patientId();
        Object ctxPatient = request.patientContext().get("patientId");
        if ((patientId == null || patientId.isBlank()) && ctxPatient instanceof String s && !s.isBlank()) {
            patientId = s;
        }
        if (patientId == null || patientId.isBlank()) {
            return blocked(start, "Patient context is missing; cannot access reports.", List.of());
        }

        MedicalReport report = resolveReport(patientId, request.userMessage());
        if (report == null) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("reportFound", false);
            out.put("aiUsed", false);
            out.put("nextSteps", List.of(
                    "Upload a PDF lab report in the Reports section, then ask about that report.",
                    "If you have multiple reports, mention the report name or ask about your latest report."));
            return new AssistantAgentResult(
                    type(),
                    AssistantAgentResultStatus.BLOCKED,
                    "I couldn't find a matching patient-owned report to analyze. I can only analyze reports you uploaded to your account.",
                    out,
                    List.of("No report was analyzed because no matching patient-owned report was found."),
                    List.of(),
                    elapsed(start),
                    null
            );
        }

        ReportDtos.MedicalReportDto dto = reportService.toDto(report);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("reportFound", true);
        out.put("reportId", dto.id());
        out.put("fileName", dto.fileName());
        out.put("reportType", dto.reportType());
        out.put("analysisStatus", dto.analysisStatus());
        out.put("summary", dto.summary());
        out.put("disclaimer", dto.disclaimer());
        out.put("aiUsed", false); // grounded summary uses stored extraction; no new LLM call

        List<Map<String, Object>> metrics = new ArrayList<>();
        for (ReportDtos.ExtractedReportMetricDto m : dto.extractedMetrics()) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("parameterName", m.parameterName());
            item.put("value", m.value());
            item.put("unit", m.unit());
            item.put("referenceRange", m.referenceRange());
            item.put("flag", m.flag());
            item.put("plainLanguageNote", m.plainLanguageNote());
            metrics.add(item);
        }
        out.put("extractedMetrics", metrics);
        out.put("findings", dto.findings().stream().map(f -> {
            Map<String, Object> fm = new LinkedHashMap<>();
            fm.put("title", f.title());
            fm.put("explanation", f.explanation());
            fm.put("relatedMetrics", f.relatedMetrics());
            fm.put("attentionRequired", f.attentionRequired());
            return fm;
        }).toList());
        out.put("unclearDataWarnings", dto.unclearDataWarnings());
        out.put("recommendedQuestionsForDoctor", dto.recommendedQuestionsForDoctor());
        out.put("evidence", buildEvidence(dto));

        List<String> limitations = new ArrayList<>();
        limitations.add("This summary is grounded only in extracted values from the selected uploaded report; it is not a diagnosis.");
        limitations.add("Original report values are preserved in the report record; AI/extraction may miss or misread some values.");
        if (dto.unclearDataWarnings() != null) {
            for (String w : dto.unclearDataWarnings()) {
                if (w != null && !w.isBlank() && limitations.size() < 8) {
                    limitations.add("Data quality warning: " + w);
                }
            }
        }

        List<String> safetyFlags = new ArrayList<>();
        boolean hasAttention = dto.findings() != null && dto.findings().stream().anyMatch(ReportDtos.ReportFindingExplanationDto::attentionRequired);
        if (hasAttention) {
            safetyFlags.add("Some extracted report findings were marked as needing attention; review with a clinician.");
        }

        String summary = "Report analysis (grounded in your uploaded report): " + safe(dto.fileName())
                + ". Status: " + safe(dto.analysisStatus())
                + ". Extracted metrics: " + dto.extractedMetrics().size()
                + ". " + (dto.summary() == null ? "No summary available." : dto.summary());

        return new AssistantAgentResult(
                type(),
                AssistantAgentResultStatus.SUCCEEDED,
                summary,
                out,
                limitations,
                safetyFlags,
                elapsed(start),
                null
        );
    }

    private MedicalReport resolveReport(String patientId, String message) {
        String msg = message == null ? "" : message;
        boolean explicitIdRequested = false;
        Matcher m = UUID_PATTERN.matcher(msg);
        while (m.find()) {
            explicitIdRequested = true;
            String id = m.group();
            var found = reportRepository.findByIdAndPatientId(id, patientId);
            if (found.isPresent()) {
                return found.get();
            }
        }
        // If the user asked for a specific report ID that isn't owned by this patient, do not
        // fall back to another report.
        if (explicitIdRequested) {
            return null;
        }
        // fallback: latest report for this patient
        List<MedicalReport> recent = reportRepository.findTop5ByPatientIdOrderByUploadedAtDesc(patientId);
        if (recent.isEmpty()) {
            return null;
        }
        return recent.stream()
                .sorted(Comparator.comparing(MedicalReport::getUploadedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .findFirst()
                .orElse(recent.get(0));
    }

    private List<Map<String, Object>> buildEvidence(ReportDtos.MedicalReportDto dto) {
        List<Map<String, Object>> evidence = new ArrayList<>();
        Map<String, Object> reportEvidence = new LinkedHashMap<>();
        reportEvidence.put("type", "REPORT");
        reportEvidence.put("reportId", dto.id());
        reportEvidence.put("fileName", dto.fileName());
        reportEvidence.put("reportType", dto.reportType());
        reportEvidence.put("analysisStatus", dto.analysisStatus());
        evidence.add(reportEvidence);
        int count = 0;
        for (ReportDtos.ExtractedReportMetricDto m : dto.extractedMetrics()) {
            if (count >= 10) break;
            Map<String, Object> ev = new LinkedHashMap<>();
            ev.put("type", "EXTRACTED_METRIC");
            ev.put("parameterName", m.parameterName());
            ev.put("value", m.value());
            ev.put("unit", m.unit());
            ev.put("referenceRange", m.referenceRange());
            ev.put("flag", m.flag());
            ev.put("source", "Uploaded report extraction (original values preserved)");
            evidence.add(ev);
            count++;
        }
        return evidence;
    }

    private AssistantAgentResult blocked(long start, String summary, List<String> limitations) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("reportFound", false);
        out.put("aiUsed", false);
        return new AssistantAgentResult(type(), AssistantAgentResultStatus.BLOCKED, summary, out, limitations, List.of(), elapsed(start), null);
    }

    private static long elapsed(long startNanos) {
        return Math.max(1L, (System.nanoTime() - startNanos) / 1_000_000L);
    }

    private static String safe(String v) {
        return v == null || v.isBlank() ? "unknown" : v;
    }
}
