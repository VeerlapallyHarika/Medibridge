package com.medibridge.appointment;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AppointmentRepository extends JpaRepository<Appointment, String> {

    List<Appointment> findByPatientIdOrderByScheduledAtDesc(String patientId);

    Optional<Appointment> findFirstByPatientIdAndStatusInAndScheduledAtAfterOrderByScheduledAtAsc(
            String patientId,
            List<AppointmentStatus> statuses,
            Instant after
    );

    Optional<Appointment> findByIdAndPatientId(String id, String patientId);

    Optional<Appointment> findByIdAndDoctorId(String id, String doctorId);

    List<Appointment> findByDoctorIdOrderByScheduledAtAsc(String doctorId);

    List<Appointment> findByDoctorIdAndStatusOrderByScheduledAtAsc(String doctorId, AppointmentStatus status);

    List<Appointment> findByDoctorIdAndPatientIdOrderByScheduledAtDesc(String doctorId, String patientId);

    List<Appointment> findByDoctorIdAndScheduledAtBetweenAndStatusNotIn(
            String doctorId,
            Instant start,
            Instant end,
            List<AppointmentStatus> excludedStatuses
    );

    long countByDoctorIdAndStatus(String doctorId, AppointmentStatus status);

    List<Appointment> findByHospitalIdOrderByScheduledAtDesc(String hospitalId);

    long countByHospitalIdAndStatus(String hospitalId, AppointmentStatus status);

    long countByHospitalIdAndScheduledAtBetween(String hospitalId, Instant start, Instant end);

    boolean existsByDoctorIdAndPatientIdAndStatusIn(
            String doctorId,
            String patientId,
            List<AppointmentStatus> statuses
    );
}
