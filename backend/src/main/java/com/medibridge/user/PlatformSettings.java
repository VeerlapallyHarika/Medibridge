package com.medibridge.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "platform_settings")
public class PlatformSettings {

    @Id
    private Integer id = 1;

    @Column(name = "symptom_assistant_enabled", nullable = false)
    private boolean symptomAssistantEnabled = true;

    @Column(name = "report_analyzer_enabled", nullable = false)
    private boolean reportAnalyzerEnabled = true;

    @Column(name = "require_doctor_verification_before_booking", nullable = false)
    private boolean requireDoctorVerificationBeforeBooking = true;

    @Column(name = "require_hospital_verification_before_listing", nullable = false)
    private boolean requireHospitalVerificationBeforeListing = true;

    @Column(name = "max_report_upload_size_mb", nullable = false)
    private int maxReportUploadSizeMb = 15;

    @Column(name = "audit_retention_days", nullable = false)
    private int auditRetentionDays = 365;

    @Column(name = "maintenance_mode", nullable = false)
    private boolean maintenanceMode = false;

    @Column(name = "emergency_banner_text", columnDefinition = "TEXT")
    private String emergencyBannerText;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    @PrePersist
    @PreUpdate
    protected void touch() {
        this.updatedAt = Instant.now();
    }

    public Integer getId() {
        return id;
    }

    public void setId(Integer id) {
        this.id = id;
    }

    public boolean isSymptomAssistantEnabled() {
        return symptomAssistantEnabled;
    }

    public void setSymptomAssistantEnabled(boolean symptomAssistantEnabled) {
        this.symptomAssistantEnabled = symptomAssistantEnabled;
    }

    public boolean isReportAnalyzerEnabled() {
        return reportAnalyzerEnabled;
    }

    public void setReportAnalyzerEnabled(boolean reportAnalyzerEnabled) {
        this.reportAnalyzerEnabled = reportAnalyzerEnabled;
    }

    public boolean isRequireDoctorVerificationBeforeBooking() {
        return requireDoctorVerificationBeforeBooking;
    }

    public void setRequireDoctorVerificationBeforeBooking(boolean requireDoctorVerificationBeforeBooking) {
        this.requireDoctorVerificationBeforeBooking = requireDoctorVerificationBeforeBooking;
    }

    public boolean isRequireHospitalVerificationBeforeListing() {
        return requireHospitalVerificationBeforeListing;
    }

    public void setRequireHospitalVerificationBeforeListing(boolean requireHospitalVerificationBeforeListing) {
        this.requireHospitalVerificationBeforeListing = requireHospitalVerificationBeforeListing;
    }

    public int getMaxReportUploadSizeMb() {
        return maxReportUploadSizeMb;
    }

    public void setMaxReportUploadSizeMb(int maxReportUploadSizeMb) {
        this.maxReportUploadSizeMb = maxReportUploadSizeMb;
    }

    public int getAuditRetentionDays() {
        return auditRetentionDays;
    }

    public void setAuditRetentionDays(int auditRetentionDays) {
        this.auditRetentionDays = auditRetentionDays;
    }

    public boolean isMaintenanceMode() {
        return maintenanceMode;
    }

    public void setMaintenanceMode(boolean maintenanceMode) {
        this.maintenanceMode = maintenanceMode;
    }

    public String getEmergencyBannerText() {
        return emergencyBannerText;
    }

    public void setEmergencyBannerText(String emergencyBannerText) {
        this.emergencyBannerText = emergencyBannerText;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}
