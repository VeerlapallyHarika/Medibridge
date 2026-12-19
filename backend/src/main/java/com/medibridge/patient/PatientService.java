package com.medibridge.patient;

import com.medibridge.appointment.AppointmentDtos;
import com.medibridge.appointment.AppointmentRepository;
import com.medibridge.appointment.AppointmentService;
import com.medibridge.appointment.AppointmentStatus;
import com.medibridge.assessment.SymptomAssessmentDtos;
import com.medibridge.assessment.SymptomAssessmentRepository;
import com.medibridge.assessment.SymptomAssessmentService;
import com.medibridge.config.JsonHelper;
import com.medibridge.exception.ResourceNotFoundException;
import com.medibridge.notification.NotificationService;
import com.medibridge.report.MedicalReportRepository;
import com.medibridge.report.ReportDtos;
import com.medibridge.report.ReportService;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.UserSettings;
import com.medibridge.user.UserSettingsRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

@Service
public class PatientService {

    private final PatientProfileRepository patientProfileRepository;
    private final UserRepository userRepository;
    private final UserSettingsRepository userSettingsRepository;
    private final AppointmentRepository appointmentRepository;
    private final AppointmentService appointmentService;
    private final MedicalReportRepository reportRepository;
    private final ReportService reportService;
    private final SymptomAssessmentRepository assessmentRepository;
    private final NotificationService notificationService;
    private final JsonHelper jsonHelper;

    public PatientService(
            PatientProfileRepository patientProfileRepository,
            UserRepository userRepository,
            UserSettingsRepository userSettingsRepository,
            AppointmentRepository appointmentRepository,
            AppointmentService appointmentService,
            MedicalReportRepository reportRepository,
            ReportService reportService,
            SymptomAssessmentRepository assessmentRepository,
            NotificationService notificationService,
            JsonHelper jsonHelper
    ) {
        this.patientProfileRepository = patientProfileRepository;
        this.userRepository = userRepository;
        this.userSettingsRepository = userSettingsRepository;
        this.appointmentRepository = appointmentRepository;
        this.appointmentService = appointmentService;
        this.reportRepository = reportRepository;
        this.reportService = reportService;
        this.assessmentRepository = assessmentRepository;
        this.notificationService = notificationService;
        this.jsonHelper = jsonHelper;
    }

    @Transactional(readOnly = true)
    public PatientDtos.PatientDashboardData getDashboard(String userId) {
        PatientProfile profile = requireProfileByUserId(userId);

        AppointmentDtos.AppointmentDto upcoming = appointmentRepository
                .findFirstByPatientIdAndStatusInAndScheduledAtAfterOrderByScheduledAtAsc(
                        profile.getId(),
                        List.of(AppointmentStatus.REQUESTED, AppointmentStatus.CONFIRMED, AppointmentStatus.RESCHEDULED),
                        Instant.now().minusSeconds(3600)
                )
                .map(appointmentService::toDto)
                .orElse(null);

        List<ReportDtos.MedicalReportDto> recentReports = reportRepository
                .findTop5ByPatientIdOrderByUploadedAtDesc(profile.getId())
                .stream()
                .map(reportService::toDto)
                .toList();

        List<SymptomAssessmentDtos.SymptomSessionSummary> recentAssessments = assessmentRepository
                .findTop5ByPatientIdOrderByCreatedAtDesc(profile.getId())
                .stream()
                .map(SymptomAssessmentService::toSummaryDto)
                .toList();

        long unreadNotifications = notificationService.countUnread(userId);

        return new PatientDtos.PatientDashboardData(
                upcoming,
                recentReports,
                recentAssessments,
                unreadNotifications,
                calculateCompletionPercentage(profile)
        );
    }

    @Transactional(readOnly = true)
    public PatientDtos.PatientHealthProfileDto getHealthProfile(String userId) {
        PatientProfile profile = requireProfileByUserId(userId);
        User user = userRepository.findById(userId).orElse(null);
        return toHealthProfileDto(profile, user != null ? user.getFullName() : null);
    }

    @Transactional
    public PatientDtos.PatientHealthProfileDto updateHealthProfile(
            String userId,
            PatientDtos.UpdateHealthProfileRequest request
    ) {
        PatientProfile profile = requireProfileByUserId(userId);
        profile.setBloodGroup(request.bloodGroup());
        profile.setHeightCm(request.heightCm());
        profile.setWeightKg(request.weightKg());
        profile.setAllergiesJson(jsonHelper.toJson(request.allergies() != null ? request.allergies() : List.of()));
        profile.setChronicConditionsJson(jsonHelper.toJson(request.chronicConditions() != null ? request.chronicConditions() : List.of()));
        profile.setCurrentMedicationsJson(jsonHelper.toJson(request.currentMedications() != null ? request.currentMedications() : List.of()));
        profile.setSurgicalHistory(request.surgicalHistory());
        profile.setEmergencyContactName(request.emergencyContactName());
        profile.setEmergencyContactPhone(request.emergencyContactPhone());
        profile.setEmergencyContactRelation(request.emergencyContactRelation());
        profile = patientProfileRepository.save(profile);

        User user = userRepository.findById(userId).orElse(null);
        return toHealthProfileDto(profile, user != null ? user.getFullName() : null);
    }

    @Transactional(readOnly = true)
    public PatientDtos.PatientAccountSettingsDto getSettings(String userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User account not found."));
        UserSettings settings = userSettingsRepository.findById(userId)
                .orElseGet(() -> {
                    UserSettings created = new UserSettings();
                    created.setUserId(userId);
                    return created;
                });

        return new PatientDtos.PatientAccountSettingsDto(
                user.getFullName(),
                user.getEmail(),
                user.getPhone(),
                settings.isEmailNotifications(),
                settings.isAppointmentReminders(),
                settings.isAiReportAlerts(),
                settings.isShareReportsWithBookedDoctors()
        );
    }

    @Transactional
    public PatientDtos.PatientAccountSettingsDto updateSettings(
            String userId,
            PatientDtos.PatientAccountSettingsDto request
    ) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User account not found."));
        user.setFullName(request.fullName().trim());
        user.setPhone(request.phone());
        userRepository.save(user);

        UserSettings settings = userSettingsRepository.findById(userId).orElseGet(() -> {
            UserSettings created = new UserSettings();
            created.setUserId(userId);
            return created;
        });
        settings.setEmailNotifications(request.emailNotifications());
        settings.setAppointmentReminders(request.appointmentReminders());
        settings.setAiReportAlerts(request.aiReportAlerts());
        settings.setShareReportsWithBookedDoctors(request.shareReportsWithBookedDoctors());
        userSettingsRepository.save(settings);

        return getSettings(userId);
    }

    public PatientDtos.PatientHealthProfileDto toHealthProfileDto(PatientProfile profile, String fullName) {
        return new PatientDtos.PatientHealthProfileDto(
                profile.getId(),
                fullName,
                profile.getDateOfBirth(),
                profile.getGender(),
                profile.getBloodGroup(),
                profile.getHeightCm(),
                profile.getWeightKg(),
                jsonHelper.toStringList(profile.getAllergiesJson()),
                jsonHelper.toStringList(profile.getChronicConditionsJson()),
                jsonHelper.toStringList(profile.getCurrentMedicationsJson()),
                profile.getSurgicalHistory(),
                profile.getEmergencyContactName(),
                profile.getEmergencyContactPhone(),
                profile.getEmergencyContactRelation(),
                calculateCompletionPercentage(profile),
                profile.getUpdatedAt()
        );
    }

    private PatientProfile requireProfileByUserId(String userId) {
        return patientProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient profile not found."));
    }

    private int calculateCompletionPercentage(PatientProfile profile) {
        int totalFields = 9;
        int filled = 0;
        if (profile.getBloodGroup() != null && !profile.getBloodGroup().isBlank()) filled++;
        if (profile.getHeightCm() != null) filled++;
        if (profile.getWeightKg() != null) filled++;
        if (!jsonHelper.toStringList(profile.getAllergiesJson()).isEmpty()) filled++;
        if (!jsonHelper.toStringList(profile.getChronicConditionsJson()).isEmpty()) filled++;
        if (!jsonHelper.toStringList(profile.getCurrentMedicationsJson()).isEmpty()) filled++;
        if (profile.getSurgicalHistory() != null && !profile.getSurgicalHistory().isBlank()) filled++;
        if (profile.getEmergencyContactName() != null && !profile.getEmergencyContactName().isBlank()) filled++;
        if (profile.getEmergencyContactPhone() != null && !profile.getEmergencyContactPhone().isBlank()) filled++;
        return Math.round((filled * 100.0f) / totalFields);
    }
}
