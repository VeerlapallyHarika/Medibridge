package com.medibridge.assessment;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SymptomAssessmentRepository extends JpaRepository<SymptomAssessment, String> {

    List<SymptomAssessment> findByPatientIdOrderByCreatedAtDesc(String patientId);

    List<SymptomAssessment> findTop5ByPatientIdOrderByCreatedAtDesc(String patientId);

    Optional<SymptomAssessment> findByIdAndPatientId(String id, String patientId);
}
