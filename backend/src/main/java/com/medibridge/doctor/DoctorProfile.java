package com.medibridge.doctor;

import com.medibridge.common.BaseEntity;
import com.medibridge.user.VerificationStatus;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "doctor_profiles")
public class DoctorProfile extends BaseEntity {

    public static final String LISTING_REGISTERED = "REGISTERED";
    public static final String LISTING_DIRECTORY = "DIRECTORY";
    public static final String CLAIM_CLAIMED = "CLAIMED";
    public static final String CLAIM_UNCLAIMED = "UNCLAIMED";
    public static final String CLAIM_PENDING = "PENDING_VERIFICATION";

    @Column(name = "user_id", unique = true, length = 36)
    private String userId;

    @Column(name = "display_name", length = 255)
    private String displayName;

    @Column(nullable = false, length = 150)
    private String specialty;

    @Column(name = "sub_specialties_json", columnDefinition = "TEXT")
    private String subSpecialtiesJson;

    @Column(length = 255)
    private String qualifications;

    @Column(name = "medical_license_number", length = 120)
    private String medicalLicenseNumber;

    @Column(name = "licensing_authority", length = 255)
    private String licensingAuthority;

    @Column(name = "years_of_experience", nullable = false)
    private int yearsOfExperience = 0;

    @Column(length = 120)
    private String city;

    @Column(columnDefinition = "TEXT")
    private String bio;

    @Column(name = "languages_json", columnDefinition = "TEXT")
    private String languagesJson;

    @Column(name = "consultation_modes_json", columnDefinition = "TEXT")
    private String consultationModesJson;

    @Column(name = "consultation_fee", precision = 10, scale = 2)
    private BigDecimal consultationFee;

    @Column(nullable = false, length = 10)
    private String currency = "USD";

    @Column(name = "accepting_new_patients", nullable = false)
    private boolean acceptingNewPatients = true;

    @Column(name = "telehealth_enabled", nullable = false)
    private boolean telehealthEnabled = false;

    @Enumerated(EnumType.STRING)
    @Column(name = "verification_status", nullable = false, length = 32)
    private VerificationStatus verificationStatus = VerificationStatus.PENDING;

    @Column(name = "requested_hospital_name", length = 255)
    private String requestedHospitalName;

    @Column(name = "review_notes", columnDefinition = "TEXT")
    private String reviewNotes;

    @Column(name = "document_urls_json", columnDefinition = "TEXT")
    private String documentUrlsJson;

    @Column(name = "reviewed_at")
    private Instant reviewedAt;

    @Column(name = "listing_type", nullable = false, length = 32)
    private String listingType = LISTING_REGISTERED;

    @Column(name = "claim_status", nullable = false, length = 32)
    private String claimStatus = CLAIM_CLAIMED;

    @Column(name = "source_name", length = 255)
    private String sourceName;

    @Column(name = "source_url", length = 500)
    private String sourceUrl;

    @Column(name = "last_verified_at")
    private Instant lastVerifiedAt;

    @Column(name = "public_contact_phone", length = 40)
    private String publicContactPhone;

    @Column(name = "public_contact_email", length = 255)
    private String publicContactEmail;

    @Column(name = "public_contact_website", length = 255)
    private String publicContactWebsite;

    @Column(name = "verified_at")
    private Instant verifiedAt;

    @Column(name = "external_id", length = 120)
    private String externalId;

    @Column(name = "external_hospital_id", length = 120)
    private String externalHospitalId;

    @Column(name = "designation", length = 255)
    private String designation;

    @Column(name = "experience_text", length = 255)
    private String experienceText;

    @Column(name = "published_consultation_window", length = 500)
    private String publishedConsultationWindow;

    @Column(name = "directory_status", length = 60)
    private String directoryStatus;

    @Column(name = "booking_mode", length = 60)
    private String bookingMode;

    @Column(name = "medibridge_registered", nullable = false)
    private boolean medibridgeRegistered = false;

    @Column(name = "medibridge_credential_verified", nullable = false)
    private boolean medibridgeCredentialVerified = false;

    @Column(name = "live_medibridge_availability", nullable = false)
    private boolean liveMediBridgeAvailability = false;

    @Column(name = "booking_enabled", nullable = false)
    private boolean bookingEnabled = false;

    public String getUserId() { return userId; }
    public void setUserId(String userId) { this.userId = userId; }
    public String getDisplayName() { return displayName; }
    public void setDisplayName(String displayName) { this.displayName = displayName; }
    public String getSpecialty() { return specialty; }
    public void setSpecialty(String specialty) { this.specialty = specialty; }
    public String getSubSpecialtiesJson() { return subSpecialtiesJson; }
    public void setSubSpecialtiesJson(String subSpecialtiesJson) { this.subSpecialtiesJson = subSpecialtiesJson; }
    public String getQualifications() { return qualifications; }
    public void setQualifications(String qualifications) { this.qualifications = qualifications; }
    public String getMedicalLicenseNumber() { return medicalLicenseNumber; }
    public void setMedicalLicenseNumber(String medicalLicenseNumber) { this.medicalLicenseNumber = medicalLicenseNumber; }
    public String getLicensingAuthority() { return licensingAuthority; }
    public void setLicensingAuthority(String licensingAuthority) { this.licensingAuthority = licensingAuthority; }
    public int getYearsOfExperience() { return yearsOfExperience; }
    public void setYearsOfExperience(int yearsOfExperience) { this.yearsOfExperience = yearsOfExperience; }
    public String getCity() { return city; }
    public void setCity(String city) { this.city = city; }
    public String getBio() { return bio; }
    public void setBio(String bio) { this.bio = bio; }
    public String getLanguagesJson() { return languagesJson; }
    public void setLanguagesJson(String languagesJson) { this.languagesJson = languagesJson; }
    public String getConsultationModesJson() { return consultationModesJson; }
    public void setConsultationModesJson(String consultationModesJson) { this.consultationModesJson = consultationModesJson; }
    public BigDecimal getConsultationFee() { return consultationFee; }
    public void setConsultationFee(BigDecimal consultationFee) { this.consultationFee = consultationFee; }
    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }
    public boolean isAcceptingNewPatients() { return acceptingNewPatients; }
    public void setAcceptingNewPatients(boolean acceptingNewPatients) { this.acceptingNewPatients = acceptingNewPatients; }
    public boolean isTelehealthEnabled() { return telehealthEnabled; }
    public void setTelehealthEnabled(boolean telehealthEnabled) { this.telehealthEnabled = telehealthEnabled; }
    public VerificationStatus getVerificationStatus() { return verificationStatus; }
    public void setVerificationStatus(VerificationStatus verificationStatus) { this.verificationStatus = verificationStatus; }
    public String getRequestedHospitalName() { return requestedHospitalName; }
    public void setRequestedHospitalName(String requestedHospitalName) { this.requestedHospitalName = requestedHospitalName; }
    public String getReviewNotes() { return reviewNotes; }
    public void setReviewNotes(String reviewNotes) { this.reviewNotes = reviewNotes; }
    public String getDocumentUrlsJson() { return documentUrlsJson; }
    public void setDocumentUrlsJson(String documentUrlsJson) { this.documentUrlsJson = documentUrlsJson; }
    public Instant getReviewedAt() { return reviewedAt; }
    public void setReviewedAt(Instant reviewedAt) { this.reviewedAt = reviewedAt; }
    public String getListingType() { return listingType; }
    public void setListingType(String listingType) { this.listingType = listingType; }
    public String getClaimStatus() { return claimStatus; }
    public void setClaimStatus(String claimStatus) { this.claimStatus = claimStatus; }
    public String getSourceName() { return sourceName; }
    public void setSourceName(String sourceName) { this.sourceName = sourceName; }
    public String getSourceUrl() { return sourceUrl; }
    public void setSourceUrl(String sourceUrl) { this.sourceUrl = sourceUrl; }
    public Instant getLastVerifiedAt() { return lastVerifiedAt; }
    public void setLastVerifiedAt(Instant lastVerifiedAt) { this.lastVerifiedAt = lastVerifiedAt; }
    public String getPublicContactPhone() { return publicContactPhone; }
    public void setPublicContactPhone(String publicContactPhone) { this.publicContactPhone = publicContactPhone; }
    public String getPublicContactEmail() { return publicContactEmail; }
    public void setPublicContactEmail(String publicContactEmail) { this.publicContactEmail = publicContactEmail; }
    public String getPublicContactWebsite() { return publicContactWebsite; }
    public void setPublicContactWebsite(String publicContactWebsite) { this.publicContactWebsite = publicContactWebsite; }
    public Instant getVerifiedAt() { return verifiedAt; }
    public void setVerifiedAt(Instant verifiedAt) { this.verifiedAt = verifiedAt; }
    public String getExternalId() { return externalId; }
    public void setExternalId(String externalId) { this.externalId = externalId; }
    public String getExternalHospitalId() { return externalHospitalId; }
    public void setExternalHospitalId(String externalHospitalId) { this.externalHospitalId = externalHospitalId; }
    public String getDesignation() { return designation; }
    public void setDesignation(String designation) { this.designation = designation; }
    public String getExperienceText() { return experienceText; }
    public void setExperienceText(String experienceText) { this.experienceText = experienceText; }
    public String getPublishedConsultationWindow() { return publishedConsultationWindow; }
    public void setPublishedConsultationWindow(String publishedConsultationWindow) { this.publishedConsultationWindow = publishedConsultationWindow; }
    public String getDirectoryStatus() { return directoryStatus; }
    public void setDirectoryStatus(String directoryStatus) { this.directoryStatus = directoryStatus; }
    public String getBookingMode() { return bookingMode; }
    public void setBookingMode(String bookingMode) { this.bookingMode = bookingMode; }
    public boolean isMediBridgeRegistered() { return medibridgeRegistered; }
    public void setMediBridgeRegistered(boolean medibridgeRegistered) { this.medibridgeRegistered = medibridgeRegistered; }
    public boolean isMediBridgeCredentialVerified() { return medibridgeCredentialVerified; }
    public void setMediBridgeCredentialVerified(boolean medibridgeCredentialVerified) { this.medibridgeCredentialVerified = medibridgeCredentialVerified; }
    public boolean isLiveMediBridgeAvailability() { return liveMediBridgeAvailability; }
    public void setLiveMediBridgeAvailability(boolean liveMediBridgeAvailability) { this.liveMediBridgeAvailability = liveMediBridgeAvailability; }
    public boolean isBookingEnabled() { return bookingEnabled; }
    public void setBookingEnabled(boolean bookingEnabled) { this.bookingEnabled = bookingEnabled; }

    public boolean isRegistered() {
        return medibridgeRegistered || (userId != null && !userId.isBlank());
    }

    public boolean isDirectoryListed() {
        return LISTING_DIRECTORY.equals(listingType);
    }

    public boolean isBookableOnMediBridge() {
        // Directory-only listings are never bookable on MediBridge.
        if (userId == null || userId.isBlank()) return false;
        if (LISTING_DIRECTORY.equals(listingType) && !medibridgeRegistered) return false;
        if (medibridgeCredentialVerified == false && verificationStatus != VerificationStatus.VERIFIED) return false;
        // Registered+verified doctors require real configured availability; bookingEnabled/live flags
        // are persisted for directory import audit and are set true when a claimed doctor is fully enabled.
        return verificationStatus == VerificationStatus.VERIFIED
                && acceptingNewPatients;
    }
}
