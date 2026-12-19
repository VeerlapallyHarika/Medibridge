package com.medibridge.doctor;

import com.medibridge.user.VerificationStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface DoctorProfileRepository extends JpaRepository<DoctorProfile, String> {

    Optional<DoctorProfile> findByUserId(String userId);

    List<DoctorProfile> findByVerificationStatusOrderByCreatedAtDesc(VerificationStatus status);

    long countByVerificationStatus(VerificationStatus status);

    @Query("""
            SELECT d FROM DoctorProfile d
            LEFT JOIN com.medibridge.user.User u ON u.id = d.userId
            WHERE (:requireVerified = FALSE OR d.verificationStatus = 'VERIFIED' OR d.listingType = 'DIRECTORY')
              AND (u IS NULL OR u.accountStatus <> 'SUSPENDED')
              AND (:specialty IS NULL OR LOWER(d.specialty) LIKE LOWER(CONCAT('%', :specialty, '%')))
              AND (:city IS NULL OR LOWER(d.city) LIKE LOWER(CONCAT('%', :city, '%')))
              AND (:mode IS NULL OR LOWER(d.consultationModesJson) LIKE LOWER(CONCAT('%', :mode, '%')))
              AND (:acceptingNew IS NULL OR :acceptingNew = FALSE OR d.acceptingNewPatients = TRUE)
              AND (:hospitalId IS NULL OR EXISTS (
                    SELECT dh.id FROM DoctorHospital dh
                    WHERE dh.doctorId = d.id AND dh.hospitalId = :hospitalId AND dh.active = TRUE
              ))
              AND (:query IS NULL
                   OR LOWER(COALESCE(u.fullName, d.displayName, '')) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(d.specialty) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(COALESCE(d.bio, '')) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(COALESCE(d.qualifications, '')) LIKE LOWER(CONCAT('%', :query, '%')))
            ORDER BY COALESCE(u.fullName, d.displayName, '') ASC
            """)
    Page<DoctorProfile> searchPublicDoctors(
            @Param("query") String query,
            @Param("specialty") String specialty,
            @Param("city") String city,
            @Param("hospitalId") String hospitalId,
            @Param("mode") String mode,
            @Param("acceptingNew") Boolean acceptingNew,
            @Param("requireVerified") boolean requireVerified,
            Pageable pageable
    );

    Optional<DoctorProfile> findByExternalId(String externalId);

    Optional<DoctorProfile> findByMedicalLicenseNumberAndLicensingAuthority(String medicalLicenseNumber, String licensingAuthority);

    List<DoctorProfile> findByDisplayNameIgnoreCaseAndCityIgnoreCase(String displayName, String city);

    Optional<DoctorProfile> findBySourceUrlIgnoreCaseAndDisplayNameIgnoreCase(String sourceUrl, String displayName);
}
