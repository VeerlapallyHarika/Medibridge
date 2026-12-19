package com.medibridge.report;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.util.UUID;

@Entity
@Table(name = "extracted_report_values")
public class ExtractedReportValue {

    @Id
    @Column(length = 36, nullable = false, updatable = false)
    private String id;

    @Column(name = "report_id", nullable = false, length = 36)
    private String reportId;

    @Column(name = "parameter_name", nullable = false, length = 255)
    private String parameterName;

    @Column(name = "metric_value", nullable = false, length = 120)
    private String metricValue;

    @Column(length = 64)
    private String unit;

    @Column(name = "reference_range", length = 120)
    private String referenceRange;

    @Column(nullable = false, length = 24)
    private String flag;

    @Column(name = "plain_language_note", columnDefinition = "TEXT")
    private String plainLanguageNote;

    @PrePersist
    protected void onCreate() {
        if (this.id == null) {
            this.id = UUID.randomUUID().toString();
        }
    }

    public String getId() {
        return id;
    }

    public String getReportId() {
        return reportId;
    }

    public void setReportId(String reportId) {
        this.reportId = reportId;
    }

    public String getParameterName() {
        return parameterName;
    }

    public void setParameterName(String parameterName) {
        this.parameterName = parameterName;
    }

    public String getMetricValue() {
        return metricValue;
    }

    public void setMetricValue(String metricValue) {
        this.metricValue = metricValue;
    }

    public String getUnit() {
        return unit;
    }

    public void setUnit(String unit) {
        this.unit = unit;
    }

    public String getReferenceRange() {
        return referenceRange;
    }

    public void setReferenceRange(String referenceRange) {
        this.referenceRange = referenceRange;
    }

    public String getFlag() {
        return flag;
    }

    public void setFlag(String flag) {
        this.flag = flag;
    }

    public String getPlainLanguageNote() {
        return plainLanguageNote;
    }

    public void setPlainLanguageNote(String plainLanguageNote) {
        this.plainLanguageNote = plainLanguageNote;
    }
}
