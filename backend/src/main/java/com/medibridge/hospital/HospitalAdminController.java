package com.medibridge.hospital;

import com.medibridge.appointment.AppointmentDtos;
import com.medibridge.common.ApiMessageResponse;
import com.medibridge.doctor.DoctorDtos;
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
@RequestMapping("/api/v1/hospital-admin")
public class HospitalAdminController {

    private final HospitalAdminService hospitalAdminService;

    public HospitalAdminController(HospitalAdminService hospitalAdminService) {
        this.hospitalAdminService = hospitalAdminService;
    }

    @GetMapping("/dashboard")
    public HospitalAdminDtos.HospitalDashboardData getDashboard() {
        return hospitalAdminService.getDashboard(SecurityUtils.requireCurrentUser());
    }

    @GetMapping("/profile")
    public HospitalDtos.HospitalDto getProfile() {
        return hospitalAdminService.getHospitalProfile(SecurityUtils.requireCurrentUser());
    }

    @PutMapping("/profile")
    public HospitalDtos.HospitalDto updateProfile(
            @RequestBody HospitalAdminDtos.UpdateHospitalProfileRequest request
    ) {
        return hospitalAdminService.updateHospitalProfile(SecurityUtils.requireCurrentUser(), request);
    }

    @GetMapping("/departments")
    public List<HospitalDtos.HospitalDepartmentDto> getDepartments() {
        return hospitalAdminService.getDepartments(SecurityUtils.requireCurrentUser());
    }

    @PostMapping("/departments")
    public ResponseEntity<HospitalDtos.HospitalDepartmentDto> createDepartment(
            @Valid @RequestBody HospitalAdminDtos.SaveDepartmentRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(hospitalAdminService.saveDepartment(SecurityUtils.requireCurrentUser(), null, request));
    }

    @PutMapping("/departments/{id}")
    public HospitalDtos.HospitalDepartmentDto updateDepartment(
            @PathVariable String id,
            @Valid @RequestBody HospitalAdminDtos.SaveDepartmentRequest request
    ) {
        return hospitalAdminService.saveDepartment(SecurityUtils.requireCurrentUser(), id, request);
    }

    @DeleteMapping("/departments/{id}")
    public ResponseEntity<Void> deleteDepartment(@PathVariable String id) {
        hospitalAdminService.deleteDepartment(SecurityUtils.requireCurrentUser(), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/doctors")
    public List<HospitalDtos.DoctorDto> getDoctors(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String departmentId
    ) {
        return hospitalAdminService.getDoctors(SecurityUtils.requireCurrentUser(), query, departmentId);
    }

    @PostMapping("/doctors/invite")
    public ApiMessageResponse inviteDoctor(
            @Valid @RequestBody HospitalAdminDtos.InviteDoctorRequest request
    ) {
        hospitalAdminService.inviteDoctor(SecurityUtils.requireCurrentUser(), request);
        return ApiMessageResponse.of("Clinician affiliation invitation processed.");
    }

    @PatchMapping("/doctors/{doctorId}")
    public HospitalDtos.DoctorDto updateDoctorAffiliation(
            @PathVariable String doctorId,
            @RequestBody HospitalAdminDtos.UpdateDoctorAffiliationRequest request
    ) {
        return hospitalAdminService.updateDoctorAffiliation(
                SecurityUtils.requireCurrentUser(), doctorId, request
        );
    }

    @GetMapping("/availability")
    public List<DoctorDtos.AvailabilityRuleDto> getAvailability(
            @RequestParam(required = false) String doctorId
    ) {
        return hospitalAdminService.getDoctorAvailability(SecurityUtils.requireCurrentUser(), doctorId);
    }

    @GetMapping("/appointments")
    public List<AppointmentDtos.AppointmentDto> getAppointments(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String departmentId,
            @RequestParam(required = false) String doctorId
    ) {
        return hospitalAdminService.getAppointments(
                SecurityUtils.requireCurrentUser(), status, departmentId, doctorId
        );
    }

    @PatchMapping("/appointments/{appointmentId}/status")
    public AppointmentDtos.AppointmentDto updateAppointmentStatus(
            @PathVariable String appointmentId,
            @Valid @RequestBody HospitalAdminDtos.HospitalAppointmentStatusRequest request
    ) {
        return hospitalAdminService.updateAppointmentStatus(
                SecurityUtils.requireCurrentUser(), appointmentId, request
        );
    }

    @GetMapping("/settings")
    public HospitalAdminDtos.HospitalSettingsDto getSettings() {
        return hospitalAdminService.getSettings(SecurityUtils.requireCurrentUser());
    }

    @PutMapping("/settings")
    public HospitalAdminDtos.HospitalSettingsDto updateSettings(
            @RequestBody HospitalAdminDtos.HospitalSettingsDto request
    ) {
        return hospitalAdminService.updateSettings(SecurityUtils.requireCurrentUser(), request);
    }
}
