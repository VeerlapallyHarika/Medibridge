package com.medibridge.directory;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medibridge.doctor.DoctorHospital;
import com.medibridge.doctor.DoctorHospitalRepository;
import com.medibridge.doctor.DoctorProfile;
import com.medibridge.doctor.DoctorProfileClaimRequest;
import com.medibridge.doctor.DoctorProfileClaimRequestRepository;
import com.medibridge.doctor.DoctorProfileRepository;
import com.medibridge.hospital.Hospital;
import com.medibridge.hospital.HospitalDepartment;
import com.medibridge.hospital.HospitalDepartmentRepository;
import com.medibridge.hospital.HospitalRepository;
import com.medibridge.user.User;
import com.medibridge.user.UserRepository;
import com.medibridge.user.UserRole;
import com.medibridge.user.VerificationStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

@Component
public class DirectoryImportRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DirectoryImportRunner.class);

    private final Environment environment;
    private final ObjectMapper objectMapper;
    private final HospitalRepository hospitalRepository;
    private final HospitalDepartmentRepository departmentRepository;
    private final DoctorProfileRepository doctorProfileRepository;
    private final DoctorHospitalRepository doctorHospitalRepository;
    private final DoctorProfileClaimRequestRepository claimRequestRepository;
    private final UserRepository userRepository;

    public DirectoryImportRunner(
            Environment environment,
            ObjectMapper objectMapper,
            HospitalRepository hospitalRepository,
            HospitalDepartmentRepository departmentRepository,
            DoctorProfileRepository doctorProfileRepository,
            DoctorHospitalRepository doctorHospitalRepository,
            DoctorProfileClaimRequestRepository claimRequestRepository,
            UserRepository userRepository
    ) {
        this.environment = environment;
        this.objectMapper = objectMapper;
        this.hospitalRepository = hospitalRepository;
        this.departmentRepository = departmentRepository;
        this.doctorProfileRepository = doctorProfileRepository;
        this.doctorHospitalRepository = doctorHospitalRepository;
        this.claimRequestRepository = claimRequestRepository;
        this.userRepository = userRepository;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        String approveClaimId = trimToNull(environment.getProperty("medibridge.claim.approve-id"));
        String rejectClaimId = trimToNull(environment.getProperty("medibridge.claim.reject-id"));
        String reviewNotes = trimToNull(environment.getProperty("medibridge.claim.review-notes"));
        String reviewerUserId = trimToNull(environment.getProperty("medibridge.claim.reviewer-user-id"));

        if (approveClaimId != null || rejectClaimId != null) {
            handleClaimReview(approveClaimId, rejectClaimId, reviewerUserId, reviewNotes);
        }

        String file = trimToNull(environment.getProperty("medibridge.import.file"));
        if (file == null) {
            return; // no-op in normal app startup
        }
        String type = trimToNull(environment.getProperty("medibridge.import.type"));
        boolean dryRun = Boolean.parseBoolean(environment.getProperty("medibridge.import.dry-run", "false"));
        if (type == null) {
            throw new IllegalArgumentException("medibridge.import.type is required (hospitals|doctors|hyderabad-directory). ");
        }

        try {
            if ("hyderabad-directory".equalsIgnoreCase(type)) {
                importHyderabadDirectory(Path.of(file), dryRun);
                return;
            }

            List<Map<String, String>> rows = readRows(Path.of(file));
            ImportSummary summary = switch (type.toLowerCase(Locale.ROOT)) {
                case "hospitals" -> importHospitals(rows, dryRun);
                case "doctors" -> importDoctors(rows, dryRun);
                default -> throw new IllegalArgumentException("Unsupported medibridge.import.type: " + type);
            };
            logSummary(type, dryRun, summary);
            if (!summary.errors.isEmpty() && !dryRun) {
                throw new IllegalArgumentException("Directory import failed validation. See logs for details.");
            }
        } catch (IOException e) {
            throw new IllegalArgumentException("Unable to read import file: " + e.getMessage(), e);
        }
    }

    private void logSummary(String type, boolean dryRun, ImportSummary summary) {
        log.info("Directory import complete. type={} dryRun={} total={} created={} updated={} skipped={} errors={}",
                type, dryRun, summary.total, summary.created, summary.updated, summary.skipped, summary.errors.size());
        for (String err : summary.errors) {
            log.warn("Directory import validation: {}", err);
        }
    }

    private void importHyderabadDirectory(Path path, boolean dryRun) throws IOException {
        JsonNode root = objectMapper.readTree(path.toFile());
        if (root == null || !root.isObject()) {
            throw new IllegalArgumentException("Hyderabad directory JSON must be an object with hospitals and doctors arrays.");
        }
        JsonNode hospitalsNode = root.path("hospitals");
        JsonNode doctorsNode = root.path("doctors");
        if (!hospitalsNode.isArray() || !doctorsNode.isArray()) {
            throw new IllegalArgumentException("Hyderabad directory JSON must contain 'hospitals' and 'doctors' arrays.");
        }

        ImportSummary hospitalSummary = new ImportSummary();
        hospitalSummary.total = hospitalsNode.size();
        Map<String, String> externalHospitalIdToInternalId = new LinkedHashMap<>();

        for (int i = 0; i < hospitalsNode.size(); i++) {
            JsonNode node = hospitalsNode.get(i);
            String label = "hospital[" + i + "]";
            try {
                String externalId = requiredText(node, "id", label);
                String name = requiredText(node, "name", label);
                String branchName = text(node, "branchName");
                String address = requiredText(node, "address", label);
                String phone = requiredText(node, "phone", label);
                String website = text(node, "website");
                String sourceVerifiedOn = requiredText(node, "sourceVerifiedOn", label);
                Instant lastVerifiedAt = parseRequiredInstant(sourceVerifiedOn, "sourceVerifiedOn", label);
                List<String> sourceUrls = stringList(node.path("directorySourceUrls"));
                if (sourceUrls.isEmpty()) {
                    throw new IllegalArgumentException("Missing required field 'directorySourceUrls'");
                }
                String primarySourceUrl = sourceUrls.get(0);
                ParsedAddress parsed = parseIndianAddress(address);

                Optional<Hospital> existing = hospitalRepository.findByExternalId(externalId);
                if (existing.isEmpty()) {
                    existing = findExistingHospital(name, parsed.city, address, primarySourceUrl);
                }

                Hospital h = existing.orElseGet(Hospital::new);
                boolean isNew = (h.getId() == null);
                h.setExternalId(externalId);
                h.setName(name);
                h.setBranchName(branchName);
                h.setFacilityType("GENERAL");
                h.setAddressLine(address);
                h.setCity(parsed.city);
                h.setState(parsed.state);
                h.setPostalCode(parsed.postalCode);
                h.setCountry(parsed.country);
                h.setPhone(phone);
                h.setWebsite(website);
                h.setSourceName(name);
                h.setSourceUrl(primarySourceUrl);
                h.setDirectorySourceUrlsJson(toJsonArrayFromList(sourceUrls));
                h.setLastVerifiedAt(lastVerifiedAt);
                h.setListingStatus(defaultIfBlank(text(node, "listingStatus"), "SOURCE_LISTED"));
                if (h.getVerificationStatus() == null) {
                    h.setVerificationStatus(VerificationStatus.PENDING);
                }
                // Do not mark as MediBridge-verified platform entity; this is a source-listed directory record.
                h.setVerificationStatus(VerificationStatus.PENDING);
                // Keep description/specialties null unless present in source (none in this file).
                if (!dryRun) {
                    h = hospitalRepository.save(h);
                } else if (isNew) {
                    // deterministic preview id only for dry-run map key; not persisted
                    h.setId("dryrun-" + externalId);
                }
                externalHospitalIdToInternalId.put(externalId, h.getId());
                if (isNew) hospitalSummary.created++; else hospitalSummary.updated++;
            } catch (Exception e) {
                hospitalSummary.errors.add(label + ": " + e.getMessage());
            }
        }

        ImportSummary doctorSummary = new ImportSummary();
        doctorSummary.total = doctorsNode.size();
        for (int i = 0; i < doctorsNode.size(); i++) {
            JsonNode node = doctorsNode.get(i);
            String label = "doctor[" + i + "]";
            try {
                String externalId = requiredText(node, "id", label);
                String fullName = requiredText(node, "name", label);
                String hospitalExternalId = requiredText(node, "hospitalId", label);
                String specialty = requiredText(node, "specialty", label);
                String sourceUrl = requiredText(node, "sourceUrl", label);
                Instant lastVerifiedAt = parseRequiredInstant(requiredText(node, "sourceVerifiedOn", label), "sourceVerifiedOn", label);
                String hospitalInternalId = externalHospitalIdToInternalId.get(hospitalExternalId);
                if (hospitalInternalId == null) {
                    Hospital existingHospital = hospitalRepository.findByExternalId(hospitalExternalId).orElse(null);
                    hospitalInternalId = existingHospital != null ? existingHospital.getId() : null;
                }
                if (hospitalInternalId == null) {
                    throw new IllegalArgumentException("Referenced hospitalId not found: " + hospitalExternalId);
                }

                Optional<DoctorProfile> existing = doctorProfileRepository.findByExternalId(externalId);
                if (existing.isEmpty()) {
                    existing = doctorProfileRepository.findBySourceUrlIgnoreCaseAndDisplayNameIgnoreCase(sourceUrl, fullName);
                }
                if (existing.isPresent() && existing.get().isRegistered() && existing.get().getUserId() != null) {
                    doctorSummary.skipped++;
                    continue;
                }

                DoctorProfile d = existing.orElseGet(DoctorProfile::new);
                boolean isNew = (d.getId() == null);
                d.setExternalId(externalId);
                d.setExternalHospitalId(hospitalExternalId);
                d.setDisplayName(fullName);
                d.setSpecialty(specialty);
                d.setQualifications(joinQualifications(node.path("qualifications")));
                d.setDesignation(text(node, "designation"));
                d.setExperienceText(text(node, "experienceText"));
                d.setPublishedConsultationWindow(text(node, "publishedConsultationWindow"));
                d.setSourceName("Hospital public directory");
                d.setSourceUrl(sourceUrl);
                d.setLastVerifiedAt(lastVerifiedAt);
                d.setDirectoryStatus(defaultIfBlank(text(node, "directoryStatus"), "PUBLICLY_LISTED_BY_HOSPITAL"));
                d.setBookingMode(defaultIfBlank(text(node, "bookingMode"), "CONTACT_HOSPITAL_TO_CONFIRM"));
                d.setListingType(DoctorProfile.LISTING_DIRECTORY);
                d.setClaimStatus(DoctorProfile.CLAIM_UNCLAIMED);
                d.setVerificationStatus(VerificationStatus.PENDING); // never show as MediBridge verified
                d.setAcceptingNewPatients(false);
                d.setTelehealthEnabled(false);
                d.setConsultationModesJson("[]");
                d.setConsultationFee(null);
                d.setCurrency(null);
                // Required by spec: all directory doctors initially false.
                d.setMediBridgeRegistered(false);
                d.setMediBridgeCredentialVerified(false);
                d.setLiveMediBridgeAvailability(false);
                d.setBookingEnabled(false);
                // Do not set userId / no fake account.
                d.setUserId(null);

                if (!dryRun) {
                    d = doctorProfileRepository.save(d);
                    linkHospitalAffiliationByInternalId(d, hospitalInternalId, dryRun);
                } else if (isNew) {
                    d.setId("dryrun-" + externalId);
                }

                if (isNew) doctorSummary.created++; else doctorSummary.updated++;
            } catch (Exception e) {
                doctorSummary.errors.add(label + ": " + e.getMessage());
            }
        }

        log.info("Hyderabad directory dry-run preview: file={} dryRun={}", path.toAbsolutePath(), dryRun);
        log.info("Hospitals: total={} created={} updated={} skipped={} errors={}", hospitalSummary.total, hospitalSummary.created, hospitalSummary.updated, hospitalSummary.skipped, hospitalSummary.errors.size());
        log.info("Doctors: total={} created={} updated={} skipped={} errors={}", doctorSummary.total, doctorSummary.created, doctorSummary.updated, doctorSummary.skipped, doctorSummary.errors.size());
        log.info("Safety: medibridgeRegistered=false, medibridgeCredentialVerified=false, liveMediBridgeAvailability=false, bookingEnabled=false for imported directory doctors; no user accounts created.");
        for (String err : hospitalSummary.errors) log.warn("Hospital import validation: {}", err);
        for (String err : doctorSummary.errors) log.warn("Doctor import validation: {}", err);

        if ((!hospitalSummary.errors.isEmpty() || !doctorSummary.errors.isEmpty()) && !dryRun) {
            throw new IllegalArgumentException("Hyderabad directory import failed validation. See logs for details.");
        }
    }

    private void handleClaimReview(String approveClaimId, String rejectClaimId, String reviewerUserId, String reviewNotes) {
        if (approveClaimId != null && rejectClaimId != null) {
            throw new IllegalArgumentException("Specify only one of medibridge.claim.approve-id or medibridge.claim.reject-id.");
        }
        String claimId = approveClaimId != null ? approveClaimId : rejectClaimId;
        boolean approve = approveClaimId != null;
        DoctorProfileClaimRequest claim = claimRequestRepository.findById(claimId)
                .orElseThrow(() -> new IllegalArgumentException("Claim request not found: " + claimId));
        if (!"PENDING".equals(claim.getStatus())) {
            throw new IllegalArgumentException("Claim request is not pending: " + claimId);
        }
        DoctorProfile directoryProfile = doctorProfileRepository.findById(claim.getDoctorProfileId())
                .orElseThrow(() -> new IllegalArgumentException("Directory profile not found for claim: " + claimId));
        User claimantUser = userRepository.findById(claim.getUserId())
                .orElseThrow(() -> new IllegalArgumentException("Claimant user not found for claim: " + claimId));
        if (claimantUser.getRole() != UserRole.DOCTOR) {
            throw new IllegalArgumentException("Claimant user is not a doctor account.");
        }

        if (!approve) {
            claim.setStatus("REJECTED");
            claim.setReviewedByUserId(reviewerUserId);
            claim.setReviewedAt(Instant.now());
            claim.setReviewNotes(reviewNotes);
            claimRequestRepository.save(claim);
            if (DoctorProfile.CLAIM_PENDING.equals(directoryProfile.getClaimStatus()) && !directoryProfile.isRegistered()) {
                directoryProfile.setClaimStatus(DoctorProfile.CLAIM_UNCLAIMED);
                doctorProfileRepository.save(directoryProfile);
            }
            log.info("Doctor directory claim rejected. claimId={} profileId={}", claim.getId(), directoryProfile.getId());
            return;
        }

        // Approval requires identity+credential verification to be performed by operator before running this command.
        if (directoryProfile.isRegistered() && directoryProfile.getUserId() != null) {
            throw new IllegalArgumentException("Directory profile is already linked to a registered account.");
        }
        doctorProfileRepository.findByUserId(claimantUser.getId()).ifPresent(existingRegistered -> {
            if (!existingRegistered.getId().equals(directoryProfile.getId())) {
                // Remove the separate unlinked registered shell profile to prevent duplicates after verified linking.
                List<DoctorHospital> affiliations = doctorHospitalRepository.findByDoctorIdAndActiveTrue(existingRegistered.getId());
                for (DoctorHospital affiliation : affiliations) {
                    affiliation.setActive(false);
                    doctorHospitalRepository.save(affiliation);
                }
                doctorProfileRepository.delete(existingRegistered);
            }
        });

        // Link verified account to existing directory profile (no automatic grant without this verified approval step).
        directoryProfile.setUserId(claimantUser.getId());
        directoryProfile.setDisplayName(claim.getFullName());
        directoryProfile.setMedicalLicenseNumber(claim.getMedicalLicenseNumber());
        directoryProfile.setLicensingAuthority(claim.getLicensingAuthority());
        directoryProfile.setQualifications(claim.getQualifications());
        directoryProfile.setYearsOfExperience(claim.getYearsOfExperience());
        directoryProfile.setListingType(DoctorProfile.LISTING_REGISTERED);
        directoryProfile.setClaimStatus(DoctorProfile.CLAIM_CLAIMED);
        directoryProfile.setVerificationStatus(VerificationStatus.VERIFIED);
        directoryProfile.setVerifiedAt(Instant.now());
        directoryProfile.setMediBridgeRegistered(true);
        directoryProfile.setMediBridgeCredentialVerified(true);
        directoryProfile.setBookingEnabled(false); // enabled only when real availability is configured
        directoryProfile.setLiveMediBridgeAvailability(false);
        if (directoryProfile.getSourceName() == null) directoryProfile.setSourceName("Verified claim");
        directoryProfile.setLastVerifiedAt(Instant.now());
        doctorProfileRepository.save(directoryProfile);

        claimantUser.setVerificationStatus(VerificationStatus.VERIFIED);
        userRepository.save(claimantUser);

        claim.setStatus("APPROVED");
        claim.setReviewedByUserId(reviewerUserId);
        claim.setReviewedAt(Instant.now());
        claim.setReviewNotes(reviewNotes);
        claimRequestRepository.save(claim);

        log.info("Doctor directory claim approved and linked after verification. claimId={} profileId={} userId={}",
                claim.getId(), directoryProfile.getId(), claimantUser.getId());
    }

    private ImportSummary importHospitals(List<Map<String, String>> rows, boolean dryRun) {
        ImportSummary summary = new ImportSummary();
        summary.total = rows.size();
        for (int i = 0; i < rows.size(); i++) {
            Map<String, String> row = rows.get(i);
            String label = "hospital row " + (i + 1);
            try {
                String externalId = trimToNull(row.get("externalId"));
                String name = required(row, "name", label);
                String address = required(row, "addressLine", label);
                String city = required(row, "city", label);
                String state = required(row, "state", label);
                String phone = required(row, "phone", label);
                String facilityType = defaultIfBlank(row.get("facilityType"), "GENERAL").toUpperCase(Locale.ROOT);
                String sourceUrl = required(row, "sourceUrl", label);
                Instant lastVerifiedAt = parseRequiredInstant(row.get("lastVerifiedAt"), "lastVerifiedAt", label);

                Optional<Hospital> existing = externalId != null ? hospitalRepository.findByExternalId(externalId) : Optional.empty();
                if (existing.isEmpty()) existing = findExistingHospital(name, city, address, sourceUrl);
                if (existing.isPresent()) {
                    Hospital h = existing.get();
                    applyHospital(h, row, name, address, city, state, phone, facilityType, sourceUrl, lastVerifiedAt);
                    if (externalId != null) h.setExternalId(externalId);
                    if (!dryRun) hospitalRepository.save(h);
                    upsertDepartments(h, row.get("departments"), dryRun);
                    summary.updated++;
                    continue;
                }

                if (seenHospitalKeys.contains(key(name, city, address)) || seenSourceUrls.contains(sourceUrl.toLowerCase(Locale.ROOT))) {
                    summary.skipped++;
                    continue;
                }

                Hospital h = new Hospital();
                h.setExternalId(externalId);
                applyHospital(h, row, name, address, city, state, phone, facilityType, sourceUrl, lastVerifiedAt);
                h.setVerificationStatus(VerificationStatus.PENDING);
                h.setListingStatus("SOURCE_LISTED");
                if (!dryRun) {
                    h = hospitalRepository.save(h);
                    upsertDepartments(h, row.get("departments"), false);
                }
                seenHospitalKeys.add(key(name, city, address));
                seenSourceUrls.add(sourceUrl.toLowerCase(Locale.ROOT));
                summary.created++;
            } catch (Exception e) {
                summary.errors.add(label + ": " + e.getMessage());
            }
        }
        return summary;
    }

    private final java.util.Set<String> seenHospitalKeys = new java.util.HashSet<>();
    private final java.util.Set<String> seenSourceUrls = new java.util.HashSet<>();
    private final java.util.Set<String> seenDoctorKeys = new java.util.HashSet<>();

    private void applyHospital(Hospital h, Map<String, String> row, String name, String address, String city, String state,
                               String phone, String facilityType, String sourceUrl, Instant lastVerifiedAt) {
        h.setName(name);
        h.setBranchName(trimToNull(row.get("branchName")));
        h.setAddressLine(address);
        h.setCity(city);
        h.setState(state);
        h.setPhone(phone);
        h.setFacilityType(facilityType);
        h.setPostalCode(trimToNull(row.get("postalCode")));
        h.setCountry(defaultIfBlank(row.get("country"), "India"));
        h.setEmail(trimToNull(row.get("email")));
        h.setWebsite(trimToNull(row.get("website")));
        h.setDescription(trimToNull(row.get("description")));
        h.setSpecialtiesJson(toJsonArray(row.get("specialties")));
        h.setEmergencyAvailable(parseBoolean(row.get("emergencyAvailable")));
        h.setTelehealthSupported(parseBoolean(row.get("telehealthSupported")));
        h.setBedCapacity(parseInteger(row.get("bedCapacity")));
        h.setOperatingHours(trimToNull(row.get("operatingHours")));
        h.setSourceName(trimToNull(row.get("sourceName")));
        h.setSourceUrl(sourceUrl);
        h.setLastVerifiedAt(lastVerifiedAt);
        if (trimToNull(row.get("directorySourceUrls")) != null) h.setDirectorySourceUrlsJson(toJsonArray(row.get("directorySourceUrls")));
        if (h.getListingStatus() == null) h.setListingStatus("SOURCE_LISTED");
    }

    private void upsertDepartments(Hospital hospital, String departmentsRaw, boolean dryRun) {
        if (departmentsRaw == null || departmentsRaw.isBlank()) return;
        String[] names = departmentsRaw.split("\\|");
        for (String rawName : names) {
            String name = rawName.trim();
            if (name.isEmpty()) continue;
            boolean exists = departmentRepository.findByHospitalIdOrderByNameAsc(hospital.getId())
                    .stream().filter(HospitalDepartment::isActive).anyMatch(d -> d.getName().equalsIgnoreCase(name));
            if (exists || dryRun) continue;
            HospitalDepartment dept = new HospitalDepartment();
            dept.setHospitalId(hospital.getId());
            dept.setName(name);
            dept.setActive(true);
            departmentRepository.save(dept);
        }
    }

    private ImportSummary importDoctors(List<Map<String, String>> rows, boolean dryRun) {
        ImportSummary summary = new ImportSummary();
        summary.total = rows.size();
        for (int i = 0; i < rows.size(); i++) {
            Map<String, String> row = rows.get(i);
            String label = "doctor row " + (i + 1);
            try {
                String externalId = trimToNull(row.get("externalId"));
                String fullName = required(row, "fullName", label);
                String specialty = required(row, "specialty", label);
                String sourceUrl = required(row, "sourceUrl", label);
                Instant lastVerifiedAt = parseRequiredInstant(row.get("lastVerifiedAt"), "lastVerifiedAt", label);
                String license = trimToNull(row.get("medicalLicenseNumber"));
                String authority = trimToNull(row.get("licensingAuthority"));
                String hospitalName = trimToNull(row.get("hospitalName"));
                String city = trimToNull(row.get("city"));

                Optional<DoctorProfile> existing = externalId != null ? doctorProfileRepository.findByExternalId(externalId) : Optional.empty();
                if (existing.isEmpty()) existing = findExistingDoctor(fullName, license, authority, sourceUrl, city);
                if (existing.isPresent()) {
                    DoctorProfile d = existing.get();
                    if (d.isRegistered() && d.getUserId() != null) {
                        summary.skipped++;
                        continue;
                    }
                    applyDoctor(d, row, fullName, specialty, sourceUrl, lastVerifiedAt);
                    if (externalId != null) d.setExternalId(externalId);
                    if (!dryRun) {
                        d = doctorProfileRepository.save(d);
                        linkHospitalAffiliation(d, hospitalName, row.get("hospitalSourceUrl"), dryRun);
                    }
                    summary.updated++;
                    continue;
                }

                String dedupeKey = externalId != null ? ("ext:" + externalId.toLowerCase(Locale.ROOT))
                        : (license != null && authority != null
                        ? ("lic:" + license.toLowerCase(Locale.ROOT) + "|" + authority.toLowerCase(Locale.ROOT))
                        : ("src:" + sourceUrl.toLowerCase(Locale.ROOT) + "|" + fullName.toLowerCase(Locale.ROOT) + "|" + defaultIfBlank(city, "")));
                if (seenDoctorKeys.contains(dedupeKey)) {
                    summary.skipped++;
                    continue;
                }

                DoctorProfile d = new DoctorProfile();
                d.setExternalId(externalId);
                applyDoctor(d, row, fullName, specialty, sourceUrl, lastVerifiedAt);
                d.setListingType(DoctorProfile.LISTING_DIRECTORY);
                d.setClaimStatus(DoctorProfile.CLAIM_UNCLAIMED);
                d.setVerificationStatus(VerificationStatus.PENDING); // never show MediBridge verified badge for directory-only
                d.setAcceptingNewPatients(false);
                d.setTelehealthEnabled(false);
                d.setMediBridgeRegistered(false);
                d.setMediBridgeCredentialVerified(false);
                d.setLiveMediBridgeAvailability(false);
                d.setBookingEnabled(false);
                d.setUserId(null);
                if (!dryRun) {
                    d = doctorProfileRepository.save(d);
                    linkHospitalAffiliation(d, hospitalName, row.get("hospitalSourceUrl"), false);
                }
                seenDoctorKeys.add(dedupeKey);
                summary.created++;
            } catch (Exception e) {
                summary.errors.add(label + ": " + e.getMessage());
            }
        }
        return summary;
    }

    private void applyDoctor(DoctorProfile d, Map<String, String> row, String fullName, String specialty,
                             String sourceUrl, Instant lastVerifiedAt) {
        d.setDisplayName(fullName);
        d.setSpecialty(specialty);
        d.setQualifications(trimToNull(row.get("qualifications")));
        d.setMedicalLicenseNumber(trimToNull(row.get("medicalLicenseNumber")));
        d.setLicensingAuthority(trimToNull(row.get("licensingAuthority")));
        d.setYearsOfExperience(parseIntOrDefault(row.get("yearsOfExperience"), 0));
        d.setCity(trimToNull(row.get("city")));
        d.setBio(trimToNull(row.get("bio")));
        d.setSubSpecialtiesJson(toJsonArray(row.get("subSpecialties")));
        d.setLanguagesJson(toJsonArray(row.get("languages")));
        d.setConsultationModesJson("[]"); // no fabricated availability/modes
        d.setConsultationFee(null); // do not invent fees
        // directory listings must never be represented as MediBridge-bookable/verified accounts
        if (d.getUserId() == null || d.getUserId().isBlank()) {
            d.setMediBridgeRegistered(false);
            d.setMediBridgeCredentialVerified(false);
            d.setLiveMediBridgeAvailability(false);
            d.setBookingEnabled(false);
            d.setAcceptingNewPatients(false);
            d.setVerificationStatus(VerificationStatus.PENDING);
        }
        d.setSourceName(trimToNull(row.get("sourceName")));
        d.setSourceUrl(sourceUrl);
        d.setLastVerifiedAt(lastVerifiedAt);
        d.setPublicContactPhone(trimToNull(row.get("publicContactPhone")));
        d.setPublicContactEmail(trimToNull(row.get("publicContactEmail")));
        d.setPublicContactWebsite(trimToNull(row.get("publicContactWebsite")));
        d.setDesignation(trimToNull(row.get("designation")));
        d.setExperienceText(trimToNull(row.get("experienceText")));
        d.setPublishedConsultationWindow(trimToNull(row.get("publishedConsultationWindow")));
        d.setDirectoryStatus(defaultIfBlank(trimToNull(row.get("directoryStatus")), "PUBLICLY_LISTED_BY_HOSPITAL"));
        d.setBookingMode(defaultIfBlank(trimToNull(row.get("bookingMode")), "CONTACT_HOSPITAL_TO_CONFIRM"));
        d.setExternalHospitalId(trimToNull(row.get("externalHospitalId")));
        if (d.getListingType() == null) d.setListingType(DoctorProfile.LISTING_DIRECTORY);
        if (d.getClaimStatus() == null) d.setClaimStatus(DoctorProfile.CLAIM_UNCLAIMED);
    }

    private void linkHospitalAffiliation(DoctorProfile doctor, String hospitalName, String hospitalSourceUrl, boolean dryRun) {
        if ((hospitalName == null || hospitalName.isBlank()) && (hospitalSourceUrl == null || hospitalSourceUrl.isBlank())) return;
        Optional<Hospital> hospital = Optional.empty();
        if (hospitalSourceUrl != null && !hospitalSourceUrl.isBlank()) {
            hospital = hospitalRepository.findBySourceUrlIgnoreCase(hospitalSourceUrl.trim());
        }
        if (hospital.isEmpty() && hospitalName != null && !hospitalName.isBlank()) {
            hospital = hospitalRepository.findByNameIgnoreCase(hospitalName.trim()).stream().findFirst();
        }
        if (hospital.isEmpty() || dryRun) return;
        linkHospitalAffiliationByInternalId(doctor, hospital.get().getId(), false);
    }

    private void linkHospitalAffiliationByInternalId(DoctorProfile doctor, String hospitalInternalId, boolean dryRun) {
        if (hospitalInternalId == null || hospitalInternalId.isBlank() || dryRun || doctor.getId() == null || doctor.getId().startsWith("dryrun-")) return;
        boolean exists = doctorHospitalRepository.findByDoctorIdAndActiveTrue(doctor.getId()).stream()
                .anyMatch(a -> a.getHospitalId().equals(hospitalInternalId));
        if (exists) return;
        DoctorHospital link = new DoctorHospital();
        link.setDoctorId(doctor.getId());
        link.setHospitalId(hospitalInternalId);
        link.setPrimary(true);
        link.setActive(true);
        doctorHospitalRepository.save(link);
    }

    private Optional<Hospital> findExistingHospital(String name, String city, String address, String sourceUrl) {
        Optional<Hospital> bySource = hospitalRepository.findBySourceUrlIgnoreCase(sourceUrl);
        if (bySource.isPresent()) return bySource;
        return hospitalRepository.findByNameIgnoreCaseAndCityIgnoreCaseAndAddressLineIgnoreCase(name, city, address);
    }

    private Optional<DoctorProfile> findExistingDoctor(String fullName, String license, String authority, String sourceUrl, String city) {
        if (license != null && authority != null) {
            Optional<DoctorProfile> byLicense = doctorProfileRepository.findByMedicalLicenseNumberAndLicensingAuthority(license, authority);
            if (byLicense.isPresent()) return byLicense;
        }
        Optional<DoctorProfile> bySource = doctorProfileRepository.findBySourceUrlIgnoreCaseAndDisplayNameIgnoreCase(sourceUrl, fullName);
        if (bySource.isPresent()) return bySource;
        if (city != null) {
            List<DoctorProfile> same = doctorProfileRepository.findByDisplayNameIgnoreCaseAndCityIgnoreCase(fullName, city);
            if (!same.isEmpty()) return Optional.of(same.get(0));
        }
        return Optional.empty();
    }

    private List<Map<String, String>> readRows(Path path) throws IOException {
        String name = path.getFileName().toString().toLowerCase(Locale.ROOT);
        if (name.endsWith(".json")) {
            JsonNode root = objectMapper.readTree(path.toFile());
            if (!root.isArray()) throw new IllegalArgumentException("JSON import file must contain an array of objects.");
            return objectMapper.convertValue(root, new TypeReference<List<Map<String, String>>>() {});
        }
        if (name.endsWith(".csv")) {
            return readCsv(path);
        }
        throw new IllegalArgumentException("Unsupported import format. Use .json or .csv");
    }

    private List<Map<String, String>> readCsv(Path path) throws IOException {
        List<Map<String, String>> rows = new ArrayList<>();
        try (BufferedReader reader = Files.newBufferedReader(path)) {
            String headerLine = reader.readLine();
            if (headerLine == null) return rows;
            List<String> headers = parseCsvLine(headerLine);
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.isBlank()) continue;
                List<String> values = parseCsvLine(line);
                Map<String, String> row = new LinkedHashMap<>();
                for (int i = 0; i < headers.size(); i++) {
                    row.put(headers.get(i).trim(), i < values.size() ? values.get(i).trim() : null);
                }
                rows.add(row);
            }
        }
        return rows;
    }

    // Minimal CSV parser (quotes, commas). Sufficient for controlled operator imports.
    private List<String> parseCsvLine(String line) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (c == '"') {
                if (inQuotes && i + 1 < line.length() && line.charAt(i + 1) == '"') {
                    cur.append('"'); i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (c == ',' && !inQuotes) {
                out.add(cur.toString());
                cur.setLength(0);
            } else {
                cur.append(c);
            }
        }
        out.add(cur.toString());
        return out;
    }

    private String required(Map<String, String> row, String field, String label) {
        String value = trimToNull(row.get(field));
        if (value == null) throw new IllegalArgumentException("Missing required field '" + field + "'");
        return value;
    }

    private String requiredText(JsonNode node, String field, String label) {
        JsonNode v = node.get(field);
        if (v == null || v.isNull() || v.asText().trim().isEmpty()) {
            throw new IllegalArgumentException("Missing required field '" + field + "'");
        }
        return v.asText().trim();
    }

    private String text(JsonNode node, String field) {
        JsonNode v = node.get(field);
        if (v == null || v.isNull()) return null;
        String t = v.asText();
        return t == null || t.trim().isEmpty() ? null : t.trim();
    }

    private List<String> stringList(JsonNode node) {
        List<String> out = new ArrayList<>();
        if (node == null || !node.isArray()) return out;
        for (JsonNode item : node) {
            if (item != null && !item.isNull()) {
                String t = item.asText().trim();
                if (!t.isEmpty()) out.add(t);
            }
        }
        return out;
    }

    private String joinQualifications(JsonNode node) {
        List<String> list = stringList(node);
        if (list.isEmpty()) return null;
        return String.join(", ", list);
    }

    private ParsedAddress parseIndianAddress(String address) {
        // Expected format ends with "... , Hyderabad/Secunderabad, Telangana <pincode>, India"
        String[] parts = address.split(",");
        String city = "Hyderabad";
        String state = "Telangana";
        String postal = null;
        String country = "India";
        if (parts.length >= 3) {
            String countryPart = parts[parts.length - 1].trim();
            if (!countryPart.isBlank()) country = countryPart;
            String statePin = parts[parts.length - 2].trim();
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("([A-Za-z ]+)\\s+(\\d{5,6})").matcher(statePin);
            if (m.find()) {
                state = m.group(1).trim();
                postal = m.group(2).trim();
            } else if (!statePin.isBlank()) {
                state = statePin;
            }
            String cityPart = parts[parts.length - 3].trim();
            if (!cityPart.isBlank()) city = cityPart;
        }
        return new ParsedAddress(city, state, postal, country);
    }

    private Instant parseRequiredInstant(String value, String field, String label) {
        String v = trimToNull(value);
        if (v == null) throw new IllegalArgumentException("Missing required field '" + field + "'");
        try {
            if (v.length() == 10) { // yyyy-MM-dd
                return LocalDate.parse(v).atStartOfDay().toInstant(ZoneOffset.UTC);
            }
            return Instant.parse(v);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("Invalid date/timestamp for '" + field + "': " + v);
        }
    }

    private String toJsonArray(String raw) {
        String v = trimToNull(raw);
        if (v == null) return "[]";
        if (v.startsWith("[")) return v;
        String[] parts = v.split("\\|");
        List<String> items = new ArrayList<>();
        for (String part : parts) {
            String t = part.trim();
            if (!t.isEmpty()) items.add(t);
        }
        try { return objectMapper.writeValueAsString(items); } catch (Exception e) { return "[]"; }
    }

    private String toJsonArrayFromList(List<String> items) {
        try { return objectMapper.writeValueAsString(items); } catch (Exception e) { return "[]"; }
    }

    private boolean parseBoolean(String value) { return "true".equalsIgnoreCase(trimToNull(value)); }
    private int parseIntOrDefault(String value, int def) {
        try { return value == null || value.isBlank() ? def : Integer.parseInt(value.trim()); } catch (Exception e) { return def; }
    }
    private Integer parseInteger(String value) {
        try { return value == null || value.isBlank() ? null : Integer.parseInt(value.trim()); } catch (Exception e) { return null; }
    }
    private String trimToNull(String value) {
        if (value == null) return null;
        String t = value.trim();
        return t.isEmpty() ? null : t;
    }
    private String defaultIfBlank(String value, String def) { String t = trimToNull(value); return t == null ? def : t; }
    private String key(String... parts) {
        StringBuilder sb = new StringBuilder();
        for (String p : parts) sb.append(defaultIfBlank(p, "").toLowerCase(Locale.ROOT)).append("|");
        return sb.toString();
    }

    private static class ImportSummary {
        int total; int created; int updated; int skipped; List<String> errors = new ArrayList<>();
    }

    private record ParsedAddress(String city, String state, String postalCode, String country) {}
}
