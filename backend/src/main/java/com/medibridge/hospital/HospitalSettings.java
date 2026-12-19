package com.medibridge.hospital;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "hospital_settings")
public class HospitalSettings {

    @Id
    @Column(name = "hospital_id", length = 36, nullable = false)
    private String hospitalId;

    @Column(name = "auto_confirm_appointments", nullable = false)
    private boolean autoConfirmAppointments = false;

    @Column(name = "allow_telehealth", nullable = false)
    private boolean allowTelehealth = true;

    @Column(name = "default_slot_duration_minutes", nullable = false)
    private int defaultSlotDurationMinutes = 30;

    @Column(name = "cancellation_window_hours", nullable = false)
    private int cancellationWindowHours = 24;

    @Column(name = "notify_on_new_appointment_request", nullable = false)
    private boolean notifyOnNewAppointmentRequest = true;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    @PrePersist
    @PreUpdate
    protected void touch() {
        this.updatedAt = Instant.now();
    }

    public String getHospitalId() {
        return hospitalId;
    }

    public void setHospitalId(String hospitalId) {
        this.hospitalId = hospitalId;
    }

    public boolean isAutoConfirmAppointments() {
        return autoConfirmAppointments;
    }

    public void setAutoConfirmAppointments(boolean autoConfirmAppointments) {
        this.autoConfirmAppointments = autoConfirmAppointments;
    }

    public boolean isAllowTelehealth() {
        return allowTelehealth;
    }

    public void setAllowTelehealth(boolean allowTelehealth) {
        this.allowTelehealth = allowTelehealth;
    }

    public int getDefaultSlotDurationMinutes() {
        return defaultSlotDurationMinutes;
    }

    public void setDefaultSlotDurationMinutes(int defaultSlotDurationMinutes) {
        this.defaultSlotDurationMinutes = defaultSlotDurationMinutes;
    }

    public int getCancellationWindowHours() {
        return cancellationWindowHours;
    }

    public void setCancellationWindowHours(int cancellationWindowHours) {
        this.cancellationWindowHours = cancellationWindowHours;
    }

    public boolean isNotifyOnNewAppointmentRequest() {
        return notifyOnNewAppointmentRequest;
    }

    public void setNotifyOnNewAppointmentRequest(boolean notifyOnNewAppointmentRequest) {
        this.notifyOnNewAppointmentRequest = notifyOnNewAppointmentRequest;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}
