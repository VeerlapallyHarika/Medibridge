package com.medibridge.appointment;

import com.medibridge.audit.AuditService;
import com.medibridge.config.JsonHelper;
import com.medibridge.consent.ConsentService;
import com.medibridge.doctor.DoctorAvailability;
import com.medibridge.doctor.DoctorAvailabilityException;
import com.medibridge.doctor.DoctorAvailabilityExceptionRepository;
import com.medibridge.doctor.DoctorAvailabilityRepository;
import com.medibridge.doctor.DoctorHospital;
import com.medibridge.doctor.DoctorHospitalRepository;
import com.medibridge.doctor.DoctorProfile;
import com.medibridge.doctor.DoctorProfileRepository;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ConflictException;
import com.medibridge.exception.ResourceNotFoundException;
import com.medibridge.hospital.Hospital;
import com.medibridge.hospital.HospitalDepartment;
import com.medibridge.hospital.HospitalDepartmentRepository;
import com.medibridge.hospital.HospitalRepository;
import com.medibridge.hospital.HospitalSettings;
import com.medibridge.hospital.HospitalSettingsRepository;
import com.medibridge.notification.NotificationService;
import com.medibridge.patient.PatientProfile;
import com.medibridge.patient.PatientProfileRepository;
import com.medibridge.report.MedicalReport;
import com.medibridge.report.MedicalReportRepository;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.UserRole;
import com.medibridge.user.UserSettings;
import com.medibridge.user.UserSettingsRepository;
import com.medibridge.user.VerificationStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

@Service
public class AppointmentService {

    public static final String REQUEST_TYPE_SLOT_BOOKING = "SLOT_BOOKING";
    public static final String REQUEST_TYPE_DIRECTORY_REQUEST = "DIRECTORY_REQUEST";

    private final AppointmentRepository appointmentRepository;
    private final PatientProfileRepository patientProfileRepository;
    private final DoctorProfileRepository doctorProfileRepository;
    private final DoctorHospitalRepository doctorHospitalRepository;
    private final DoctorAvailabilityRepository doctorAvailabilityRepository;
    private final DoctorAvailabilityExceptionRepository doctorAvailabilityExceptionRepository;
    private final HospitalRepository hospitalRepository;
    private final HospitalDepartmentRepository departmentRepository;
    private final HospitalSettingsRepository hospitalSettingsRepository;
    private final UserRepository userRepository;
    private final UserSettingsRepository userSettingsRepository;
    private final MedicalReportRepository medicalReportRepository;
    private final ConsentService consentService;
    private final NotificationService notificationService;
    private final AuditService auditService;
    private final JsonHelper jsonHelper;

    public AppointmentService(
            AppointmentRepository appointmentRepository,
            PatientProfileRepository patientProfileRepository,
            DoctorProfileRepository doctorProfileRepository,
            DoctorHospitalRepository doctorHospitalRepository,
            DoctorAvailabilityRepository doctorAvailabilityRepository,
            DoctorAvailabilityExceptionRepository doctorAvailabilityExceptionRepository,
            HospitalRepository hospitalRepository,
            HospitalDepartmentRepository departmentRepository,
            HospitalSettingsRepository hospitalSettingsRepository,
            UserRepository userRepository,
            UserSettingsRepository userSettingsRepository,
            MedicalReportRepository medicalReportRepository,
            ConsentService consentService,
            NotificationService notificationService,
            AuditService auditService,
            JsonHelper jsonHelper
    ) {
        this.appointmentRepository = appointmentRepository;
        this.patientProfileRepository = patientProfileRepository;
        this.doctorProfileRepository = doctorProfileRepository;
        this.doctorHospitalRepository = doctorHospitalRepository;
        this.doctorAvailabilityRepository = doctorAvailabilityRepository;
        this.doctorAvailabilityExceptionRepository = doctorAvailabilityExceptionRepository;
        this.hospitalRepository = hospitalRepository;
        this.departmentRepository = departmentRepository;
        this.hospitalSettingsRepository = hospitalSettingsRepository;
        this.userRepository = userRepository;
        this.userSettingsRepository = userSettingsRepository;
        this.medicalReportRepository = medicalReportRepository;
        this.consentService = consentService;
        this.notificationService = notificationService;
        this.auditService = auditService;
        this.jsonHelper = jsonHelper;
    }

    @Transactional
    public AppointmentDtos.AppointmentDto bookAppointment(String userId, AppointmentDtos.CreateAppointmentRequest request) {
        PatientProfile patient = patientProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient profile not found."));
        DoctorProfile doctor = doctorProfileRepository.findById(request.doctorId())
                .orElseThrow(() -> new ResourceNotFoundException("Selected doctor was not found."));

        ConsultationMode mode = parseMode(request.mode());
        String contactNumber = normalizeContactNumber(request.patientContactNumber());

        DoctorHospital affiliation = resolveAffiliation(doctor, request.hospitalId());
        String resolvedHospitalId = affiliation != null ? affiliation.getHospitalId() : trimToNull(request.hospitalId());
        if (resolvedHospitalId != null && !hospitalRepository.existsById(resolvedHospitalId)) {
            throw new ResourceNotFoundException("Selected hospital was not found.");
        }
        if (request.hospitalId() != null && !request.hospitalId().isBlank() && affiliation == null) {
            // If hospital was specified but doctor is not affiliated with it, reject.
            // (affiliation lookup above already tried to match; null means no match)
            throw new BadRequestException("The selected doctor is not associated with the selected hospital.");
        }

        boolean bookableSlotFlow = isBookableDoctor(doctor);
        if (!bookableSlotFlow && contactNumber == null) {
            throw new BadRequestException("A valid patient contact number is required for appointment requests.");
        }
        Instant scheduledInstant;
        AppointmentStatus status;
        String requestType;
        String preferredTimeNote = trimToNull(request.preferredTimeNote());

        if (bookableSlotFlow) {
            // Existing registered+verified+real-availability slot booking flow.
            scheduledInstant = parseScheduledAt(request.scheduledAt(), request.preferredDate(), request.preferredTime());
            if (scheduledInstant.isBefore(Instant.now().minusSeconds(60))) {
                throw new BadRequestException("Appointment time must be in the future.");
            }
            assertSlotIsAvailable(doctor, scheduledInstant, mode);
            assertNoDoubleBooking(doctor.getId(), scheduledInstant);

            boolean autoConfirm = false;
            if (resolvedHospitalId != null) {
                autoConfirm = hospitalSettingsRepository.findById(resolvedHospitalId)
                        .map(HospitalSettings::isAutoConfirmAppointments)
                        .orElse(false);
            }
            status = autoConfirm ? AppointmentStatus.CONFIRMED : AppointmentStatus.REQUESTED;
            requestType = REQUEST_TYPE_SLOT_BOOKING;
        } else {
            // Directory-only / not-yet-bookable-on-MediBridge request workflow.
            // No fabricated slots, no auto-confirm.
            scheduledInstant = parseScheduledAt(request.scheduledAt(), request.preferredDate(), request.preferredTime());
            validatePreferredDateNotPast(request.preferredDate(), scheduledInstant);
            status = AppointmentStatus.PENDING_HOSPITAL_CONFIRMATION;
            requestType = REQUEST_TYPE_DIRECTORY_REQUEST;
            // Do not enforce real MediBridge slot availability for directory-only doctors.
        }

        List<String> validReportIds = resolveReportIds(patient.getId(), request.attachedReportIds());
        int duration = (doctor.getUserId() != null)
                ? userSettingsRepository.findById(doctor.getUserId()).map(UserSettings::getDefaultAppointmentDurationMinutes).orElse(30)
                : 30;

        Appointment appointment = new Appointment();
        appointment.setReferenceCode("MB-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
        appointment.setPatientId(patient.getId());
        appointment.setDoctorId(doctor.getId());
        appointment.setHospitalId(resolvedHospitalId);
        appointment.setDepartmentId(affiliation != null ? affiliation.getDepartmentId() : null);
        appointment.setScheduledAt(scheduledInstant);
        appointment.setDurationMinutes(duration);
        appointment.setMode(mode);
        appointment.setStatus(status);
        appointment.setReasonForVisit(request.reasonForVisit().trim());
        appointment.setSymptomsSummary(trimToNull(request.symptomsSummary()));
        appointment.setAttachedReportIdsJson(jsonHelper.toJson(validReportIds));
        appointment.setNotesForDoctor(trimToNull(request.notesForDoctor()));
        appointment.setPatientContactNumber(contactNumber);
        appointment.setPreferredTimeNote(preferredTimeNote);
        appointment.setRequestType(requestType);
        appointment = appointmentRepository.save(appointment);

        // Consent is only meaningful for registered doctors who can access records; keep safe.
        if (doctor.getUserId() != null) {
            consentService.grantAppointmentConsent(patient.getId(), doctor.getId(), appointment.getId(), validReportIds);
            notificationService.notify(
                    doctor.getUserId(),
                    "New Appointment Request",
                    "A patient requested a " + mode.name().toLowerCase().replace('_', ' ')
                            + " consultation (" + appointment.getReferenceCode() + ").",
                    "APPOINTMENT",
                    "/doctor/requests"
            );
        }

        notificationService.notify(
                userId,
                status == AppointmentStatus.PENDING_HOSPITAL_CONFIRMATION ? "Appointment Request Submitted" : "Appointment " + (status == AppointmentStatus.CONFIRMED ? "Confirmed" : "Requested"),
                "Reference " + appointment.getReferenceCode() + (status == AppointmentStatus.PENDING_HOSPITAL_CONFIRMATION
                        ? " was submitted and is pending hospital confirmation."
                        : " has been recorded."),
                "APPOINTMENT",
                "/patient/appointments/confirmation/" + appointment.getId()
        );

        auditService.recordEvent(
                userId,
                userRepository.findById(userId).map(User::getEmail).orElse("patient"),
                UserRole.PATIENT.name(),
                "APPOINTMENT_REQUESTED",
                "APPOINTMENT",
                appointment.getId(),
                "INFO",
                "SUCCESS",
                "Appointment request created for doctor " + doctor.getId() + " status=" + status.name()
        );

        return toDto(appointment);
    }

    @Transactional(readOnly = true)
    public List<AppointmentDtos.AppointmentDto> getPatientAppointments(String userId, String scope, String status) {
        PatientProfile patient = patientProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient profile not found."));
        Instant now = Instant.now();

        return appointmentRepository.findByPatientIdOrderByScheduledAtDesc(patient.getId()).stream()
                .filter(a -> status == null || status.isBlank() || a.getStatus().name().equalsIgnoreCase(status))
                .filter(a -> matchesScope(a, scope, now))
                .map(this::toDto)
                .toList();
    }

    @Transactional(readOnly = true)
    public AppointmentDtos.AppointmentDto getPatientAppointment(String userId, String appointmentId) {
        PatientProfile patient = patientProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient profile not found."));
        Appointment appointment = appointmentRepository.findByIdAndPatientId(appointmentId, patient.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Appointment not found."));
        return toDto(appointment);
    }

    @Transactional
    public AppointmentDtos.AppointmentDto cancelPatientAppointment(String userId, String appointmentId, String reason) {
        PatientProfile patient = patientProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient profile not found."));
        Appointment appointment = appointmentRepository.findByIdAndPatientId(appointmentId, patient.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Appointment not found."));

        if (appointment.getStatus() == AppointmentStatus.COMPLETED
                || appointment.getStatus() == AppointmentStatus.CANCELLED
                || appointment.getStatus() == AppointmentStatus.REJECTED
                || appointment.getStatus() == AppointmentStatus.DECLINED) {
            throw new BadRequestException("This appointment can no longer be cancelled.");
        }

        appointment.setStatus(AppointmentStatus.CANCELLED);
        appointment.setCancellationReason(reason.trim());
        Appointment saved = appointmentRepository.save(appointment);

        doctorProfileRepository.findById(saved.getDoctorId()).ifPresent(doc -> {
            if (doc.getUserId() != null) {
                notificationService.notify(
                        doc.getUserId(),
                        "Appointment Cancelled",
                        "Appointment " + saved.getReferenceCode() + " was cancelled by the patient.",
                        "APPOINTMENT",
                        "/doctor/appointments"
                );
            }
        });

        return toDto(saved);
    }

    @Transactional
    public AppointmentDtos.AppointmentDto reschedulePatientAppointment(String userId, String appointmentId, String newScheduledAt) {
        PatientProfile patient = patientProfileRepository.findByUserId(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Patient profile not found."));
        Appointment appointment = appointmentRepository.findByIdAndPatientId(appointmentId, patient.getId())
                .orElseThrow(() -> new ResourceNotFoundException("Appointment not found."));

        if (appointment.getStatus() == AppointmentStatus.COMPLETED
                || appointment.getStatus() == AppointmentStatus.CANCELLED
                || appointment.getStatus() == AppointmentStatus.REJECTED
                || appointment.getStatus() == AppointmentStatus.DECLINED) {
            throw new BadRequestException("This appointment can no longer be rescheduled.");
        }

        Instant nextTime = parseFlexibleTimestamp(newScheduledAt);
        if (nextTime.isBefore(Instant.now())) {
            throw new BadRequestException("Rescheduled time must be in the future.");
        }

        appointment.setScheduledAt(nextTime);
        appointment.setStatus(AppointmentStatus.RESCHEDULED);
        Appointment saved = appointmentRepository.save(appointment);

        doctorProfileRepository.findById(saved.getDoctorId()).ifPresent(doc -> {
            if (doc.getUserId() != null) {
                notificationService.notify(
                        doc.getUserId(),
                        "Appointment Rescheduled",
                        "Appointment " + saved.getReferenceCode() + " was rescheduled by the patient.",
                        "APPOINTMENT",
                        "/doctor/appointments"
                );
            }
        });

        return toDto(saved);
    }

    public AppointmentDtos.AppointmentDto toDto(Appointment appointment) {
        PatientProfile patient = patientProfileRepository.findById(appointment.getPatientId()).orElse(null);
        User patientUser = patient != null ? userRepository.findById(patient.getUserId()).orElse(null) : null;

        DoctorProfile doctor = doctorProfileRepository.findById(appointment.getDoctorId()).orElse(null);
        User doctorUser = (doctor != null && doctor.getUserId() != null)
                ? userRepository.findById(doctor.getUserId()).orElse(null)
                : null;

        String doctorName = doctorUser != null ? doctorUser.getFullName()
                : (doctor != null && doctor.getDisplayName() != null && !doctor.getDisplayName().isBlank() ? doctor.getDisplayName() : "Clinician");

        String hospitalName = appointment.getHospitalId() != null
                ? hospitalRepository.findById(appointment.getHospitalId()).map(Hospital::getName).orElse(null)
                : null;
        String departmentName = appointment.getDepartmentId() != null
                ? departmentRepository.findById(appointment.getDepartmentId()).map(HospitalDepartment::getName).orElse(null)
                : null;

        return new AppointmentDtos.AppointmentDto(
                appointment.getId(),
                appointment.getReferenceCode(),
                appointment.getPatientId(),
                patientUser != null ? patientUser.getFullName() : "Patient",
                appointment.getPatientContactNumber(),
                appointment.getDoctorId(),
                doctorName,
                doctor != null ? doctor.getSpecialty() : null,
                appointment.getHospitalId(),
                hospitalName,
                departmentName,
                appointment.getScheduledAt(),
                appointment.getPreferredTimeNote(),
                appointment.getRequestType(),
                appointment.getDurationMinutes(),
                appointment.getMode(),
                appointment.getStatus(),
                appointment.getReasonForVisit(),
                appointment.getSymptomsSummary(),
                jsonHelper.toStringList(appointment.getAttachedReportIdsJson()),
                appointment.getNotesForDoctor(),
                appointment.getCancellationReason(),
                appointment.getCreatedAt(),
                appointment.getUpdatedAt()
        );
    }

    private boolean matchesScope(Appointment a, String scope, Instant now) {
        if (scope == null || scope.isBlank() || "ALL".equalsIgnoreCase(scope)) {
            return true;
        }
        return switch (scope.toUpperCase()) {
            case "UPCOMING" -> (a.getStatus() == AppointmentStatus.REQUESTED
                    || a.getStatus() == AppointmentStatus.PENDING_HOSPITAL_CONFIRMATION
                    || a.getStatus() == AppointmentStatus.CONFIRMED
                    || a.getStatus() == AppointmentStatus.RESCHEDULED)
                    && !a.getScheduledAt().isBefore(now.minusSeconds(3600));
            case "PAST" -> a.getStatus() == AppointmentStatus.COMPLETED
                    || a.getStatus() == AppointmentStatus.NO_SHOW
                    || (a.getScheduledAt().isBefore(now)
                        && a.getStatus() != AppointmentStatus.CANCELLED
                        && a.getStatus() != AppointmentStatus.DECLINED
                        && a.getStatus() != AppointmentStatus.REJECTED);
            case "CANCELLED" -> a.getStatus() == AppointmentStatus.CANCELLED
                    || a.getStatus() == AppointmentStatus.DECLINED
                    || a.getStatus() == AppointmentStatus.REJECTED;
            default -> true;
        };
    }

    private DoctorHospital resolveAffiliation(DoctorProfile doctor, String requestedHospitalId) {
        List<DoctorHospital> affiliations = doctorHospitalRepository.findByDoctorIdAndActiveTrue(doctor.getId());
        if (requestedHospitalId != null && !requestedHospitalId.isBlank()) {
            return affiliations.stream()
                    .filter(a -> requestedHospitalId.equals(a.getHospitalId()))
                    .findFirst()
                    .orElse(null);
        }
        return affiliations.stream().filter(DoctorHospital::isPrimary).findFirst()
                .or(() -> affiliations.stream().findFirst())
                .orElse(null);
    }

    private boolean isBookableDoctor(DoctorProfile doctor) {
        if (doctor == null) return false;
        if (doctor.getUserId() == null || !doctor.isRegistered()) return false;
        if (doctor.getVerificationStatus() != VerificationStatus.VERIFIED) return false;
        if (!doctor.isAcceptingNewPatients()) return false;
        if (!doctor.isBookableOnMediBridge()) return false;
        User user = userRepository.findById(doctor.getUserId()).orElse(null);
        if (user == null || user.getAccountStatus() == com.medibridge.user.UserStatus.SUSPENDED) return false;
        return !doctorAvailabilityRepository.findByDoctorIdAndActiveTrueOrderByDayOfWeekAscStartTimeAsc(doctor.getId()).isEmpty();
    }

    private void assertNoDoubleBooking(String doctorId, Instant scheduledInstant) {
        List<Appointment> overlapping = appointmentRepository.findByDoctorIdAndScheduledAtBetweenAndStatusNotIn(
                doctorId,
                scheduledInstant.minus(1, ChronoUnit.MINUTES),
                scheduledInstant.plus(1, ChronoUnit.MINUTES),
                List.of(AppointmentStatus.CANCELLED, AppointmentStatus.DECLINED, AppointmentStatus.REJECTED)
        );
        if (!overlapping.isEmpty()) {
            throw new ConflictException("This consultation slot is no longer available.");
        }
    }

    private List<String> resolveReportIds(String patientId, List<String> requested) {
        if (requested == null || requested.isEmpty()) return List.of();
        return medicalReportRepository.findByIdInAndPatientId(requested, patientId)
                .stream().map(MedicalReport::getId).toList();
    }

    private void assertSlotIsAvailable(DoctorProfile doctor, Instant scheduledInstant, ConsultationMode mode) {
        LocalDate date = LocalDate.ofInstant(scheduledInstant, ZoneOffset.UTC);
        LocalTime requestedTime = LocalTime.ofInstant(scheduledInstant, ZoneOffset.UTC);
        String day = date.getDayOfWeek().name();

        java.util.Optional<DoctorAvailabilityException> exception = doctorAvailabilityExceptionRepository
                .findByDoctorIdAndExceptionDate(doctor.getId(), date).stream().findFirst();
        if (exception.isPresent() && !exception.get().isAvailable()) {
            throw new BadRequestException("The selected clinician is not available on this date.");
        }

        List<DoctorAvailability> rules = doctorAvailabilityRepository
                .findByDoctorIdAndActiveTrueOrderByDayOfWeekAscStartTimeAsc(doctor.getId())
                .stream()
                .filter(r -> r.getDayOfWeek().equalsIgnoreCase(day))
                .filter(r -> r.getConsultationMode().equalsIgnoreCase(mode.name()) || "BOTH".equalsIgnoreCase(r.getConsultationMode()))
                .toList();

        if (rules.isEmpty()) {
            throw new BadRequestException("This clinician has no configured availability for the selected time. Please choose a real available slot.");
        }

        boolean matches = false;
        for (DoctorAvailability rule : rules) {
            LocalTime start = exception.filter(DoctorAvailabilityException::isAvailable)
                    .map(DoctorAvailabilityException::getCustomStartTime)
                    .filter(v -> v != null && !v.isBlank())
                    .map(LocalTime::parse)
                    .orElseGet(() -> LocalTime.parse(rule.getStartTime()));
            LocalTime end = exception.filter(DoctorAvailabilityException::isAvailable)
                    .map(DoctorAvailabilityException::getCustomEndTime)
                    .filter(v -> v != null && !v.isBlank())
                    .map(LocalTime::parse)
                    .orElseGet(() -> LocalTime.parse(rule.getEndTime()));
            if (start == null || end == null) continue;
            LocalTime cursor = start;
            while (!cursor.plusMinutes(rule.getSlotDurationMinutes()).isAfter(end)) {
                if (cursor.equals(requestedTime)) {
                    matches = true;
                    break;
                }
                cursor = cursor.plusMinutes(rule.getSlotDurationMinutes());
            }
            if (matches) break;
        }

        if (!matches) {
            throw new BadRequestException("The selected time is not within the clinician's real available slots. Please choose an available slot.");
        }
    }

    private Instant parseScheduledAt(String scheduledAt, String preferredDate, String preferredTime) {
        String raw = trimToNull(scheduledAt);
        if (raw != null) {
            return parseFlexibleTimestamp(raw);
        }
        String date = trimToNull(preferredDate);
        if (date == null) {
            throw new BadRequestException("Preferred date is required.");
        }
        String time = trimToNull(preferredTime);
        LocalTime localTime = (time != null) ? parseLocalTime(time) : LocalTime.of(9, 0);
        try {
            return LocalDate.parse(date).atTime(localTime).toInstant(ZoneOffset.UTC);
        } catch (Exception ex) {
            throw new BadRequestException("Invalid preferred date/time.");
        }
    }

    private void validatePreferredDateNotPast(String preferredDate, Instant scheduledInstant) {
        if (scheduledInstant.isBefore(Instant.now().minus(1, ChronoUnit.DAYS))) {
            throw new BadRequestException("Preferred appointment date/time must not be in the past.");
        }
        if (preferredDate != null && !preferredDate.isBlank()) {
            try {
                LocalDate d = LocalDate.parse(preferredDate.trim());
                if (d.isBefore(LocalDate.now(ZoneOffset.UTC))) {
                    throw new BadRequestException("Preferred appointment date must not be in the past.");
                }
            } catch (DateTimeParseException ignored) {
                throw new BadRequestException("Invalid preferred date format.");
            }
        }
    }

    private LocalTime parseLocalTime(String value) {
        try {
            return LocalTime.parse(value.trim());
        } catch (DateTimeParseException ex) {
            // Accept "10:00 AM" style? keep simple - reject unclear
            throw new BadRequestException("Invalid preferred time format. Use HH:mm.");
        }
    }

    private Instant parseFlexibleTimestamp(String raw) {
        try {
            return Instant.parse(raw);
        } catch (DateTimeParseException ignored) {
            try {
                return LocalDateTime.parse(raw).toInstant(ZoneOffset.UTC);
            } catch (DateTimeParseException ex) {
                throw new BadRequestException("Invalid date/time format: " + raw);
            }
        }
    }

    private ConsultationMode parseMode(String raw) {
        try {
            return ConsultationMode.valueOf(raw.trim().toUpperCase());
        } catch (Exception ex) {
            throw new BadRequestException("Invalid consultation mode.");
        }
    }

    private String normalizeContactNumber(String raw) {
        String value = trimToNull(raw);
        if (value == null) return null;
        String cleaned = value.replaceAll("[\\s()-]", "");
        if (!cleaned.matches("^\\+?[0-9]{7,15}$")) {
            throw new BadRequestException("Enter a valid patient contact number.");
        }
        return value.trim();
    }

    private String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }
}
