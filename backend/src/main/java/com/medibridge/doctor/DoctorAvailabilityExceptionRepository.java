package com.medibridge.doctor;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface DoctorAvailabilityExceptionRepository extends JpaRepository<DoctorAvailabilityException, String> {

    List<DoctorAvailabilityException> findByDoctorIdOrderByExceptionDateAsc(String doctorId);

    List<DoctorAvailabilityException> findByDoctorIdAndExceptionDate(String doctorId, LocalDate date);

    Optional<DoctorAvailabilityException> findByIdAndDoctorId(String id, String doctorId);
}
