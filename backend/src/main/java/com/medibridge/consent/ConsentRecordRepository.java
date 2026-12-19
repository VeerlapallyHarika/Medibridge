package com.medibridge.consent;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ConsentRecordRepository extends JpaRepository<ConsentRecord, String> {

    List<ConsentRecord> findByDoctorIdAndActiveTrueOrderByGrantedAtDesc(String doctorId);

    List<ConsentRecord> findByPatientIdAndDoctorIdAndActiveTrue(String patientId, String doctorId);

    boolean existsByPatientIdAndDoctorIdAndActiveTrue(String patientId, String doctorId);
}
