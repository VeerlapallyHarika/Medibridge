package com.medibridge.hospital;

import com.medibridge.appointment.Appointment;
import com.medibridge.appointment.AppointmentRepository;
import com.medibridge.appointment.AppointmentStatus;
import com.medibridge.common.PaginatedResponse;
import com.medibridge.config.JsonHelper;
import com.medibridge.doctor.DoctorAvailability;
import com.medibridge.doctor.DoctorAvailabilityException;
import com.medibridge.doctor.DoctorAvailabilityExceptionRepository;
import com.medibridge.doctor.DoctorAvailabilityRepository;
import com.medibridge.doctor.DoctorHospital;
import com.medibridge.doctor.DoctorHospitalRepository;
import com.medibridge.doctor.DoctorProfile;
import com.medibridge.doctor.DoctorProfileRepository;
import com.medibridge.exception.ResourceNotFoundException;
import com.medibridge.user.PlatformSettings;
import com.medibridge.user.PlatformSettingsRepository;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.VerificationStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

@Service
public class PublicDirectoryService {

    private final HospitalRepository hospitalRepository;
    private final HospitalDepartmentRepository departmentRepository;
    private final DoctorProfileRepository doctorProfileRepository;
    private final DoctorHospitalRepository doctorHospitalRepository;
    private final DoctorAvailabilityRepository availabilityRepository;
    private final DoctorAvailabilityExceptionRepository availabilityExceptionRepository;
    private final AppointmentRepository appointmentRepository;
    private final UserRepository userRepository;
    private final ContactInquiryRepository contactInquiryRepository;
    private final PlatformSettingsRepository platformSettingsRepository;
    private final JsonHelper jsonHelper;

    public PublicDirectoryService(
            HospitalRepository hospitalRepository,
            HospitalDepartmentRepository departmentRepository,
            DoctorProfileRepository doctorProfileRepository,
            DoctorHospitalRepository doctorHospitalRepository,
            DoctorAvailabilityRepository availabilityRepository,
            DoctorAvailabilityExceptionRepository availabilityExceptionRepository,
            AppointmentRepository appointmentRepository,
            UserRepository userRepository,
            ContactInquiryRepository contactInquiryRepository,
            PlatformSettingsRepository platformSettingsRepository,
            JsonHelper jsonHelper
    ) {
        this.hospitalRepository = hospitalRepository;
        this.departmentRepository = departmentRepository;
        this.doctorProfileRepository = doctorProfileRepository;
        this.doctorHospitalRepository = doctorHospitalRepository;
        this.availabilityRepository = availabilityRepository;
        this.availabilityExceptionRepository = availabilityExceptionRepository;
        this.appointmentRepository = appointmentRepository;
        this.userRepository = userRepository;
        this.contactInquiryRepository = contactInquiryRepository;
        this.platformSettingsRepository = platformSettingsRepository;
        this.jsonHelper = jsonHelper;
    }

    @Transactional(readOnly = true)
    public PaginatedResponse<HospitalDtos.HospitalDto> searchHospitals(
            String query,
            String city,
            String specialty,
            String type,
            Boolean emergencyAvailable,
            Boolean verifiedOnly,
            int page,
            int pageSize
    ) {
        boolean onlyVerified = Boolean.TRUE.equals(verifiedOnly) || platformSettings().isRequireHospitalVerificationBeforeListing();
        Page<Hospital> hospitals = hospitalRepository.searchPublicHospitals(
                normalize(query),
                normalize(city),
                normalize(specialty),
                normalizeUpper(type),
                emergencyAvailable,
                onlyVerified,
                PageRequest.of(Math.max(page - 1, 0), Math.max(pageSize, 1))
        );

        List<HospitalDtos.HospitalDto> items = hospitals.getContent().stream()
                .map(h -> toHospitalDto(h, includeDepartments(h.getId())))
                .toList();

        return new PaginatedResponse<>(items, hospitals.getTotalElements(), hospitals.getTotalPages(), page, pageSize);
    }

    @Transactional(readOnly = true)
    public HospitalDtos.HospitalDto getHospitalById(String hospitalId) {
        Hospital hospital = hospitalRepository.findById(hospitalId)
                .orElseThrow(() -> new ResourceNotFoundException("Hospital not found."));
        if (platformSettings().isRequireHospitalVerificationBeforeListing()
                && hospital.getVerificationStatus() != VerificationStatus.VERIFIED
                && !"SOURCE_LISTED".equals(hospital.getListingStatus())) {
            throw new ResourceNotFoundException("Hospital not found.");
        }
        return toHospitalDto(hospital, includeDepartments(hospitalId));
    }

    @Transactional(readOnly = true)
    public PaginatedResponse<HospitalDtos.DoctorDto> searchDoctors(
            String query,
            String specialty,
            String city,
            String hospitalId,
            String mode,
            Boolean acceptingNew,
            int page,
            int pageSize
    ) {
        boolean requireVerified = platformSettings().isRequireDoctorVerificationBeforeBooking();
        Page<DoctorProfile> doctors = doctorProfileRepository.searchPublicDoctors(
                normalize(query),
                normalize(specialty),
                normalize(city),
                normalize(hospitalId),
                normalizeUpper(mode),
                acceptingNew,
                requireVerified,
                PageRequest.of(Math.max(page - 1, 0), Math.max(pageSize, 1))
        );

        List<HospitalDtos.DoctorDto> items = doctors.getContent().stream()
                .map(d -> toDoctorDto(d, false))
                .toList();

        return new PaginatedResponse<>(items, doctors.getTotalElements(), doctors.getTotalPages(), page, pageSize);
    }

    @Transactional(readOnly = true)
    public HospitalDtos.DoctorDto getDoctorById(String doctorId) {
        DoctorProfile doctor = doctorProfileRepository.findById(doctorId)
                .orElseThrow(() -> new ResourceNotFoundException("Doctor profile not found."));
        if (platformSettings().isRequireDoctorVerificationBeforeBooking()
                && doctor.getVerificationStatus() != VerificationStatus.VERIFIED
                && !DoctorProfile.LISTING_DIRECTORY.equals(doctor.getListingType())) {
            throw new ResourceNotFoundException("Doctor profile not found.");
        }
        return toDoctorDto(doctor, true);
    }

    @Transactional(readOnly = true)
    public List<HospitalDtos.TimeSlotOptionDto> getAvailableSlots(String doctorId, LocalDate date, String modeFilter) {
        DoctorProfile doctor = doctorProfileRepository.findById(doctorId)
                .orElseThrow(() -> new ResourceNotFoundException("Doctor profile not found."));
        if (!isBookableDoctor(doctor)) {
            return List.of();
        }

        String day = date.getDayOfWeek().name();
        List<DoctorAvailability> rules = availabilityRepository.findByDoctorIdAndActiveTrueOrderByDayOfWeekAscStartTimeAsc(doctorId)
                .stream()
                .filter(r -> r.getDayOfWeek().equalsIgnoreCase(day))
                .filter(r -> modeFilter == null || modeFilter.isBlank()
                        || r.getConsultationMode().equalsIgnoreCase(modeFilter)
                        || "BOTH".equalsIgnoreCase(r.getConsultationMode()))
                .toList();

        Optional<DoctorAvailabilityException> exception = availabilityExceptionRepository
                .findByDoctorIdAndExceptionDate(doctorId, date).stream().findFirst();

        if (exception.isPresent() && !exception.get().isAvailable()) {
            return List.of();
        }

        Instant dayStart = date.atStartOfDay().toInstant(java.time.ZoneOffset.UTC);
        Instant dayEnd = date.plusDays(1).atStartOfDay().toInstant(java.time.ZoneOffset.UTC);
        List<Appointment> booked = appointmentRepository.findByDoctorIdAndScheduledAtBetweenAndStatusNotIn(
                doctorId,
                dayStart,
                dayEnd,
                List.of(AppointmentStatus.CANCELLED, AppointmentStatus.DECLINED)
        );

        List<HospitalDtos.TimeSlotOptionDto> slots = new ArrayList<>();
        for (DoctorAvailability rule : rules) {
            LocalTime start = exception
                    .filter(DoctorAvailabilityException::isAvailable)
                    .map(DoctorAvailabilityException::getCustomStartTime)
                    .filter(v -> v != null && !v.isBlank())
                    .map(LocalTime::parse)
                    .orElseGet(() -> LocalTime.parse(rule.getStartTime()));
            LocalTime end = exception
                    .filter(DoctorAvailabilityException::isAvailable)
                    .map(DoctorAvailabilityException::getCustomEndTime)
                    .filter(v -> v != null && !v.isBlank())
                    .map(LocalTime::parse)
                    .orElseGet(() -> LocalTime.parse(rule.getEndTime()));
            if (start == null || end == null) {
                continue;
            }

            LocalTime cursor = start;
            while (!cursor.plusMinutes(rule.getSlotDurationMinutes()).isAfter(end)) {
                LocalTime slotEnd = cursor.plusMinutes(rule.getSlotDurationMinutes());
                final LocalTime slotStart = cursor;
                boolean taken = booked.stream().anyMatch(a -> {
                    LocalTime apptTime = LocalTime.ofInstant(a.getScheduledAt(), java.time.ZoneOffset.UTC);
                    return apptTime.equals(slotStart);
                });
                String mode = "BOTH".equalsIgnoreCase(rule.getConsultationMode()) ? "IN_PERSON" : rule.getConsultationMode();
                slots.add(new HospitalDtos.TimeSlotOptionDto(
                        UUID.nameUUIDFromBytes((doctorId + "|" + date + "|" + cursor + "|" + mode).getBytes()).toString(),
                        doctorId,
                        date.toString(),
                        cursor.toString(),
                        slotEnd.toString(),
                        mode,
                        !taken
                ));
                cursor = slotEnd;
            }
        }

        return slots.stream()
                .sorted(Comparator.comparing(HospitalDtos.TimeSlotOptionDto::startTime))
                .toList();
    }

    @Transactional
    public void submitContactInquiry(HospitalDtos.ContactInquiryRequest request) {
        ContactInquiry inquiry = new ContactInquiry();
        inquiry.setFullName(request.fullName().trim());
        inquiry.setEmail(request.email().trim().toLowerCase(Locale.ROOT));
        inquiry.setOrganization(request.organization());
        inquiry.setTopic(request.topic().trim());
        inquiry.setMessage(request.message().trim());
        contactInquiryRepository.save(inquiry);
    }

    public HospitalDtos.HospitalDto toHospitalDto(Hospital hospital, boolean includeDepartments) {
        List<HospitalDtos.HospitalDepartmentDto> departments = includeDepartments ? includeDepartments(hospital.getId()) : List.of();
        return toHospitalDto(hospital, departments);
    }

    public HospitalDtos.HospitalDto toHospitalDto(Hospital hospital, List<HospitalDtos.HospitalDepartmentDto> departments) {
        return new HospitalDtos.HospitalDto(
                hospital.getId(),
                hospital.getName(),
                hospital.getFacilityType(),
                hospital.getAddressLine(),
                hospital.getCity(),
                hospital.getState(),
                hospital.getPostalCode(),
                hospital.getCountry(),
                hospital.getPhone(),
                hospital.getEmail(),
                hospital.getWebsite(),
                hospital.isEmergencyAvailable(),
                hospital.isTelehealthSupported(),
                hospital.getVerificationStatus(),
                hospital.getAccreditationNumber(),
                hospital.getDescription(),
                jsonHelper.toStringList(hospital.getSpecialtiesJson()),
                departments,
                hospital.getBedCapacity(),
                hospital.getOperatingHours(),
                hospital.getSourceName(),
                hospital.getSourceUrl(),
                hospital.getLastVerifiedAt(),
                hospital.getExternalId(),
                hospital.getBranchName(),
                jsonHelper.toStringList(hospital.getDirectorySourceUrlsJson()),
                hospital.getListingStatus(),
                hospital.getVerificationStatus() == VerificationStatus.VERIFIED
        );
    }

    public HospitalDtos.DoctorDto toDoctorDto(DoctorProfile doctor, boolean includeNextSlot) {
        User user = doctor.getUserId() != null ? userRepository.findById(doctor.getUserId()).orElse(null) : null;
        DoctorHospital primaryAffiliation = doctorHospitalRepository
                .findFirstByDoctorIdAndActiveTrueOrderByPrimaryDesc(doctor.getId())
                .orElse(null);

        String hospitalName = null;
        String hospitalId = null;
        if (primaryAffiliation != null) {
            hospitalId = primaryAffiliation.getHospitalId();
            hospitalName = hospitalRepository.findById(primaryAffiliation.getHospitalId())
                    .map(Hospital::getName)
                    .orElse(null);
        }

        String fullName = user != null ? user.getFullName() : doctor.getDisplayName();
        Instant nextSlot = (includeNextSlot && isBookableDoctor(doctor)) ? computeNextAvailableSlot(doctor) : null;

        boolean registered = doctor.isRegistered() && doctor.getUserId() != null && !doctor.getUserId().isBlank();
        boolean bookable = isBookableDoctor(doctor);
        return new HospitalDtos.DoctorDto(
                doctor.getId(),
                doctor.getUserId(),
                fullName,
                doctor.getSpecialty(),
                jsonHelper.toStringList(doctor.getSubSpecialtiesJson()),
                doctor.getQualifications(),
                doctor.getMedicalLicenseNumber(),
                doctor.getLicensingAuthority(),
                doctor.getYearsOfExperience(),
                hospitalId,
                hospitalName,
                doctor.getCity(),
                doctor.getBio(),
                jsonHelper.toStringList(doctor.getLanguagesJson()),
                jsonHelper.toStringList(doctor.getConsultationModesJson()),
                doctor.getConsultationFee(),
                doctor.getCurrency(),
                doctor.isAcceptingNewPatients(),
                doctor.isTelehealthEnabled(),
                doctor.getVerificationStatus(),
                nextSlot,
                doctor.getListingType(),
                doctor.getClaimStatus(),
                registered,
                bookable,
                doctor.getSourceName(),
                doctor.getSourceUrl(),
                doctor.getLastVerifiedAt(),
                doctor.getPublicContactPhone(),
                doctor.getPublicContactEmail(),
                doctor.getPublicContactWebsite(),
                doctor.getExternalId(),
                doctor.getDesignation(),
                doctor.getExperienceText(),
                doctor.getPublishedConsultationWindow(),
                doctor.getDirectoryStatus(),
                doctor.getBookingMode(),
                doctor.isMediBridgeCredentialVerified(),
                doctor.isLiveMediBridgeAvailability(),
                doctor.isBookingEnabled()
        );
    }

    public boolean isBookableDoctor(DoctorProfile doctor) {
        if (!doctor.isBookableOnMediBridge()) {
            return false;
        }
        if (doctor.getUserId() == null) {
            return false;
        }
        User user = userRepository.findById(doctor.getUserId()).orElse(null);
        if (user == null || user.getAccountStatus() == com.medibridge.user.UserStatus.SUSPENDED) {
            return false;
        }
        // Real booking requires at least one active availability rule.
        return !availabilityRepository.findByDoctorIdAndActiveTrueOrderByDayOfWeekAscStartTimeAsc(doctor.getId()).isEmpty();
    }

    private Instant computeNextAvailableSlot(DoctorProfile doctor) {
        LocalDate today = LocalDate.now();
        for (int i = 0; i < 14; i++) {
            LocalDate candidate = today.plusDays(i);
            List<HospitalDtos.TimeSlotOptionDto> slots = getAvailableSlots(doctor.getId(), candidate, null);
            Optional<HospitalDtos.TimeSlotOptionDto> first = slots.stream()
                    .filter(HospitalDtos.TimeSlotOptionDto::available)
                    .findFirst();
            if (first.isPresent()) {
                LocalTime time = LocalTime.parse(first.get().startTime());
                return candidate.atTime(time).toInstant(java.time.ZoneOffset.UTC);
            }
        }
        return null;
    }

    private List<HospitalDtos.HospitalDepartmentDto> includeDepartments(String hospitalId) {
        List<HospitalDepartment> departments = departmentRepository.findByHospitalIdOrderByNameAsc(hospitalId).stream().filter(HospitalDepartment::isActive).toList();
        return departments.stream()
                .map(d -> new HospitalDtos.HospitalDepartmentDto(
                        d.getId(),
                        d.getHospitalId(),
                        d.getName(),
                        d.getDescription(),
                        d.getHeadDoctorName(),
                        doctorHospitalRepository.countByHospitalIdAndDepartmentIdAndActiveTrue(hospitalId, d.getId()),
                        d.isActive()
                ))
                .toList();
    }

    private PlatformSettings platformSettings() {
        return platformSettingsRepository.findById(1).orElseGet(() -> {
            PlatformSettings defaults = new PlatformSettings();
            defaults.setId(1);
            return defaults;
        });
    }

    private String normalize(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private String normalizeUpper(String value) {
        String normalized = normalize(value);
        return normalized == null ? null : normalized.toUpperCase(Locale.ROOT);
    }
}
