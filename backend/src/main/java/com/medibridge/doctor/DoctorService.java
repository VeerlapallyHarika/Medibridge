package com.medibridge.doctor;

import com.medibridge.appointment.Appointment;
import com.medibridge.appointment.AppointmentDtos;
import com.medibridge.appointment.AppointmentRepository;
import com.medibridge.appointment.AppointmentService;
import com.medibridge.appointment.AppointmentStatus;
import com.medibridge.audit.AuditService;
import com.medibridge.config.JsonHelper;
import com.medibridge.consent.ConsentRecord;
import com.medibridge.consent.ConsentService;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ResourceNotFoundException;
import com.medibridge.hospital.HospitalDtos;
import com.medibridge.hospital.PublicDirectoryService;
import com.medibridge.notification.NotificationService;
import com.medibridge.patient.PatientDtos;
import com.medibridge.patient.PatientProfile;
import com.medibridge.patient.PatientProfileRepository;
import com.medibridge.patient.PatientService;
import com.medibridge.report.MedicalReportRepository;
import com.medibridge.report.ReportDtos;
import com.medibridge.report.ReportService;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.UserRole;
import com.medibridge.user.UserSettings;
import com.medibridge.user.UserSettingsRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.Period;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class DoctorService {

    private final DoctorProfileRepository doctorProfileRepository;
    private final DoctorAvailabilityRepository availabilityRepository;
    private final DoctorAvailabilityExceptionRepository exceptionRepository;
    private final ConsultationNoteRepository consultationNoteRepository;
    private final AppointmentRepository appointmentRepository;
    private final AppointmentService appointmentService;
    private final PatientProfileRepository patientProfileRepository;
    private final PatientService patientService;
    private final MedicalReportRepository medicalReportRepository;
    private final ReportService reportService;
    private final UserRepository userRepository;
    private final UserSettingsRepository userSettingsRepository;
    private final PublicDirectoryService directoryService;
    private final ConsentService consentService;
    private final NotificationService notificationService;
    private final AuditService auditService;
    private final JsonHelper jsonHelper;
    private final DoctorProfileClaimRequestRepository claimRequestRepository;

    public DoctorService(
            DoctorProfileRepository doctorProfileRepository,
            DoctorAvailabilityRepository availabilityRepository,
            DoctorAvailabilityExceptionRepository exceptionRepository,
            ConsultationNoteRepository consultationNoteRepository,
            AppointmentRepository appointmentRepository,
            AppointmentService appointmentService,
            PatientProfileRepository patientProfileRepository,
            PatientService patientService,
            MedicalReportRepository medicalReportRepository,
            ReportService reportService,
            UserRepository userRepository,
            UserSettingsRepository userSettingsRepository,
            PublicDirectoryService directoryService,
            ConsentService consentService,
            NotificationService notificationService,
            AuditService auditService,
            JsonHelper jsonHelper,
            DoctorProfileClaimRequestRepository claimRequestRepository
    ) {
        this.doctorProfileRepository = doctorProfileRepository;
        this.availabilityRepository = availabilityRepository;
        this.exceptionRepository = exceptionRepository;
        this.consultationNoteRepository = consultationNoteRepository;
        this.appointmentRepository = appointmentRepository;
        this.appointmentService = appointmentService;
        this.patientProfileRepository = patientProfileRepository;
        this.patientService = patientService;
        this.medicalReportRepository = medicalReportRepository;
        this.reportService = reportService;
        this.userRepository = userRepository;
        this.userSettingsRepository = userSettingsRepository;
        this.directoryService = directoryService;
        this.consentService = consentService;
        this.notificationService = notificationService;
        this.auditService = auditService;
        this.jsonHelper = jsonHelper;
        this.claimRequestRepository = claimRequestRepository;
    }

    @Transactional(readOnly = true)
    public DoctorDtos.DoctorDashboardData getDashboard(String userId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        Instant startOfDay = LocalDate.now(ZoneOffset.UTC).atStartOfDay().toInstant(ZoneOffset.UTC);
        Instant endOfDay = startOfDay.plusSeconds(86400);

        List<AppointmentDtos.AppointmentDto> today = appointmentRepository
                .findByDoctorIdAndScheduledAtBetweenAndStatusNotIn(
                        doctor.getId(),
                        startOfDay,
                        endOfDay,
                        List.of(AppointmentStatus.CANCELLED, AppointmentStatus.DECLINED)
                )
                .stream()
                .map(appointmentService::toDto)
                .toList();

        long pendingCount = appointmentRepository.countByDoctorIdAndStatus(doctor.getId(), AppointmentStatus.REQUESTED);
        long unreadCount = notificationService.countUnread(userId);

        return new DoctorDtos.DoctorDashboardData(
                directoryService.toDoctorDto(doctor, true),
                today,
                pendingCount,
                unreadCount
        );
    }

    @Transactional(readOnly = true)
    public HospitalDtos.DoctorDto getProfile(String userId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        return directoryService.toDoctorDto(doctor, true);
    }

    @Transactional
    public HospitalDtos.DoctorDto updateProfile(String userId, DoctorDtos.UpdateDoctorProfileRequest request) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found."));

        if (request.fullName() != null && !request.fullName().isBlank()) {
            user.setFullName(request.fullName().trim());
            userRepository.save(user);
        }
        if (request.specialty() != null && !request.specialty().isBlank()) {
            doctor.setSpecialty(request.specialty().trim());
        }
        if (request.qualifications() != null && !request.qualifications().isBlank()) {
            doctor.setQualifications(request.qualifications().trim());
        }
        if (request.yearsOfExperience() != null) {
            doctor.setYearsOfExperience(request.yearsOfExperience());
        }
        if (request.city() != null) {
            doctor.setCity(request.city().trim());
        }
        if (request.bio() != null) {
            doctor.setBio(request.bio().trim());
        }
        if (request.languages() != null) {
            doctor.setLanguagesJson(jsonHelper.toJson(request.languages()));
        }
        if (request.consultationModes() != null && !request.consultationModes().isEmpty()) {
            doctor.setConsultationModesJson(jsonHelper.toJson(request.consultationModes()));
        }
        if (request.consultationFee() != null) {
            doctor.setConsultationFee(request.consultationFee());
        }
        if (request.acceptingNewPatients() != null) {
            doctor.setAcceptingNewPatients(request.acceptingNewPatients());
        }

        doctor = doctorProfileRepository.save(doctor);
        return directoryService.toDoctorDto(doctor, true);
    }

    @Transactional(readOnly = true)
    public List<DoctorDtos.AvailabilityRuleDto> getAvailabilityRules(String userId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        return availabilityRepository.findByDoctorIdAndActiveTrueOrderByDayOfWeekAscStartTimeAsc(doctor.getId())
                .stream()
                .map(DoctorService::toRuleDto)
                .toList();
    }

    @Transactional
    public DoctorDtos.AvailabilityRuleDto saveAvailabilityRule(
            String userId,
            DoctorDtos.SaveAvailabilityRuleRequest request
    ) {
        if (request.startTime().compareTo(request.endTime()) >= 0) {
            throw new BadRequestException("End time must be after start time.");
        }
        DoctorProfile doctor = requireDoctorByUserId(userId);
        DoctorAvailability rule;
        if (request.id() != null && !request.id().isBlank()) {
            rule = availabilityRepository.findByIdAndDoctorId(request.id(), doctor.getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Availability rule not found."));
        } else {
            rule = new DoctorAvailability();
            rule.setDoctorId(doctor.getId());
        }
        rule.setDayOfWeek(request.dayOfWeek().toUpperCase());
        rule.setStartTime(request.startTime());
        rule.setEndTime(request.endTime());
        rule.setSlotDurationMinutes(request.slotDurationMinutes());
        rule.setConsultationMode(request.consultationMode().toUpperCase());
        rule.setHospitalId(request.hospitalId());
        rule.setActive(request.active() == null || request.active());
        rule = availabilityRepository.save(rule);
        return toRuleDto(rule);
    }

    @Transactional
    public void deleteAvailabilityRule(String userId, String ruleId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        DoctorAvailability rule = availabilityRepository.findByIdAndDoctorId(ruleId, doctor.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Availability rule not found."));
        availabilityRepository.delete(rule);
    }

    @Transactional(readOnly = true)
    public List<DoctorDtos.AvailabilityExceptionDto> getAvailabilityExceptions(String userId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        return exceptionRepository.findByDoctorIdOrderByExceptionDateAsc(doctor.getId())
                .stream()
                .map(DoctorService::toExceptionDto)
                .toList();
    }

    @Transactional
    public DoctorDtos.AvailabilityExceptionDto createAvailabilityException(
            String userId,
            DoctorDtos.CreateAvailabilityExceptionRequest request
    ) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        DoctorAvailabilityException ex = new DoctorAvailabilityException();
        ex.setDoctorId(doctor.getId());
        ex.setExceptionDate(request.date());
        ex.setAvailable(request.available());
        ex.setReason(request.reason());
        ex.setCustomStartTime(request.customStartTime());
        ex.setCustomEndTime(request.customEndTime());
        ex = exceptionRepository.save(ex);
        return toExceptionDto(ex);
    }

    @Transactional
    public void deleteAvailabilityException(String userId, String exceptionId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        DoctorAvailabilityException ex = exceptionRepository.findByIdAndDoctorId(exceptionId, doctor.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Availability exception not found."));
        exceptionRepository.delete(ex);
    }

    @Transactional(readOnly = true)
    public List<AppointmentDtos.AppointmentDto> getAppointmentRequests(String userId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        return appointmentRepository.findByDoctorIdOrderByScheduledAtAsc(doctor.getId()).stream()
                .filter(a -> a.getStatus() == AppointmentStatus.REQUESTED
                        || a.getStatus() == AppointmentStatus.PENDING_HOSPITAL_CONFIRMATION)
                .map(appointmentService::toDto)
                .toList();
    }

    @Transactional
    public AppointmentDtos.AppointmentDto respondToRequest(
            String userId,
            String appointmentId,
            DoctorDtos.AppointmentDecisionRequest request
    ) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        Appointment appointment = appointmentRepository.findByIdAndDoctorId(appointmentId, doctor.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Appointment request not found."));

        if (appointment.getStatus() != AppointmentStatus.REQUESTED
                && appointment.getStatus() != AppointmentStatus.PENDING_HOSPITAL_CONFIRMATION) {
            throw new BadRequestException("Only pending appointment requests can be confirmed or rejected.");
        }

        String decision = request.decision() == null ? "" : request.decision().trim().toUpperCase();
        if ("APPROVE".equals(decision) || "CONFIRM".equals(decision) || "CONFIRMED".equals(decision)) {
            appointment.setStatus(AppointmentStatus.CONFIRMED);
        } else if ("DECLINE".equals(decision) || "REJECT".equals(decision) || "REJECTED".equals(decision)) {
            appointment.setStatus(AppointmentStatus.REJECTED);
            appointment.setCancellationReason(request.reason());
        } else {
            throw new BadRequestException("Decision must be APPROVE/CONFIRM or DECLINE/REJECT.");
        }
        appointment = appointmentRepository.save(appointment);

        PatientProfile patient = patientProfileRepository.findById(appointment.getPatientId()).orElse(null);
        if (patient != null) {
            String statusLabel = appointment.getStatus() == AppointmentStatus.CONFIRMED ? "confirmed" : "rejected";
            notificationService.notify(
                    patient.getUserId(),
                    "Appointment " + (appointment.getStatus() == AppointmentStatus.CONFIRMED ? "Confirmed" : "Rejected"),
                    "Your appointment request (" + appointment.getReferenceCode() + ") has been " + statusLabel + ".",
                    "APPOINTMENT",
                    "/patient/appointments/confirmation/" + appointment.getId()
            );
        }
        return appointmentService.toDto(appointment);
    }

    @Transactional(readOnly = true)
    public List<AppointmentDtos.AppointmentDto> getAppointments(String userId, String status) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        List<Appointment> items = (status == null || status.isBlank())
                ? appointmentRepository.findByDoctorIdOrderByScheduledAtAsc(doctor.getId())
                : appointmentRepository.findByDoctorIdAndStatusOrderByScheduledAtAsc(
                        doctor.getId(), AppointmentStatus.valueOf(status.toUpperCase())
                );
        return items.stream().map(appointmentService::toDto).toList();
    }

    @Transactional
    public AppointmentDtos.AppointmentDto updateAppointmentStatus(
            String userId,
            String appointmentId,
            DoctorDtos.UpdateAppointmentStatusRequest request
    ) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        Appointment appointment = appointmentRepository.findByIdAndDoctorId(appointmentId, doctor.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Appointment not found."));
        AppointmentStatus nextStatus = AppointmentStatus.valueOf(request.status().toUpperCase());
        appointment.setStatus(nextStatus);
        if (request.reason() != null) {
            appointment.setCancellationReason(request.reason());
        }
        appointment = appointmentRepository.save(appointment);
        return appointmentService.toDto(appointment);
    }

    @Transactional(readOnly = true)
    public List<DoctorDtos.AuthorizedPatientSummaryDto> getAuthorizedPatients(String userId, String query) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        List<ConsentRecord> consents = consentService.getActiveConsentsForDoctor(doctor.getId());

        Map<String, ConsentRecord> byPatient = new LinkedHashMap<>();
        for (ConsentRecord c : consents) {
            byPatient.putIfAbsent(c.getPatientId(), c);
        }

        return byPatient.entrySet().stream()
                .map(entry -> toAuthorizedSummary(doctor.getId(), entry.getKey(), entry.getValue()))
                .filter(s -> query == null || query.isBlank()
                        || s.fullName().toLowerCase().contains(query.trim().toLowerCase()))
                .toList();
    }

    @Transactional(readOnly = true)
    public DoctorDtos.AuthorizedPatientDetailResponse getAuthorizedPatientDetail(String userId, String patientId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        consentService.assertDoctorAuthorizedForPatient(doctor.getId(), patientId);

        PatientProfile patient = patientProfileRepository.findById(patientId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient record not found."));
        User patientUser = userRepository.findById(patient.getUserId()).orElse(null);

        List<ConsentRecord> consents = consentService.getActiveConsentsForDoctor(doctor.getId())
                .stream().filter(c -> c.getPatientId().equals(patientId)).toList();
        ConsentRecord latestConsent = consents.isEmpty() ? null : consents.get(0);

        DoctorDtos.AuthorizedPatientSummaryDto summary = toAuthorizedSummary(doctor.getId(), patientId, latestConsent);
        PatientDtos.PatientHealthProfileDto healthProfile = patientService.toHealthProfileDto(
                patient, patientUser != null ? patientUser.getFullName() : "Patient"
        );

        List<String> sharedReportIds = consentService.getAuthorizedReportIds(doctor.getId(), patientId);
        List<ReportDtos.MedicalReportDto> sharedReports = sharedReportIds.isEmpty()
                ? List.of()
                : medicalReportRepository.findByIdInAndPatientId(sharedReportIds, patientId)
                        .stream().map(reportService::toDto).toList();

        List<AppointmentDtos.AppointmentDto> recentAppointments = appointmentRepository
                .findByDoctorIdAndPatientIdOrderByScheduledAtDesc(doctor.getId(), patientId)
                .stream().map(appointmentService::toDto).toList();

        List<DoctorDtos.ConsultationNoteDto> notes = consultationNoteRepository
                .findByDoctorIdAndPatientIdOrderByCreatedAtDesc(doctor.getId(), patientId)
                .stream().map(this::toNoteDto).toList();

        auditService.recordEvent(
                userId,
                userRepository.findById(userId).map(User::getEmail).orElse("doctor"),
                UserRole.DOCTOR.name(),
                "AUTHORIZED_PATIENT_VIEWED",
                "PATIENT_PROFILE",
                patientId,
                "INFO",
                "SUCCESS",
                "Clinician accessed authorized patient clinical record"
        );

        return new DoctorDtos.AuthorizedPatientDetailResponse(
                summary,
                healthProfile,
                sharedReports,
                recentAppointments,
                notes
        );
    }

    @Transactional(readOnly = true)
    public List<DoctorDtos.ConsultationNoteDto> getConsultationNotes(String userId, String appointmentId) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        List<ConsultationNote> notes = (appointmentId != null && !appointmentId.isBlank())
                ? consultationNoteRepository.findByDoctorIdAndAppointmentIdOrderByCreatedAtDesc(doctor.getId(), appointmentId)
                : consultationNoteRepository.findByDoctorIdOrderByCreatedAtDesc(doctor.getId());
        return notes.stream().map(this::toNoteDto).toList();
    }

    @Transactional
    public DoctorDtos.ConsultationNoteDto saveConsultationNote(
            String userId,
            DoctorDtos.SaveConsultationNoteRequest request
    ) {
        DoctorProfile doctor = requireDoctorByUserId(userId);
        Appointment appointment = appointmentRepository.findByIdAndDoctorId(request.appointmentId(), doctor.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Appointment not found for this clinician."));

        ConsultationNote note;
        if (request.id() != null && !request.id().isBlank()) {
            note = consultationNoteRepository.findByIdAndDoctorId(request.id(), doctor.getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Consultation note not found."));
        } else {
            note = new ConsultationNote();
            note.setAppointmentId(appointment.getId());
            note.setPatientId(appointment.getPatientId());
            note.setDoctorId(doctor.getId());
        }

        note.setSubjective(request.subjective().trim());
        note.setObjective(request.objective().trim());
        note.setAssessment(request.assessment().trim());
        note.setPlan(request.plan().trim());
        note.setFollowUpRecommended(request.followUpRecommended());
        note.setFollowUpDate(request.followUpDate());
        note = consultationNoteRepository.save(note);

        return toNoteDto(note);
    }

    @Transactional(readOnly = true)
    public List<DoctorDtos.ProfileClaimDto> getMyClaimRequests(String userId) {
        return claimRequestRepository.findByUserIdOrderByCreatedAtDesc(userId).stream()
                .map(this::toClaimDto)
                .toList();
    }

    @Transactional
    public DoctorDtos.ProfileClaimDto submitProfileClaim(String userId, DoctorDtos.SubmitProfileClaimRequest request) {
        DoctorProfile claimant = requireDoctorByUserId(userId);
        User user = userRepository.findById(userId).orElseThrow(() -> new ResourceNotFoundException("User not found."));
        DoctorProfile directoryProfile = doctorProfileRepository.findById(request.directoryProfileId())
                .orElseThrow(() -> new ResourceNotFoundException("Directory doctor profile not found."));

        if (!DoctorProfile.LISTING_DIRECTORY.equals(directoryProfile.getListingType()) || directoryProfile.isRegistered()) {
            throw new BadRequestException("This profile is not an unclaimed directory listing.");
        }
        if (DoctorProfile.CLAIM_CLAIMED.equals(directoryProfile.getClaimStatus())) {
            throw new BadRequestException("This directory profile has already been claimed.");
        }
        claimRequestRepository.findFirstByDoctorProfileIdAndUserIdAndStatus(directoryProfile.getId(), userId, "PENDING")
                .ifPresent(existing -> { throw new BadRequestException("You already have a pending claim request for this profile."); });
        if (claimRequestRepository.existsByDoctorProfileIdAndStatus(directoryProfile.getId(), "PENDING")) {
            throw new BadRequestException("A claim request for this profile is already pending verification.");
        }

        DoctorProfileClaimRequest claim = new DoctorProfileClaimRequest();
        claim.setDoctorProfileId(directoryProfile.getId());
        claim.setUserId(userId);
        claim.setFullName(request.fullName().trim());
        claim.setEmail(user.getEmail());
        claim.setMedicalLicenseNumber(request.medicalLicenseNumber().trim());
        claim.setLicensingAuthority(request.licensingAuthority().trim());
        claim.setQualifications(request.qualifications().trim());
        claim.setYearsOfExperience(request.yearsOfExperience());
        claim.setCurrentHospitalAffiliation(request.currentHospitalAffiliation());
        claim.setProofNotes(request.proofNotes());
        claim.setStatus("PENDING");
        claim = claimRequestRepository.save(claim);

        directoryProfile.setClaimStatus(DoctorProfile.CLAIM_PENDING);
        doctorProfileRepository.save(directoryProfile);

        auditService.recordEvent(
                userId,
                user.getEmail(),
                UserRole.DOCTOR.name(),
                "DOCTOR_PROFILE_CLAIM_REQUESTED",
                "DOCTOR_PROFILE",
                directoryProfile.getId(),
                "WARNING",
                "SUCCESS",
                "Doctor submitted a directory profile claim request (verification required before linking)"
        );

        // Do not grant access/link automatically. Admin verification is required.
        return toClaimDto(claim);
    }

    private DoctorDtos.ProfileClaimDto toClaimDto(DoctorProfileClaimRequest claim) {
        DoctorProfile profile = doctorProfileRepository.findById(claim.getDoctorProfileId()).orElse(null);
        String name = profile != null ? (profile.getDisplayName() != null ? profile.getDisplayName() : "Directory doctor") : "Directory doctor";
        return new DoctorDtos.ProfileClaimDto(
                claim.getId(),
                claim.getDoctorProfileId(),
                name,
                claim.getStatus(),
                claim.getMedicalLicenseNumber(),
                claim.getLicensingAuthority(),
                claim.getReviewNotes(),
                claim.getCreatedAt(),
                claim.getReviewedAt()
        );
    }

    @Transactional(readOnly = true)
    public DoctorDtos.DoctorSettingsDto getSettings(String userId) {
        UserSettings settings = userSettingsRepository.findById(userId).orElseGet(UserSettings::new);
        return new DoctorDtos.DoctorSettingsDto(
                settings.isEmailNotifications(),
                settings.isNewRequestAlerts(),
                settings.isCancellationAlerts(),
                settings.getDefaultAppointmentDurationMinutes(),
                settings.isAutoAcceptReturningPatients()
        );
    }

    @Transactional
    public void updateSettings(String userId, DoctorDtos.DoctorSettingsDto request) {
        UserSettings settings = userSettingsRepository.findById(userId).orElseGet(() -> {
            UserSettings created = new UserSettings();
            created.setUserId(userId);
            return created;
        });
        settings.setEmailNotifications(request.emailNotifications());
        settings.setNewRequestAlerts(request.newRequestAlerts());
        settings.setCancellationAlerts(request.cancellationAlerts());
        settings.setDefaultAppointmentDurationMinutes(request.defaultAppointmentDurationMinutes());
        settings.setAutoAcceptReturningPatients(request.autoAcceptReturningPatients());
        userSettingsRepository.save(settings);
    }

    private DoctorProfile requireDoctorByUserId(String userId) {
        return doctorProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Doctor profile not found."));
    }

    private DoctorDtos.AuthorizedPatientSummaryDto toAuthorizedSummary(
            String doctorId,
            String patientId,
            ConsentRecord consent
    ) {
        PatientProfile patient = patientProfileRepository.findById(patientId).orElse(null);
        User user = patient != null ? userRepository.findById(patient.getUserId()).orElse(null) : null;
        Integer age = (patient != null && patient.getDateOfBirth() != null)
                ? Period.between(patient.getDateOfBirth(), LocalDate.now()).getYears()
                : null;
        Instant lastAppointment = appointmentRepository
                .findByDoctorIdAndPatientIdOrderByScheduledAtDesc(doctorId, patientId)
                .stream().findFirst().map(Appointment::getScheduledAt).orElse(null);
        List<String> scope = consent != null
                ? Arrays.stream(consent.getConsentScope().split(",")).map(String::trim).toList()
                : List.of("Active Appointment");

        return new DoctorDtos.AuthorizedPatientSummaryDto(
                patientId,
                user != null ? user.getFullName() : "Patient",
                age,
                patient != null ? patient.getGender() : null,
                patient != null ? patient.getBloodGroup() : null,
                lastAppointment,
                consent != null ? consent.getGrantedAt() : null,
                scope
        );
    }

    private DoctorDtos.ConsultationNoteDto toNoteDto(ConsultationNote note) {
        PatientProfile patient = patientProfileRepository.findById(note.getPatientId()).orElse(null);
        User patientUser = patient != null ? userRepository.findById(patient.getUserId()).orElse(null) : null;
        DoctorProfile doctor = doctorProfileRepository.findById(note.getDoctorId()).orElse(null);
        User doctorUser = doctor != null ? userRepository.findById(doctor.getUserId()).orElse(null) : null;

        return new DoctorDtos.ConsultationNoteDto(
                note.getId(),
                note.getAppointmentId(),
                note.getPatientId(),
                patientUser != null ? patientUser.getFullName() : null,
                note.getDoctorId(),
                doctorUser != null ? doctorUser.getFullName() : null,
                note.getSubjective(),
                note.getObjective(),
                note.getAssessment(),
                note.getPlan(),
                note.isFollowUpRecommended(),
                note.getFollowUpDate(),
                note.getCreatedAt(),
                note.getUpdatedAt()
        );
    }

    public static DoctorDtos.AvailabilityRuleDto toRuleDto(DoctorAvailability rule) {
        return new DoctorDtos.AvailabilityRuleDto(
                rule.getId(),
                rule.getDoctorId(),
                rule.getDayOfWeek(),
                rule.getStartTime(),
                rule.getEndTime(),
                rule.getSlotDurationMinutes(),
                rule.getConsultationMode(),
                rule.getHospitalId(),
                rule.isActive()
        );
    }

    public static DoctorDtos.AvailabilityExceptionDto toExceptionDto(DoctorAvailabilityException ex) {
        return new DoctorDtos.AvailabilityExceptionDto(
                ex.getId(),
                ex.getDoctorId(),
                ex.getExceptionDate(),
                ex.isAvailable(),
                ex.getReason(),
                ex.getCustomStartTime(),
                ex.getCustomEndTime()
        );
    }
}
