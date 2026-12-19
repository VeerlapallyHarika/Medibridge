package com.medibridge.doctor;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DoctorProfileClaimRequestRepository extends JpaRepository<DoctorProfileClaimRequest, String> {
    List<DoctorProfileClaimRequest> findByUserIdOrderByCreatedAtDesc(String userId);
    List<DoctorProfileClaimRequest> findByDoctorProfileIdOrderByCreatedAtDesc(String doctorProfileId);
    Optional<DoctorProfileClaimRequest> findFirstByDoctorProfileIdAndUserIdAndStatus(String doctorProfileId, String userId, String status);
    boolean existsByDoctorProfileIdAndStatus(String doctorProfileId, String status);
}
