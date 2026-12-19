package com.medibridge.appointment;

import com.medibridge.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "appointments")
public class Appointment extends BaseEntity {

    @Column(name = "reference_code", nullable = false, unique = true, length = 32)
    private String referenceCode;

    @Column(name = "patient_id", nullable = false, length = 36)
    private String patientId;

    @Column(name = "doctor_id", nullable = false, length = 36)
    private String doctorId;

    @Column(name = "hospital_id", length = 36)
    private String hospitalId;

    @Column(name = "department_id", length = 36)
    private String departmentId;

    @Column(name = "scheduled_at", nullable = false)
    private Instant scheduledAt;

    @Column(name = "duration_minutes", nullable = false)
    private int durationMinutes = 30;

    @Enumerated(EnumType.STRING)
    @Column(name = "consultation_mode", nullable = false, length = 16)
    private ConsultationMode mode;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 40)
    private AppointmentStatus status = AppointmentStatus.REQUESTED;

    @Column(name = "reason_for_visit", nullable = false, columnDefinition = "TEXT")
    private String reasonForVisit;

    @Column(name = "symptoms_summary", columnDefinition = "TEXT")
    private String symptomsSummary;

    @Column(name = "attached_report_ids_json", columnDefinition = "TEXT")
    private String attachedReportIdsJson;

    @Column(name = "notes_for_doctor", columnDefinition = "TEXT")
    private String notesForDoctor;

    @Column(name = "cancellation_reason", columnDefinition = "TEXT")
    private String cancellationReason;

    @Column(name = "patient_contact_number", length = 40)
    private String patientContactNumber;

    @Column(name = "preferred_time_note", length = 120)
    private String preferredTimeNote;

    @Column(name = "request_type", nullable = false, length = 32)
    private String requestType = "SLOT_BOOKING";

    public String getReferenceCode() { return referenceCode; }
    public void setReferenceCode(String referenceCode) { this.referenceCode = referenceCode; }
    public String getPatientId() { return patientId; }
    public void setPatientId(String patientId) { this.patientId = patientId; }
    public String getDoctorId() { return doctorId; }
    public void setDoctorId(String doctorId) { this.doctorId = doctorId; }
    public String getHospitalId() { return hospitalId; }
    public void setHospitalId(String hospitalId) { this.hospitalId = hospitalId; }
    public String getDepartmentId() { return departmentId; }
    public void setDepartmentId(String departmentId) { this.departmentId = departmentId; }
    public Instant getScheduledAt() { return scheduledAt; }
    public void setScheduledAt(Instant scheduledAt) { this.scheduledAt = scheduledAt; }
    public int getDurationMinutes() { return durationMinutes; }
    public void setDurationMinutes(int durationMinutes) { this.durationMinutes = durationMinutes; }
    public ConsultationMode getMode() { return mode; }
    public void setMode(ConsultationMode mode) { this.mode = mode; }
    public AppointmentStatus getStatus() { return status; }
    public void setStatus(AppointmentStatus status) { this.status = status; }
    public String getReasonForVisit() { return reasonForVisit; }
    public void setReasonForVisit(String reasonForVisit) { this.reasonForVisit = reasonForVisit; }
    public String getSymptomsSummary() { return symptomsSummary; }
    public void setSymptomsSummary(String symptomsSummary) { this.symptomsSummary = symptomsSummary; }
    public String getAttachedReportIdsJson() { return attachedReportIdsJson; }
    public void setAttachedReportIdsJson(String attachedReportIdsJson) { this.attachedReportIdsJson = attachedReportIdsJson; }
    public String getNotesForDoctor() { return notesForDoctor; }
    public void setNotesForDoctor(String notesForDoctor) { this.notesForDoctor = notesForDoctor; }
    public String getCancellationReason() { return cancellationReason; }
    public void setCancellationReason(String cancellationReason) { this.cancellationReason = cancellationReason; }
    public String getPatientContactNumber() { return patientContactNumber; }
    public void setPatientContactNumber(String patientContactNumber) { this.patientContactNumber = patientContactNumber; }
    public String getPreferredTimeNote() { return preferredTimeNote; }
    public void setPreferredTimeNote(String preferredTimeNote) { this.preferredTimeNote = preferredTimeNote; }
    public String getRequestType() { return requestType; }
    public void setRequestType(String requestType) { this.requestType = requestType; }
}
