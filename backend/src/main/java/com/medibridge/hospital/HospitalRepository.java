package com.medibridge.hospital;

import com.medibridge.user.VerificationStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface HospitalRepository extends JpaRepository<Hospital, String> {

    List<Hospital> findByVerificationStatusOrderByCreatedAtDesc(VerificationStatus status);

    long countByVerificationStatus(VerificationStatus status);

    Optional<Hospital> findByExternalId(String externalId);

    Optional<Hospital> findBySourceUrlIgnoreCase(String sourceUrl);

    Optional<Hospital> findByNameIgnoreCaseAndCityIgnoreCaseAndAddressLineIgnoreCase(String name, String city, String addressLine);

    List<Hospital> findByNameIgnoreCase(String name);

    @Query("""
            SELECT h FROM Hospital h
            WHERE (:verifiedOnly = FALSE OR h.verificationStatus = 'VERIFIED' OR h.listingStatus = 'SOURCE_LISTED')
              AND (:city IS NULL OR LOWER(h.city) LIKE LOWER(CONCAT('%', :city, '%')))
              AND (:type IS NULL OR h.facilityType = :type)
              AND (:emergencyAvailable IS NULL OR :emergencyAvailable = FALSE OR h.emergencyAvailable = TRUE)
              AND (:specialty IS NULL OR LOWER(h.specialtiesJson) LIKE LOWER(CONCAT('%', :specialty, '%')))
              AND (:query IS NULL OR LOWER(h.name) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(h.description) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(h.specialtiesJson) LIKE LOWER(CONCAT('%', :query, '%')))
            ORDER BY h.name ASC
            """)
    Page<Hospital> searchPublicHospitals(
            @Param("query") String query,
            @Param("city") String city,
            @Param("specialty") String specialty,
            @Param("type") String type,
            @Param("emergencyAvailable") Boolean emergencyAvailable,
            @Param("verifiedOnly") boolean verifiedOnly,
            Pageable pageable
    );
}
