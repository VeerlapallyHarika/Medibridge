package com.medibridge.doctor;

import com.medibridge.appointment.AppointmentDtos;
import com.medibridge.common.ApiMessageResponse;
import com.medibridge.hospital.HospitalDtos;
import com.medibridge.notification.NotificationDto;
import com.medibridge.notification.NotificationService;
import com.medibridge.security.SecurityUtils;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/doctor")
public class DoctorController {

    private final DoctorService doctorService;
    private final NotificationService notificationService;

    public DoctorController(DoctorService doctorService, NotificationService notificationService) {
        this.doctorService = doctorService;
        this.notificationService = notificationService;
    }

    @GetMapping("/dashboard")
    public DoctorDtos.DoctorDashboardData getDashboard() {
        return doctorService.getDashboard(SecurityUtils.requireCurrentUser().getUserId());
    }

    @GetMapping("/profile")
    public HospitalDtos.DoctorDto getProfile() {
        return doctorService.getProfile(SecurityUtils.requireCurrentUser().getUserId());
    }

    @PutMapping("/profile")
    public HospitalDtos.DoctorDto updateProfile(
            @Valid @RequestBody DoctorDtos.UpdateDoctorProfileRequest request
    ) {
        return doctorService.updateProfile(SecurityUtils.requireCurrentUser().getUserId(), request);
    }

    @GetMapping("/availability/rules")
    public List<DoctorDtos.AvailabilityRuleDto> getAvailabilityRules() {
        return doctorService.getAvailabilityRules(SecurityUtils.requireCurrentUser().getUserId());
    }

    @PostMapping("/availability/rules")
    public ResponseEntity<DoctorDtos.AvailabilityRuleDto> createAvailabilityRule(
            @Valid @RequestBody DoctorDtos.SaveAvailabilityRuleRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(doctorService.saveAvailabilityRule(SecurityUtils.requireCurrentUser().getUserId(), request));
    }

    @PutMapping("/availability/rules")
    public DoctorDtos.AvailabilityRuleDto updateAvailabilityRule(
            @Valid @RequestBody DoctorDtos.SaveAvailabilityRuleRequest request
    ) {
        return doctorService.saveAvailabilityRule(SecurityUtils.requireCurrentUser().getUserId(), request);
    }

    @DeleteMapping("/availability/rules/{ruleId}")
    public ResponseEntity<Void> deleteAvailabilityRule(@PathVariable String ruleId) {
        doctorService.deleteAvailabilityRule(SecurityUtils.requireCurrentUser().getUserId(), ruleId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/availability/exceptions")
    public List<DoctorDtos.AvailabilityExceptionDto> getAvailabilityExceptions() {
        return doctorService.getAvailabilityExceptions(SecurityUtils.requireCurrentUser().getUserId());
    }

    @PostMapping("/availability/exceptions")
    public ResponseEntity<DoctorDtos.AvailabilityExceptionDto> createAvailabilityException(
            @Valid @RequestBody DoctorDtos.CreateAvailabilityExceptionRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(doctorService.createAvailabilityException(
                        SecurityUtils.requireCurrentUser().getUserId(), request
                ));
    }

    @DeleteMapping("/availability/exceptions/{exceptionId}")
    public ResponseEntity<Void> deleteAvailabilityException(@PathVariable String exceptionId) {
        doctorService.deleteAvailabilityException(SecurityUtils.requireCurrentUser().getUserId(), exceptionId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/appointments/requests")
    public List<AppointmentDtos.AppointmentDto> getAppointmentRequests() {
        return doctorService.getAppointmentRequests(SecurityUtils.requireCurrentUser().getUserId());
    }

    @PostMapping("/appointments/{appointmentId}/decision")
    public AppointmentDtos.AppointmentDto respondToRequest(
            @PathVariable String appointmentId,
            @Valid @RequestBody DoctorDtos.AppointmentDecisionRequest request
    ) {
        return doctorService.respondToRequest(
                SecurityUtils.requireCurrentUser().getUserId(), appointmentId, request
        );
    }

    @GetMapping("/appointments")
    public List<AppointmentDtos.AppointmentDto> getAppointments(
            @RequestParam(required = false) String status
    ) {
        return doctorService.getAppointments(SecurityUtils.requireCurrentUser().getUserId(), status);
    }

    @PatchMapping("/appointments/{appointmentId}/status")
    public AppointmentDtos.AppointmentDto updateAppointmentStatus(
            @PathVariable String appointmentId,
            @Valid @RequestBody DoctorDtos.UpdateAppointmentStatusRequest request
    ) {
        return doctorService.updateAppointmentStatus(
                SecurityUtils.requireCurrentUser().getUserId(), appointmentId, request
        );
    }

    @GetMapping("/patients")
    public List<DoctorDtos.AuthorizedPatientSummaryDto> getAuthorizedPatients(
            @RequestParam(required = false) String query
    ) {
        return doctorService.getAuthorizedPatients(SecurityUtils.requireCurrentUser().getUserId(), query);
    }

    @GetMapping("/patients/{patientId}")
    public DoctorDtos.AuthorizedPatientDetailResponse getAuthorizedPatientDetail(
            @PathVariable String patientId
    ) {
        return doctorService.getAuthorizedPatientDetail(
                SecurityUtils.requireCurrentUser().getUserId(), patientId
        );
    }

    @GetMapping("/consultation-notes")
    public List<DoctorDtos.ConsultationNoteDto> getConsultationNotes(
            @RequestParam(required = false) String appointmentId
    ) {
        return doctorService.getConsultationNotes(
                SecurityUtils.requireCurrentUser().getUserId(), appointmentId
        );
    }

    @PostMapping("/consultation-notes")
    public ResponseEntity<DoctorDtos.ConsultationNoteDto> createConsultationNote(
            @Valid @RequestBody DoctorDtos.SaveConsultationNoteRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(doctorService.saveConsultationNote(SecurityUtils.requireCurrentUser().getUserId(), request));
    }

    @PutMapping("/consultation-notes")
    public DoctorDtos.ConsultationNoteDto updateConsultationNote(
            @Valid @RequestBody DoctorDtos.SaveConsultationNoteRequest request
    ) {
        return doctorService.saveConsultationNote(SecurityUtils.requireCurrentUser().getUserId(), request);
    }

    @GetMapping("/notifications")
    public List<NotificationDto> getNotifications(
            @RequestParam(defaultValue = "false") boolean unreadOnly
    ) {
        return notificationService.getForUser(SecurityUtils.requireCurrentUser().getUserId(), unreadOnly);
    }

    @PatchMapping("/notifications/{id}/read")
    public ResponseEntity<Void> markNotificationRead(@PathVariable String id) {
        notificationService.markRead(SecurityUtils.requireCurrentUser().getUserId(), id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/notifications/read-all")
    public ResponseEntity<Void> markAllNotificationsRead() {
        notificationService.markAllRead(SecurityUtils.requireCurrentUser().getUserId());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/profile-claims")
    public java.util.List<DoctorDtos.ProfileClaimDto> getMyClaimRequests() {
        return doctorService.getMyClaimRequests(SecurityUtils.requireCurrentUser().getUserId());
    }

    @PostMapping("/profile-claims")
    public ResponseEntity<DoctorDtos.ProfileClaimDto> submitProfileClaim(
            @Valid @RequestBody DoctorDtos.SubmitProfileClaimRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(doctorService.submitProfileClaim(SecurityUtils.requireCurrentUser().getUserId(), request));
    }

    @GetMapping("/settings")
    public DoctorDtos.DoctorSettingsDto getSettings() {
        return doctorService.getSettings(SecurityUtils.requireCurrentUser().getUserId());
    }

    @PutMapping("/settings")
    public ApiMessageResponse updateSettings(@RequestBody DoctorDtos.DoctorSettingsDto request) {
        doctorService.updateSettings(SecurityUtils.requireCurrentUser().getUserId(), request);
        return ApiMessageResponse.of("Clinician settings updated successfully.");
    }
}
