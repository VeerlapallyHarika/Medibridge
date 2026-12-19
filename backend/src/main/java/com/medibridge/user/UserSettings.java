package com.medibridge.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "user_settings")
public class UserSettings {

    @Id
    @Column(name = "user_id", length = 36, nullable = false)
    private String userId;

    @Column(name = "email_notifications", nullable = false)
    private boolean emailNotifications = true;

    @Column(name = "appointment_reminders", nullable = false)
    private boolean appointmentReminders = true;

    @Column(name = "ai_report_alerts", nullable = false)
    private boolean aiReportAlerts = true;

    @Column(name = "share_reports_with_booked_doctors", nullable = false)
    private boolean shareReportsWithBookedDoctors = true;

    @Column(name = "new_request_alerts", nullable = false)
    private boolean newRequestAlerts = true;

    @Column(name = "cancellation_alerts", nullable = false)
    private boolean cancellationAlerts = true;

    @Column(name = "default_appointment_duration_minutes", nullable = false)
    private int defaultAppointmentDurationMinutes = 30;

    @Column(name = "auto_accept_returning_patients", nullable = false)
    private boolean autoAcceptReturningPatients = false;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    @PrePersist
    @PreUpdate
    protected void touchTimestamp() {
        this.updatedAt = Instant.now();
    }

    public String getUserId() {
        return userId;
    }

    public void setUserId(String userId) {
        this.userId = userId;
    }

    public boolean isEmailNotifications() {
        return emailNotifications;
    }

    public void setEmailNotifications(boolean emailNotifications) {
        this.emailNotifications = emailNotifications;
    }

    public boolean isAppointmentReminders() {
        return appointmentReminders;
    }

    public void setAppointmentReminders(boolean appointmentReminders) {
        this.appointmentReminders = appointmentReminders;
    }

    public boolean isAiReportAlerts() {
        return aiReportAlerts;
    }

    public void setAiReportAlerts(boolean aiReportAlerts) {
        this.aiReportAlerts = aiReportAlerts;
    }

    public boolean isShareReportsWithBookedDoctors() {
        return shareReportsWithBookedDoctors;
    }

    public void setShareReportsWithBookedDoctors(boolean shareReportsWithBookedDoctors) {
        this.shareReportsWithBookedDoctors = shareReportsWithBookedDoctors;
    }

    public boolean isNewRequestAlerts() {
        return newRequestAlerts;
    }

    public void setNewRequestAlerts(boolean newRequestAlerts) {
        this.newRequestAlerts = newRequestAlerts;
    }

    public boolean isCancellationAlerts() {
        return cancellationAlerts;
    }

    public void setCancellationAlerts(boolean cancellationAlerts) {
        this.cancellationAlerts = cancellationAlerts;
    }

    public int getDefaultAppointmentDurationMinutes() {
        return defaultAppointmentDurationMinutes;
    }

    public void setDefaultAppointmentDurationMinutes(int defaultAppointmentDurationMinutes) {
        this.defaultAppointmentDurationMinutes = defaultAppointmentDurationMinutes;
    }

    public boolean isAutoAcceptReturningPatients() {
        return autoAcceptReturningPatients;
    }

    public void setAutoAcceptReturningPatients(boolean autoAcceptReturningPatients) {
        this.autoAcceptReturningPatients = autoAcceptReturningPatients;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}
