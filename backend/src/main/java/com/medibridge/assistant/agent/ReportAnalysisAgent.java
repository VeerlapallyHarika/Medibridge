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

        String explicitReportId = request.patientContext().get("reportId") instanceof String rid && !rid.isBlank()
                ? rid.trim() : null;
        @SuppressWarnings("unchecked")
        List<String> conversationReportIds = request.patientContext().get("conversationReportIds") instanceof List<?> list
                ? list.stream().filter(String.class::isInstance).map(String.class::cast).toList()
                : List.of();

        MedicalReport report = resolveReport(patientId, request.userMessage(), explicitReportId, conversationReportIds);
        if (report == null) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("reportFound", false);
            out.put("aiUsed", false);
            out.put("nextSteps", List.of(
                    "Attach a PDF lab report directly in this chat using the paperclip button.",
                    "If you have multiple reports, mention the report name (e.g., CBC, Lipid Panel) or ask about your latest report."));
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
        out.put("reportDate", dto.reportDate() == null ? null : dto.reportDate().toString());
        out.put("labOrFacilityName", dto.labOrFacilityName());
        out.put("uploadedAt", dto.uploadedAt() == null ? null : dto.uploadedAt().toString());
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

        List<Map<String, Object>> focusedMetrics = findFocusedMetrics(request.userMessage(), dto.extractedMetrics());
        if (!focusedMetrics.isEmpty()) {
            out.put("focusedMetrics", focusedMetrics);
        }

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
        limitations.add("Original report values, units, reference ranges, and dates are preserved in the report record; automated extraction may miss or misread some values.");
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

        String summary = buildSummary(dto, focusedMetrics);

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

    private String buildSummary(ReportDtos.MedicalReportDto dto, List<Map<String, Object>> focusedMetrics) {
        StringBuilder sb = new StringBuilder();
        if (!focusedMetrics.isEmpty()) {
            sb.append("From your uploaded report ").append(safe(dto.fileName()));
            if (dto.reportDate() != null) {
                sb.append(" (dated ").append(dto.reportDate()).append(")");
            }
            sb.append(", here are the matching extracted value(s): ");
            List<String> highlights = new ArrayList<>();
            for (Map<String, Object> m : focusedMetrics) {
                String name = String.valueOf(m.getOrDefault("parameterName", ""));
                String val = String.valueOf(m.getOrDefault("value", ""));
                String unit = m.get("unit") == null ? "" : String.valueOf(m.get("unit"));
                String ref = m.get("referenceRange") == null ? "" : String.valueOf(m.get("referenceRange"));
                String flag = m.get("flag") == null ? "" : String.valueOf(m.get("flag"));
                String note = m.get("plainLanguageNote") == null ? "" : String.valueOf(m.get("plainLanguageNote"));
                StringBuilder entry = new StringBuilder();
                entry.append(name).append(" is ").append(val);
                if (!unit.isBlank()) entry.append(" ").append(unit);
                if (!ref.isBlank()) entry.append(" (reference range: ").append(ref).append(")");
                if (!flag.isBlank()) entry.append(" [").append(flag).append("]");
                if (!note.isBlank()) entry.append(" — ").append(note);
                highlights.add(entry.toString());
            }
            sb.append(String.join("; ", highlights)).append(". ");
        } else {
            sb.append("Report analysis (grounded in your uploaded report): ").append(safe(dto.fileName()));
            if (dto.reportDate() != null) {
                sb.append(" (dated ").append(dto.reportDate()).append(")");
            }
            sb.append(". Status: ").append(safe(dto.analysisStatus()))
                    .append(". Extracted metrics: ").append(dto.extractedMetrics().size())
                    .append(". ").append(dto.summary() == null ? "No summary available." : dto.summary());
        }
        return sb.toString();
    }

    private List<Map<String, Object>> findFocusedMetrics(String message, List<ReportDtos.ExtractedReportMetricDto> metrics) {
        if (message == null || message.isBlank() || metrics == null || metrics.isEmpty()) {
            return List.of();
        }
        String normalized = message.toLowerCase(Locale.ROOT);
        List<Map<String, Object>> matches = new ArrayList<>();
        for (ReportDtos.ExtractedReportMetricDto m : metrics) {
            if (m.parameterName() == null || m.parameterName().isBlank()) {
                continue;
            }
            String p = m.parameterName().toLowerCase(Locale.ROOT);
            boolean matched = normalized.contains(p);
            if (!matched) {
                for (String token : p.split("[^a-z0-9]+")) {
                    if (token.length() >= 3 && normalized.matches("(?s).*\\b" + Pattern.quote(token) + "\\b.*")) {
                        matched = true;
                        break;
                    }
                }
            }
            // Common medical shorthand aliases
            if (!matched && ((p.contains("white blood") || p.contains("wbc")) && normalized.matches("(?s).*\\bwbc\\b.*"))) {
                matched = true;
            } else if (!matched && ((p.contains("red blood") || p.contains("rbc")) && normalized.matches("(?s).*\\brbc\\b.*"))) {
                matched = true;
            } else if (!matched && ((p.contains("hemoglobin") || p.contains("haemoglobin")) && normalized.matches("(?s).*\\b(hb|hgb|hemoglobin)\\b.*"))) {
                matched = true;
            } else if (!matched && (p.contains("platelet") && normalized.contains("platelet"))) {
                matched = true;
            } else if (!matched && (p.contains("glucose") && normalized.contains("sugar"))) {
                matched = true;
            }
            if (matched) {
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("parameterName", m.parameterName());
                item.put("value", m.value());
                item.put("unit", m.unit());
                item.put("referenceRange", m.referenceRange());
                item.put("flag", m.flag());
                item.put("plainLanguageNote", m.plainLanguageNote());
                matches.add(item);
            }
        }
        return matches;
    }

    private MedicalReport resolveReport(
            String patientId,
            String message,
            String explicitReportId,
            List<String> conversationReportIds
    ) {
        // 1. Explicit reportId attached to the request — strictly enforce patient ownership (never fall back).
        if (explicitReportId != null && !explicitReportId.isBlank()) {
            return reportRepository.findByIdAndPatientId(explicitReportId, patientId).orElse(null);
        }

        // 2. Explicit UUID inside the user message — strictly enforce patient ownership (never fall back).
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
        if (explicitIdRequested) {
            return null;
        }

        // 3. Reports attached or referenced in THIS conversation (most recent first, patient-scoped).
        if (conversationReportIds != null && !conversationReportIds.isEmpty()) {
            List<MedicalReport> convReports = new ArrayList<>();
            for (String id : conversationReportIds) {
                reportRepository.findByIdAndPatientId(id, patientId).ifPresent(convReports::add);
            }
            if (!convReports.isEmpty()) {
                MedicalReport matched = matchReportByKeywords(convReports, msg);
                return matched != null ? matched : convReports.get(0);
            }
        }

        // 4. Fallback: recent reports owned by this authenticated patient (keyword match before latest).
        List<MedicalReport> recent = reportRepository.findTop5ByPatientIdOrderByUploadedAtDesc(patientId);
        if (recent.isEmpty()) {
            return null;
        }
        MedicalReport matched = matchReportByKeywords(recent, msg);
        if (matched != null) {
            return matched;
        }
        return recent.stream()
                .sorted(Comparator.comparing(MedicalReport::getUploadedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .findFirst()
                .orElse(recent.get(0));
    }

    private MedicalReport matchReportByKeywords(List<MedicalReport> reports, String message) {
        if (message == null || message.isBlank()) {
            return null;
        }
        String normalized = message.toLowerCase(Locale.ROOT);
        for (MedicalReport report : reports) {
            String type = report.getReportType() == null ? "" : report.getReportType().toLowerCase(Locale.ROOT);
            String name = report.getFileName() == null ? "" : report.getFileName().toLowerCase(Locale.ROOT);
            if (!type.isBlank() && normalized.contains(type)) {
                return report;
            }
            if (normalized.contains("cbc") && (name.contains("cbc") || type.contains("cbc") || type.contains("blood"))) {
                return report;
            }
            if ((normalized.contains("lipid") || normalized.contains("cholesterol")) && (name.contains("lipid") || type.contains("lipid") || name.contains("cholesterol"))) {
                return report;
            }
            if ((normalized.contains("thyroid") || normalized.contains("tsh")) && (name.contains("thyroid") || type.contains("thyroid"))) {
                return report;
            }
        }
        return null;
    }

    private List<Map<String, Object>> buildEvidence(ReportDtos.MedicalReportDto dto) {
        List<Map<String, Object>> evidence = new ArrayList<>();
        Map<String, Object> reportEvidence = new LinkedHashMap<>();
        reportEvidence.put("type", "REPORT");
        reportEvidence.put("reportId", dto.id());
        reportEvidence.put("fileName", dto.fileName());
        reportEvidence.put("reportType", dto.reportType());
        reportEvidence.put("reportDate", dto.reportDate() == null ? null : dto.reportDate().toString());
        reportEvidence.put("labOrFacilityName", dto.labOrFacilityName());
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
