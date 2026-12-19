package com.medibridge.report;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "medical_reports")
public class MedicalReport {

    @Id
    @Column(length = 36, nullable = false, updatable = false)
    private String id;

    @Column(name = "patient_id", nullable = false, length = 36)
    private String patientId;

    @Column(name = "file_name", nullable = false, length = 255)
    private String fileName;

    @Column(name = "storage_path", nullable = false, length = 500)
    private String storagePath;

    @Column(name = "file_size_bytes", nullable = false)
    private long fileSizeBytes;

    @Column(name = "report_type", length = 150)
    private String reportType;

    @Column(name = "lab_or_facility_name", length = 255)
    private String labOrFacilityName;

    @Column(name = "report_date")
    private LocalDate reportDate;

    @Column(name = "analysis_status", nullable = false, length = 32)
    private String analysisStatus;

    @Column(columnDefinition = "TEXT")
    private String summary;

    @Column(name = "findings_json", columnDefinition = "TEXT")
    private String findingsJson;

    @Column(name = "unclear_data_warnings_json", columnDefinition = "TEXT")
    private String unclearDataWarningsJson;

    @Column(name = "recommended_questions_json", columnDefinition = "TEXT")
    private String recommendedQuestionsJson;

    @Column(columnDefinition = "TEXT")
    private String disclaimer;

    @Column(name = "uploaded_at", nullable = false, updatable = false)
    private Instant uploadedAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    protected void onCreate() {
        if (this.id == null) {
            this.id = UUID.randomUUID().toString();
        }
        Instant now = Instant.now();
        if (this.uploadedAt == null) {
            this.uploadedAt = now;
        }
        if (this.updatedAt == null) {
            this.updatedAt = now;
        }
    }

    @PreUpdate
    protected void onUpdate() {
        this.updatedAt = Instant.now();
    }

    public String getId() {
        return id;
    }

    public String getPatientId() {
        return patientId;
    }

    public void setPatientId(String patientId) {
        this.patientId = patientId;
    }

    public String getFileName() {
        return fileName;
    }

    public void setFileName(String fileName) {
        this.fileName = fileName;
    }

    public String getStoragePath() {
        return storagePath;
    }

    public void setStoragePath(String storagePath) {
        this.storagePath = storagePath;
    }

    public long getFileSizeBytes() {
        return fileSizeBytes;
    }

    public void setFileSizeBytes(long fileSizeBytes) {
        this.fileSizeBytes = fileSizeBytes;
    }

    public String getReportType() {
        return reportType;
    }

    public void setReportType(String reportType) {
        this.reportType = reportType;
    }

    public String getLabOrFacilityName() {
        return labOrFacilityName;
    }

    public void setLabOrFacilityName(String labOrFacilityName) {
        this.labOrFacilityName = labOrFacilityName;
    }

    public LocalDate getReportDate() {
        return reportDate;
    }

    public void setReportDate(LocalDate reportDate) {
        this.reportDate = reportDate;
    }

    public String getAnalysisStatus() {
        return analysisStatus;
    }

    public void setAnalysisStatus(String analysisStatus) {
        this.analysisStatus = analysisStatus;
    }

    public String getSummary() {
        return summary;
    }

    public void setSummary(String summary) {
        this.summary = summary;
    }

    public String getFindingsJson() {
        return findingsJson;
    }

    public void setFindingsJson(String findingsJson) {
        this.findingsJson = findingsJson;
    }

    public String getUnclearDataWarningsJson() {
        return unclearDataWarningsJson;
    }

    public void setUnclearDataWarningsJson(String unclearDataWarningsJson) {
        this.unclearDataWarningsJson = unclearDataWarningsJson;
    }

    public String getRecommendedQuestionsJson() {
        return recommendedQuestionsJson;
    }

    public void setRecommendedQuestionsJson(String recommendedQuestionsJson) {
        this.recommendedQuestionsJson = recommendedQuestionsJson;
    }

    public String getDisclaimer() {
        return disclaimer;
    }

    public void setDisclaimer(String disclaimer) {
        this.disclaimer = disclaimer;
    }

    public Instant getUploadedAt() {
        return uploadedAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
