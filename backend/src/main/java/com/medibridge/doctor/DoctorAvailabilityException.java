package com.medibridge.doctor;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "doctor_availability_exceptions")
public class DoctorAvailabilityException {

    @Id
    @Column(length = 36, nullable = false, updatable = false)
    private String id;

    @Column(name = "doctor_id", nullable = false, length = 36)
    private String doctorId;

    @Column(name = "exception_date", nullable = false)
    private LocalDate exceptionDate;

    @Column(nullable = false)
    private boolean available = false;

    @Column(length = 255)
    private String reason;

    @Column(name = "custom_start_time", length = 8)
    private String customStartTime;

    @Column(name = "custom_end_time", length = 8)
    private String customEndTime;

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

    public void setId(String id) {
        this.id = id;
    }

    public String getDoctorId() {
        return doctorId;
    }

    public void setDoctorId(String doctorId) {
        this.doctorId = doctorId;
    }

    public LocalDate getExceptionDate() {
        return exceptionDate;
    }

    public void setExceptionDate(LocalDate exceptionDate) {
        this.exceptionDate = exceptionDate;
    }

    public boolean isAvailable() {
        return available;
    }

    public void setAvailable(boolean available) {
        this.available = available;
    }

    public String getReason() {
        return reason;
    }

    public void setReason(String reason) {
        this.reason = reason;
    }

    public String getCustomStartTime() {
        return customStartTime;
    }

    public void setCustomStartTime(String customStartTime) {
        this.customStartTime = customStartTime;
    }

    public String getCustomEndTime() {
        return customEndTime;
    }

    public void setCustomEndTime(String customEndTime) {
        this.customEndTime = customEndTime;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
