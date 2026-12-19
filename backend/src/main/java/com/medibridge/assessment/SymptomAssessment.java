package com.medibridge.assessment;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "symptom_assessments")
public class SymptomAssessment {

    @Id
    @Column(length = 36, nullable = false, updatable = false)
    private String id;

    @Column(name = "patient_id", nullable = false, length = 36)
    private String patientId;

    @Column(name = "primary_symptoms", nullable = false, columnDefinition = "TEXT")
    private String primarySymptoms;

    @Column(nullable = false, length = 120)
    private String duration;

    @Column(nullable = false, length = 24)
    private String severity;

    @Column(name = "urgency_level", nullable = false, length = 32)
    private String urgencyLevel;

    @Column(name = "emergency_alert_triggered", nullable = false)
    private boolean emergencyAlertTriggered;

    @Column(name = "emergency_guidance", columnDefinition = "TEXT")
    private String emergencyGuidance;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String summary;

    @Column(name = "explainable_factors_json", columnDefinition = "TEXT")
    private String explainableFactorsJson;

    @Column(name = "recommended_specialties_json", columnDefinition = "TEXT")
    private String recommendedSpecialtiesJson;

    @Column(name = "recommended_next_steps_json", columnDefinition = "TEXT")
    private String recommendedNextStepsJson;

    @Column(name = "questions_for_doctor_json", columnDefinition = "TEXT")
    private String questionsForDoctorJson;

    @Column(name = "uncertainty_notes", columnDefinition = "TEXT")
    private String uncertaintyNotes;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String disclaimer;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        if (this.id == null) {
            this.id = UUID.randomUUID().toString();
        }
        if (this.createdAt == null) {
            this.createdAt = Instant.now();
        }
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

    public String getPrimarySymptoms() {
        return primarySymptoms;
    }

    public void setPrimarySymptoms(String primarySymptoms) {
        this.primarySymptoms = primarySymptoms;
    }

    public String getDuration() {
        return duration;
    }

    public void setDuration(String duration) {
        this.duration = duration;
    }

    public String getSeverity() {
        return severity;
    }

    public void setSeverity(String severity) {
        this.severity = severity;
    }

    public String getUrgencyLevel() {
        return urgencyLevel;
    }

    public void setUrgencyLevel(String urgencyLevel) {
        this.urgencyLevel = urgencyLevel;
    }

    public boolean isEmergencyAlertTriggered() {
        return emergencyAlertTriggered;
    }

    public void setEmergencyAlertTriggered(boolean emergencyAlertTriggered) {
        this.emergencyAlertTriggered = emergencyAlertTriggered;
    }

    public String getEmergencyGuidance() {
        return emergencyGuidance;
    }

    public void setEmergencyGuidance(String emergencyGuidance) {
        this.emergencyGuidance = emergencyGuidance;
    }

    public String getSummary() {
        return summary;
    }

    public void setSummary(String summary) {
        this.summary = summary;
    }

    public String getExplainableFactorsJson() {
        return explainableFactorsJson;
    }

    public void setExplainableFactorsJson(String explainableFactorsJson) {
        this.explainableFactorsJson = explainableFactorsJson;
    }

    public String getRecommendedSpecialtiesJson() {
        return recommendedSpecialtiesJson;
    }

    public void setRecommendedSpecialtiesJson(String recommendedSpecialtiesJson) {
        this.recommendedSpecialtiesJson = recommendedSpecialtiesJson;
    }

    public String getRecommendedNextStepsJson() {
        return recommendedNextStepsJson;
    }

    public void setRecommendedNextStepsJson(String recommendedNextStepsJson) {
        this.recommendedNextStepsJson = recommendedNextStepsJson;
    }

    public String getQuestionsForDoctorJson() {
        return questionsForDoctorJson;
    }

    public void setQuestionsForDoctorJson(String questionsForDoctorJson) {
        this.questionsForDoctorJson = questionsForDoctorJson;
    }

    public String getUncertaintyNotes() {
        return uncertaintyNotes;
    }

    public void setUncertaintyNotes(String uncertaintyNotes) {
        this.uncertaintyNotes = uncertaintyNotes;
    }

    public String getDisclaimer() {
        return disclaimer;
    }

    public void setDisclaimer(String disclaimer) {
        this.disclaimer = disclaimer;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
