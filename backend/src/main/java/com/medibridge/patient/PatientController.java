package com.medibridge.patient;

import com.medibridge.appointment.AppointmentDtos;
import com.medibridge.appointment.AppointmentService;
import com.medibridge.assessment.SymptomAssessmentDtos;
import com.medibridge.assessment.SymptomAssessmentService;
import com.medibridge.common.ApiMessageResponse;
import com.medibridge.common.PaginatedResponse;
import com.medibridge.notification.NotificationDto;
import com.medibridge.notification.NotificationService;
import com.medibridge.report.ReportDtos;
import com.medibridge.report.ReportService;
import com.medibridge.security.SecurityUtils;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/v1/patient")
public class PatientController {

    private final PatientService patientService;
    private final SymptomAssessmentService symptomAssessmentService;
    private final ReportService reportService;
    private final AppointmentService appointmentService;
    private final NotificationService notificationService;

    public PatientController(
            PatientService patientService,
            SymptomAssessmentService symptomAssessmentService,
            ReportService reportService,
            AppointmentService appointmentService,
            NotificationService notificationService
    ) {
        this.patientService = patientService;
        this.symptomAssessmentService = symptomAssessmentService;
        this.reportService = reportService;
        this.appointmentService = appointmentService;
        this.notificationService = notificationService;
    }

    @GetMapping("/dashboard")
    public PatientDtos.PatientDashboardData getDashboard() {
        return patientService.getDashboard(SecurityUtils.requireCurrentUser().getUserId());
    }

    @GetMapping("/health-profile")
    public PatientDtos.PatientHealthProfileDto getHealthProfile() {
        return patientService.getHealthProfile(SecurityUtils.requireCurrentUser().getUserId());
    }

    @PutMapping("/health-profile")
    public PatientDtos.PatientHealthProfileDto updateHealthProfile(
            @RequestBody PatientDtos.UpdateHealthProfileRequest request
    ) {
        return patientService.updateHealthProfile(SecurityUtils.requireCurrentUser().getUserId(), request);
    }

    @GetMapping("/settings")
    public PatientDtos.PatientAccountSettingsDto getSettings() {
        return patientService.getSettings(SecurityUtils.requireCurrentUser().getUserId());
    }

    @PutMapping("/settings")
    public PatientDtos.PatientAccountSettingsDto updateSettings(
            @Valid @RequestBody PatientDtos.PatientAccountSettingsDto request
    ) {
        return patientService.updateSettings(SecurityUtils.requireCurrentUser().getUserId(), request);
    }

    @PostMapping("/ai/symptom-assessments")
    public ResponseEntity<SymptomAssessmentDtos.SymptomAssessmentResult> submitSymptomAssessment(
            @Valid @RequestBody SymptomAssessmentDtos.SymptomAssessmentInput input
    ) {
        SymptomAssessmentDtos.SymptomAssessmentResult result = symptomAssessmentService.assess(
                SecurityUtils.requireCurrentUser().getUserId(),
                input
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(result);
    }

    @GetMapping("/ai/symptom-assessments")
    public List<SymptomAssessmentDtos.SymptomSessionSummary> listSymptomSessions() {
        return symptomAssessmentService.getSessionsForUser(SecurityUtils.requireCurrentUser().getUserId());
    }

    @GetMapping("/ai/symptom-assessments/{sessionId}")
    public SymptomAssessmentDtos.SymptomAssessmentResult getSymptomSessionDetail(
            @PathVariable String sessionId
    ) {
        return symptomAssessmentService.getSessionDetail(
                SecurityUtils.requireCurrentUser().getUserId(),
                sessionId
        );
    }

    @PostMapping(value = "/reports/analyze", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ReportDtos.MedicalReportDto> uploadAndAnalyzeReport(
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "reportType", required = false) String reportType,
            @RequestParam(value = "aiConsentGranted", required = false, defaultValue = "false") boolean aiConsentGranted
    ) {
        ReportDtos.MedicalReportDto report = reportService.uploadAndAnalyze(
                SecurityUtils.requireCurrentUser().getUserId(),
                file,
                reportType,
                aiConsentGranted
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(report);
    }

    @GetMapping("/reports")
    public PaginatedResponse<ReportDtos.MedicalReportDto> listReports(
            @RequestParam(required = false) String query,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int pageSize
    ) {
        return reportService.listReports(
                SecurityUtils.requireCurrentUser().getUserId(),
                query,
                status,
                page,
                pageSize
        );
    }

    @GetMapping("/reports/{id}")
    public ReportDtos.MedicalReportDto getReport(@PathVariable String id) {
        return reportService.getReport(SecurityUtils.requireCurrentUser().getUserId(), id);
    }

    @DeleteMapping("/reports/{id}")
    public ApiMessageResponse deleteReport(@PathVariable String id) {
        reportService.deleteReport(SecurityUtils.requireCurrentUser().getUserId(), id);
        return ApiMessageResponse.of("Medical report deleted successfully.");
    }

    @PostMapping("/appointments")
    public ResponseEntity<AppointmentDtos.AppointmentDto> bookAppointment(
            @Valid @RequestBody AppointmentDtos.CreateAppointmentRequest request
    ) {
        AppointmentDtos.AppointmentDto created = appointmentService.bookAppointment(
                SecurityUtils.requireCurrentUser().getUserId(),
                request
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/appointments")
    public List<AppointmentDtos.AppointmentDto> getAppointments(
            @RequestParam(required = false) String scope,
            @RequestParam(required = false) String status
    ) {
        return appointmentService.getPatientAppointments(
                SecurityUtils.requireCurrentUser().getUserId(),
                scope,
                status
        );
    }

    @GetMapping("/appointments/{id}")
    public AppointmentDtos.AppointmentDto getAppointment(@PathVariable String id) {
        return appointmentService.getPatientAppointment(
                SecurityUtils.requireCurrentUser().getUserId(),
                id
        );
    }

    @PostMapping("/appointments/{id}/cancel")
    public AppointmentDtos.AppointmentDto cancelAppointment(
            @PathVariable String id,
            @Valid @RequestBody AppointmentDtos.CancelAppointmentRequest request
    ) {
        return appointmentService.cancelPatientAppointment(
                SecurityUtils.requireCurrentUser().getUserId(),
                id,
                request.reason()
        );
    }

    @PostMapping("/appointments/{id}/reschedule")
    public AppointmentDtos.AppointmentDto rescheduleAppointment(
            @PathVariable String id,
            @Valid @RequestBody AppointmentDtos.RescheduleAppointmentRequest request
    ) {
        return appointmentService.reschedulePatientAppointment(
                SecurityUtils.requireCurrentUser().getUserId(),
                id,
                request.scheduledAt()
        );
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
}
