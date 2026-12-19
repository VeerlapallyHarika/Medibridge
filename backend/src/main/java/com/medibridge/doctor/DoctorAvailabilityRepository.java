package com.medibridge.doctor;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DoctorAvailabilityRepository extends JpaRepository<DoctorAvailability, String> {

    List<DoctorAvailability> findByDoctorIdAndActiveTrueOrderByDayOfWeekAscStartTimeAsc(String doctorId);

    List<DoctorAvailability> findByDoctorIdInAndActiveTrue(List<String> doctorIds);

    Optional<DoctorAvailability> findByIdAndDoctorId(String id, String doctorId);
}
