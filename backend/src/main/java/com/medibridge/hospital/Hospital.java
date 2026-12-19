package com.medibridge.hospital;

import com.medibridge.common.BaseEntity;
import com.medibridge.user.VerificationStatus;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "hospitals")
public class Hospital extends BaseEntity {

    @Column(nullable = false, length = 255)
    private String name;

    @Column(name = "facility_type", nullable = false, length = 40)
    private String facilityType;

    @Column(name = "address_line", nullable = false, length = 255)
    private String addressLine;

    @Column(nullable = false, length = 120)
    private String city;

    @Column(nullable = false, length = 120)
    private String state;

    @Column(name = "postal_code", length = 32)
    private String postalCode;

    @Column(length = 100)
    private String country;

    @Column(nullable = false, length = 40)
    private String phone;

    @Column(length = 255)
    private String email;

    @Column(length = 255)
    private String website;

    @Column(name = "emergency_available", nullable = false)
    private boolean emergencyAvailable = false;

    @Column(name = "telehealth_supported", nullable = false)
    private boolean telehealthSupported = false;

    @Enumerated(EnumType.STRING)
    @Column(name = "verification_status", nullable = false, length = 32)
    private VerificationStatus verificationStatus = VerificationStatus.PENDING;

    @Column(name = "accreditation_number", length = 120)
    private String accreditationNumber;

    @Column(name = "description", columnDefinition = "TEXT")
    private String description;

    @Column(name = "specialties_json", columnDefinition = "TEXT")
    private String specialtiesJson;

    @Column(name = "bed_capacity")
    private Integer bedCapacity;

    @Column(name = "operating_hours", length = 255)
    private String operatingHours;

    @Column(name = "source_name", length = 255)
    private String sourceName;

    @Column(name = "source_url", length = 500)
    private String sourceUrl;

    @Column(name = "last_verified_at")
    private Instant lastVerifiedAt;

    @Column(name = "external_id", length = 120)
    private String externalId;

    @Column(name = "branch_name", length = 255)
    private String branchName;

    @Column(name = "directory_source_urls_json", columnDefinition = "TEXT")
    private String directorySourceUrlsJson;

    @Column(name = "listing_status", length = 40)
    private String listingStatus;

    @Column(name = "review_notes", columnDefinition = "TEXT")
    private String reviewNotes;

    @Column(name = "submitted_by_email", length = 255)
    private String submittedByEmail;

    @Column(name = "document_urls_json", columnDefinition = "TEXT")
    private String documentUrlsJson;

    @Column(name = "reviewed_at")
    private Instant reviewedAt;

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getFacilityType() { return facilityType; }
    public void setFacilityType(String facilityType) { this.facilityType = facilityType; }
    public String getAddressLine() { return addressLine; }
    public void setAddressLine(String addressLine) { this.addressLine = addressLine; }
    public String getCity() { return city; }
    public void setCity(String city) { this.city = city; }
    public String getState() { return state; }
    public void setState(String state) { this.state = state; }
    public String getPostalCode() { return postalCode; }
    public void setPostalCode(String postalCode) { this.postalCode = postalCode; }
    public String getCountry() { return country; }
    public void setCountry(String country) { this.country = country; }
    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }
    public String getWebsite() { return website; }
    public void setWebsite(String website) { this.website = website; }
    public boolean isEmergencyAvailable() { return emergencyAvailable; }
    public void setEmergencyAvailable(boolean emergencyAvailable) { this.emergencyAvailable = emergencyAvailable; }
    public boolean isTelehealthSupported() { return telehealthSupported; }
    public void setTelehealthSupported(boolean telehealthSupported) { this.telehealthSupported = telehealthSupported; }
    public VerificationStatus getVerificationStatus() { return verificationStatus; }
    public void setVerificationStatus(VerificationStatus verificationStatus) { this.verificationStatus = verificationStatus; }
    public String getAccreditationNumber() { return accreditationNumber; }
    public void setAccreditationNumber(String accreditationNumber) { this.accreditationNumber = accreditationNumber; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getSpecialtiesJson() { return specialtiesJson; }
    public void setSpecialtiesJson(String specialtiesJson) { this.specialtiesJson = specialtiesJson; }
    public Integer getBedCapacity() { return bedCapacity; }
    public void setBedCapacity(Integer bedCapacity) { this.bedCapacity = bedCapacity; }
    public String getOperatingHours() { return operatingHours; }
    public void setOperatingHours(String operatingHours) { this.operatingHours = operatingHours; }
    public String getSourceName() { return sourceName; }
    public void setSourceName(String sourceName) { this.sourceName = sourceName; }
    public String getSourceUrl() { return sourceUrl; }
    public void setSourceUrl(String sourceUrl) { this.sourceUrl = sourceUrl; }
    public Instant getLastVerifiedAt() { return lastVerifiedAt; }
    public void setLastVerifiedAt(Instant lastVerifiedAt) { this.lastVerifiedAt = lastVerifiedAt; }
    public String getExternalId() { return externalId; }
    public void setExternalId(String externalId) { this.externalId = externalId; }
    public String getBranchName() { return branchName; }
    public void setBranchName(String branchName) { this.branchName = branchName; }
    public String getDirectorySourceUrlsJson() { return directorySourceUrlsJson; }
    public void setDirectorySourceUrlsJson(String directorySourceUrlsJson) { this.directorySourceUrlsJson = directorySourceUrlsJson; }
    public String getListingStatus() { return listingStatus; }
    public void setListingStatus(String listingStatus) { this.listingStatus = listingStatus; }
    public String getReviewNotes() { return reviewNotes; }
    public void setReviewNotes(String reviewNotes) { this.reviewNotes = reviewNotes; }
    public String getSubmittedByEmail() { return submittedByEmail; }
    public void setSubmittedByEmail(String submittedByEmail) { this.submittedByEmail = submittedByEmail; }
    public String getDocumentUrlsJson() { return documentUrlsJson; }
    public void setDocumentUrlsJson(String documentUrlsJson) { this.documentUrlsJson = documentUrlsJson; }
    public Instant getReviewedAt() { return reviewedAt; }
    public void setReviewedAt(Instant reviewedAt) { this.reviewedAt = reviewedAt; }
}
