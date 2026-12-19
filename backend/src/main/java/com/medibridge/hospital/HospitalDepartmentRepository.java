package com.medibridge.hospital;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface HospitalDepartmentRepository extends JpaRepository<HospitalDepartment, String> {

    List<HospitalDepartment> findByHospitalIdOrderByNameAsc(String hospitalId);

    Optional<HospitalDepartment> findByIdAndHospitalId(String id, String hospitalId);

    long countByHospitalId(String hospitalId);
}
