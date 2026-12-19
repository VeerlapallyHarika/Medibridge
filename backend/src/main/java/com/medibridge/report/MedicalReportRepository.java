package com.medibridge.report;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface MedicalReportRepository extends JpaRepository<MedicalReport, String> {

    List<MedicalReport> findTop5ByPatientIdOrderByUploadedAtDesc(String patientId);

    Optional<MedicalReport> findByIdAndPatientId(String id, String patientId);

    List<MedicalReport> findByIdInAndPatientId(List<String> ids, String patientId);

    @Query("""
            SELECT r FROM MedicalReport r
            WHERE r.patientId = :patientId
              AND (:status IS NULL OR r.analysisStatus = :status)
              AND (:query IS NULL OR LOWER(r.fileName) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(r.reportType) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(r.labOrFacilityName) LIKE LOWER(CONCAT('%', :query, '%')))
            ORDER BY r.uploadedAt DESC
            """)
    Page<MedicalReport> searchPatientReports(
            @Param("patientId") String patientId,
            @Param("query") String query,
            @Param("status") String status,
            Pageable pageable
    );
}
