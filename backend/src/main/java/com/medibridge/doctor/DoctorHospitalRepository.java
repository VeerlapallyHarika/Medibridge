package com.medibridge.doctor;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DoctorHospitalRepository extends JpaRepository<DoctorHospital, String> {

    List<DoctorHospital> findByHospitalIdAndActiveTrue(String hospitalId);

    List<DoctorHospital> findByDoctorIdAndActiveTrue(String doctorId);

    Optional<DoctorHospital> findFirstByDoctorIdAndActiveTrueOrderByPrimaryDesc(String doctorId);

    Optional<DoctorHospital> findByDoctorIdAndHospitalId(String doctorId, String hospitalId);

    long countByHospitalIdAndActiveTrue(String hospitalId);

    long countByHospitalIdAndDepartmentIdAndActiveTrue(String hospitalId, String departmentId);
}
