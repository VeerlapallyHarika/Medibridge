package com.medibridge.report;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class ReportDtos {

    private ReportDtos() {}

    public record ExtractedReportMetricDto(
            String id,
            String parameterName,
            String value,
            String unit,
            String referenceRange,
            String flag,
            String plainLanguageNote
    ) {}

    public record ReportFindingExplanationDto(
            String title,
            String explanation,
            List<String> relatedMetrics,
            boolean attentionRequired
    ) {}

    public record MedicalReportDto(
            String id,
            String patientId,
            String fileName,
            long fileSizeBytes,
            String reportType,
            String labOrFacilityName,
            LocalDate reportDate,
            Instant uploadedAt,
            String analysisStatus,
            String summary,
            List<ExtractedReportMetricDto> extractedMetrics,
            List<ReportFindingExplanationDto> findings,
            List<String> unclearDataWarnings,
            List<String> recommendedQuestionsForDoctor,
            String disclaimer
    ) {}
}
