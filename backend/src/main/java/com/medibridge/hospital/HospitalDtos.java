package com.medibridge.hospital;

import com.medibridge.user.VerificationStatus;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public final class HospitalDtos {

    private HospitalDtos() {}

    public record HospitalDepartmentDto(
            String id,
            String hospitalId,
            String name,
            String description,
            String headDoctorName,
            Long doctorCount,
            boolean active
    ) {}

    public record HospitalDto(
            String id,
            String name,
            String type,
            String addressLine,
            String city,
            String state,
            String postalCode,
            String country,
            String phone,
            String email,
            String website,
            boolean emergencyAvailable,
            boolean telehealthSupported,
            VerificationStatus verificationStatus,
            String accreditationNumber,
            String description,
            List<String> specialties,
            List<HospitalDepartmentDto> departments,
            Integer bedCapacity,
            String operatingHours,
            String sourceName,
            String sourceUrl,
            Instant lastVerifiedAt,
            String externalId,
            String branchName,
            List<String> directorySourceUrls,
            String listingStatus,
            boolean medibridgeVerified
    ) {}

    public record DoctorDto(
            String id,
            String userId,
            String fullName,
            String specialty,
            List<String> subSpecialties,
            String qualifications,
            String medicalLicenseNumber,
            String licensingAuthority,
            int yearsOfExperience,
            String hospitalId,
            String hospitalName,
            String city,
            String bio,
            List<String> languages,
            List<String> consultationModes,
            BigDecimal consultationFee,
            String currency,
            boolean acceptingNewPatients,
            boolean telehealthEnabled,
            VerificationStatus verificationStatus,
            Instant nextAvailableSlot,
            String listingType,
            String claimStatus,
            boolean registeredOnMediBridge,
            boolean bookableOnMediBridge,
            String sourceName,
            String sourceUrl,
            Instant lastVerifiedAt,
            String publicContactPhone,
            String publicContactEmail,
            String publicContactWebsite,
            String externalId,
            String designation,
            String experienceText,
            String publishedConsultationWindow,
            String directoryStatus,
            String bookingMode,
            boolean medibridgeCredentialVerified,
            boolean liveMediBridgeAvailability,
            boolean bookingEnabled
    ) {}

    public record TimeSlotOptionDto(
            String slotId,
            String doctorId,
            String date,
            String startTime,
            String endTime,
            String mode,
            boolean available
    ) {}

    public record HospitalSearchFilters(
            String query,
            String city,
            String specialty,
            String type,
            Boolean emergencyAvailable,
            Boolean verifiedOnly
    ) {}

    public record ContactInquiryRequest(
            @NotBlank(message = "Full name is required")
            @Size(min = 2, max = 255)
            String fullName,

            @NotBlank(message = "Email is required")
            @Email(message = "Enter a valid email address")
            String email,

            @Size(max = 255)
            String organization,

            @NotBlank(message = "Topic is required")
            String topic,

            @NotBlank(message = "Message is required")
            @Size(min = 20, max = 4000)
            String message
    ) {}
}
