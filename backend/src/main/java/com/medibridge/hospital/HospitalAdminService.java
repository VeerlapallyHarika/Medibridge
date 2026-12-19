package com.medibridge.hospital;

import com.medibridge.appointment.Appointment;
import com.medibridge.appointment.AppointmentDtos;
import com.medibridge.appointment.AppointmentRepository;
import com.medibridge.appointment.AppointmentService;
import com.medibridge.appointment.AppointmentStatus;
import com.medibridge.audit.AuditService;
import com.medibridge.config.JsonHelper;
import com.medibridge.doctor.DoctorAvailabilityRepository;
import com.medibridge.doctor.DoctorDtos;
import com.medibridge.doctor.DoctorHospital;
import com.medibridge.doctor.DoctorHospitalRepository;
import com.medibridge.doctor.DoctorProfile;
import com.medibridge.doctor.DoctorProfileRepository;
import com.medibridge.doctor.DoctorService;
import com.medibridge.exception.BadRequestException;
import com.medibridge.exception.ResourceNotFoundException;
import com.medibridge.exception.UnauthorizedAccessException;
import com.medibridge.notification.NotificationService;
import com.medibridge.security.AuthenticatedUser;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.UserRole;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;

@Service
public class HospitalAdminService {

    private final HospitalRepository hospitalRepository;
    private final HospitalDepartmentRepository departmentRepository;
    private final HospitalSettingsRepository hospitalSettingsRepository;
    private final DoctorHospitalRepository doctorHospitalRepository;
    private final DoctorProfileRepository doctorProfileRepository;
    private final DoctorAvailabilityRepository availabilityRepository;
    private final AppointmentRepository appointmentRepository;
    private final AppointmentService appointmentService;
    private final PublicDirectoryService directoryService;
    private final UserRepository userRepository;
    private final NotificationService notificationService;
    private final AuditService auditService;
    private final JsonHelper jsonHelper;

    public HospitalAdminService(
            HospitalRepository hospitalRepository,
            HospitalDepartmentRepository departmentRepository,
            HospitalSettingsRepository hospitalSettingsRepository,
            DoctorHospitalRepository doctorHospitalRepository,
            DoctorProfileRepository doctorProfileRepository,
            DoctorAvailabilityRepository availabilityRepository,
            AppointmentRepository appointmentRepository,
            AppointmentService appointmentService,
            PublicDirectoryService directoryService,
            UserRepository userRepository,
            NotificationService notificationService,
            AuditService auditService,
            JsonHelper jsonHelper
    ) {
        this.hospitalRepository = hospitalRepository;
        this.departmentRepository = departmentRepository;
        this.hospitalSettingsRepository = hospitalSettingsRepository;
        this.doctorHospitalRepository = doctorHospitalRepository;
        this.doctorProfileRepository = doctorProfileRepository;
        this.availabilityRepository = availabilityRepository;
        this.appointmentRepository = appointmentRepository;
        this.appointmentService = appointmentService;
        this.directoryService = directoryService;
        this.userRepository = userRepository;
        this.notificationService = notificationService;
        this.auditService = auditService;
        this.jsonHelper = jsonHelper;
    }

    @Transactional(readOnly = true)
    public HospitalAdminDtos.HospitalDashboardData getDashboard(AuthenticatedUser admin) {
        String hospitalId = requireHospitalId(admin);
        Hospital hospital = hospitalRepository.findById(hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Assigned hospital not found."));

        Instant dayStart = LocalDate.now(ZoneOffset.UTC).atStartOfDay().toInstant(ZoneOffset.UTC);
        Instant dayEnd = dayStart.plusSeconds(86400);

        long deptCount = departmentRepository.countByHospitalId(hospitalId);
        long doctorCount = doctorHospitalRepository.countByHospitalIdAndActiveTrue(hospitalId);
        long todayCount = appointmentRepository.countByHospitalIdAndScheduledAtBetween(hospitalId, dayStart, dayEnd);
        long pendingCount = appointmentRepository.countByHospitalIdAndStatus(hospitalId, AppointmentStatus.REQUESTED);

        List<AppointmentDtos.AppointmentDto> recent = appointmentRepository
                .findByHospitalIdOrderByScheduledAtDesc(hospitalId)
                .stream()
                .limit(10)
                .map(appointmentService::toDto)
                .toList();

        return new HospitalAdminDtos.HospitalDashboardData(
                directoryService.toHospitalDto(hospital, true),
                deptCount,
                doctorCount,
                todayCount,
                pendingCount,
                recent
        );
    }

    @Transactional(readOnly = true)
    public HospitalDtos.HospitalDto getHospitalProfile(AuthenticatedUser admin) {
        String hospitalId = requireHospitalId(admin);
        Hospital hospital = hospitalRepository.findById(hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Assigned hospital not found."));
        return directoryService.toHospitalDto(hospital, true);
    }

    @Transactional
    public HospitalDtos.HospitalDto updateHospitalProfile(
            AuthenticatedUser admin,
            HospitalAdminDtos.UpdateHospitalProfileRequest request
    ) {
        String hospitalId = requireHospitalId(admin);
        Hospital hospital = hospitalRepository.findById(hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Assigned hospital not found."));

        if (request.name() != null && !request.name().isBlank()) hospital.setName(request.name().trim());
        if (request.type() != null && !request.type().isBlank()) hospital.setFacilityType(request.type().trim());
        if (request.addressLine() != null && !request.addressLine().isBlank()) hospital.setAddressLine(request.addressLine().trim());
        if (request.city() != null && !request.city().isBlank()) hospital.setCity(request.city().trim());
        if (request.state() != null && !request.state().isBlank()) hospital.setState(request.state().trim());
        if (request.postalCode() != null) hospital.setPostalCode(request.postalCode().trim());
        if (request.phone() != null && !request.phone().isBlank()) hospital.setPhone(request.phone().trim());
        if (request.email() != null) hospital.setEmail(request.email().trim());
        if (request.website() != null) hospital.setWebsite(request.website().trim());
        if (request.operatingHours() != null) hospital.setOperatingHours(request.operatingHours().trim());
        if (request.specialties() != null) hospital.setSpecialtiesJson(jsonHelper.toJson(request.specialties()));
        if (request.description() != null) hospital.setDescription(request.description().trim());
        if (request.emergencyAvailable() != null) hospital.setEmergencyAvailable(request.emergencyAvailable());
        if (request.telehealthSupported() != null) hospital.setTelehealthSupported(request.telehealthSupported());

        hospital = hospitalRepository.save(hospital);
        return directoryService.toHospitalDto(hospital, true);
    }

    @Transactional(readOnly = true)
    public List<HospitalDtos.HospitalDepartmentDto> getDepartments(AuthenticatedUser admin) {
        String hospitalId = requireHospitalId(admin);
        return departmentRepository.findByHospitalIdOrderByNameAsc(hospitalId).stream()
                .map(d -> new HospitalDtos.HospitalDepartmentDto(
                        d.getId(),
                        d.getHospitalId(),
                        d.getName(),
                        d.getDescription(),
                        d.getHeadDoctorName(),
                        null,
                        d.isActive()
                ))
                .toList();
    }

    @Transactional
    public HospitalDtos.HospitalDepartmentDto saveDepartment(
            AuthenticatedUser admin,
            String departmentId,
            HospitalAdminDtos.SaveDepartmentRequest request
    ) {
        String hospitalId = requireHospitalId(admin);
        HospitalDepartment dept;
        if (departmentId != null && !departmentId.isBlank()) {
            dept = departmentRepository.findByIdAndHospitalId(departmentId, hospitalId)
                    .orElseThrow(() -> new ResourceNotFoundException("Department not found in your hospital."));
        } else {
            dept = new HospitalDepartment();
            dept.setHospitalId(hospitalId);
        }
        dept.setName(request.name().trim());
        dept.setDescription(request.description());
        dept.setHeadDoctorName(request.headDoctorName());
        dept.setActive(request.active() == null || request.active());
        dept = departmentRepository.save(dept);

        return new HospitalDtos.HospitalDepartmentDto(
                dept.getId(),
                dept.getHospitalId(),
                dept.getName(),
                dept.getDescription(),
                dept.getHeadDoctorName(),
                null,
                dept.isActive()
        );
    }

    @Transactional
    public void deleteDepartment(AuthenticatedUser admin, String departmentId) {
        String hospitalId = requireHospitalId(admin);
        HospitalDepartment dept = departmentRepository.findByIdAndHospitalId(departmentId, hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Department not found in your hospital."));
        departmentRepository.delete(dept);
    }

    @Transactional(readOnly = true)
    public List<HospitalDtos.DoctorDto> getDoctors(AuthenticatedUser admin, String query, String departmentId) {
        String hospitalId = requireHospitalId(admin);
        List<DoctorHospital> affiliations = doctorHospitalRepository.findByHospitalIdAndActiveTrue(hospitalId);

        return affiliations.stream()
                .filter(a -> departmentId == null || departmentId.isBlank() || departmentId.equals(a.getDepartmentId()))
                .map(a -> doctorProfileRepository.findById(a.getDoctorId()).orElse(null))
                .filter(d -> d != null)
                .map(d -> directoryService.toDoctorDto(d, true))
                .filter(dto -> query == null || query.isBlank()
                        || dto.fullName().toLowerCase().contains(query.trim().toLowerCase())
                        || dto.specialty().toLowerCase().contains(query.trim().toLowerCase()))
                .toList();
    }

    @Transactional
    public void inviteDoctor(AuthenticatedUser admin, HospitalAdminDtos.InviteDoctorRequest request) {
        String hospitalId = requireHospitalId(admin);
        User existingUser = userRepository.findByEmailIgnoreCase(request.email().trim()).orElse(null);

        if (existingUser != null) {
            if (existingUser.getRole() != UserRole.DOCTOR) {
                throw new BadRequestException("The provided email belongs to a non-clinician account.");
            }
            DoctorProfile doc = doctorProfileRepository.findByUserId(existingUser.getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Doctor profile not found."));
            DoctorHospital link = doctorHospitalRepository
                    .findByDoctorIdAndHospitalId(doc.getId(), hospitalId)
                    .orElseGet(() -> {
                        DoctorHospital created = new DoctorHospital();
                        created.setDoctorId(doc.getId());
                        created.setHospitalId(hospitalId);
                        return created;
                    });
            link.setDepartmentId(request.departmentId());
            link.setActive(true);
            doctorHospitalRepository.save(link);

            notificationService.notify(
                    existingUser.getId(),
                    "Hospital Affiliation Updated",
                    "You have been linked to a hospital department on MediBridge AI.",
                    "VERIFICATION",
                    "/doctor/profile"
            );
        }

        auditService.recordEvent(
                admin.getUserId(),
                admin.getEmail(),
                admin.getRole().name(),
                "HOSPITAL_DOCTOR_INVITED",
                "HOSPITAL",
                hospitalId,
                "INFO",
                "SUCCESS",
                "Invited clinician " + request.email()
        );
    }

    @Transactional
    public HospitalDtos.DoctorDto updateDoctorAffiliation(
            AuthenticatedUser admin,
            String doctorId,
            HospitalAdminDtos.UpdateDoctorAffiliationRequest request
    ) {
        String hospitalId = requireHospitalId(admin);
        DoctorHospital link = doctorHospitalRepository.findByDoctorIdAndHospitalId(doctorId, hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Doctor is not affiliated with your hospital."));

        if (request.departmentId() != null) {
            departmentRepository.findByIdAndHospitalId(request.departmentId(), hospitalId)
                    .orElseThrow(() -> new ResourceNotFoundException("Department not found in your hospital."));
            link.setDepartmentId(request.departmentId());
        } else {
            link.setDepartmentId(null);
        }
        if (request.active() != null) {
            link.setActive(request.active());
        }
        doctorHospitalRepository.save(link);

        DoctorProfile doc = doctorProfileRepository.findById(doctorId)
                .orElseThrow(() -> new ResourceNotFoundException("Doctor profile not found."));
        return directoryService.toDoctorDto(doc, true);
    }

    @Transactional(readOnly = true)
    public List<DoctorDtos.AvailabilityRuleDto> getDoctorAvailability(AuthenticatedUser admin, String doctorId) {
        String hospitalId = requireHospitalId(admin);
        List<String> affiliatedDoctorIds = doctorHospitalRepository.findByHospitalIdAndActiveTrue(hospitalId)
                .stream()
                .map(DoctorHospital::getDoctorId)
                .toList();

        if (affiliatedDoctorIds.isEmpty()) {
            return List.of();
        }
        if (doctorId != null && !doctorId.isBlank()) {
            if (!affiliatedDoctorIds.contains(doctorId)) {
                throw new UnauthorizedAccessException("Doctor does not belong to your hospital.");
            }
            return availabilityRepository.findByDoctorIdAndActiveTrueOrderByDayOfWeekAscStartTimeAsc(doctorId)
                    .stream().map(DoctorService::toRuleDto).toList();
        }
        return availabilityRepository.findByDoctorIdInAndActiveTrue(affiliatedDoctorIds)
                .stream().map(DoctorService::toRuleDto).toList();
    }

    @Transactional(readOnly = true)
    public List<AppointmentDtos.AppointmentDto> getAppointments(
            AuthenticatedUser admin,
            String status,
            String departmentId,
            String doctorId
    ) {
        String hospitalId = requireHospitalId(admin);
        return appointmentRepository.findByHospitalIdOrderByScheduledAtDesc(hospitalId).stream()
                .filter(a -> status == null || status.isBlank() || a.getStatus().name().equalsIgnoreCase(status))
                .filter(a -> departmentId == null || departmentId.isBlank() || departmentId.equals(a.getDepartmentId()))
                .filter(a -> doctorId == null || doctorId.isBlank() || doctorId.equals(a.getDoctorId()))
                .map(appointmentService::toDto)
                .toList();
    }

    @Transactional
    public AppointmentDtos.AppointmentDto updateAppointmentStatus(
            AuthenticatedUser admin,
            String appointmentId,
            HospitalAdminDtos.HospitalAppointmentStatusRequest request
    ) {
        String hospitalId = requireHospitalId(admin);
        Appointment appointment = appointmentRepository.findById(appointmentId)
                .orElseThrow(() -> new ResourceNotFoundException("Appointment not found."));
        if (!hospitalId.equals(appointment.getHospitalId())) {
            throw new UnauthorizedAccessException("You cannot modify appointments outside your hospital.");
        }

        appointment.setStatus(AppointmentStatus.valueOf(request.status().toUpperCase()));
        if (request.reason() != null) {
            appointment.setCancellationReason(request.reason());
        }
        appointment = appointmentRepository.save(appointment);
        return appointmentService.toDto(appointment);
    }

    @Transactional(readOnly = true)
    public HospitalAdminDtos.HospitalSettingsDto getSettings(AuthenticatedUser admin) {
        String hospitalId = requireHospitalId(admin);
        HospitalSettings settings = hospitalSettingsRepository.findById(hospitalId)
                .orElseGet(HospitalSettings::new);
        return new HospitalAdminDtos.HospitalSettingsDto(
                settings.isAutoConfirmAppointments(),
                settings.isAllowTelehealth(),
                settings.getDefaultSlotDurationMinutes(),
                settings.getCancellationWindowHours(),
                settings.isNotifyOnNewAppointmentRequest()
        );
    }

    @Transactional
    public HospitalAdminDtos.HospitalSettingsDto updateSettings(
            AuthenticatedUser admin,
            HospitalAdminDtos.HospitalSettingsDto request
    ) {
        String hospitalId = requireHospitalId(admin);
        HospitalSettings settings = hospitalSettingsRepository.findById(hospitalId).orElseGet(() -> {
            HospitalSettings created = new HospitalSettings();
            created.setHospitalId(hospitalId);
            return created;
        });
        settings.setAutoConfirmAppointments(request.autoConfirmAppointments());
        settings.setAllowTelehealth(request.allowTelehealth());
        settings.setDefaultSlotDurationMinutes(request.defaultSlotDurationMinutes());
        settings.setCancellationWindowHours(request.cancellationWindowHours());
        settings.setNotifyOnNewAppointmentRequest(request.notifyOnNewAppointmentRequest());
        hospitalSettingsRepository.save(settings);
        return getSettings(admin);
    }

    private String requireHospitalId(AuthenticatedUser admin) {
        if (admin.getHospitalId() == null || admin.getHospitalId().isBlank()) {
            throw new UnauthorizedAccessException("Hospital administrator is not assigned to any hospital.");
        }
        return admin.getHospitalId();
    }
}
