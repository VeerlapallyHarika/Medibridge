package com.medibridge.doctor;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ConsultationNoteRepository extends JpaRepository<ConsultationNote, String> {

    List<ConsultationNote> findByDoctorIdOrderByCreatedAtDesc(String doctorId);

    List<ConsultationNote> findByDoctorIdAndAppointmentIdOrderByCreatedAtDesc(String doctorId, String appointmentId);

    List<ConsultationNote> findByDoctorIdAndPatientIdOrderByCreatedAtDesc(String doctorId, String patientId);

    Optional<ConsultationNote> findByIdAndDoctorId(String id, String doctorId);
}
