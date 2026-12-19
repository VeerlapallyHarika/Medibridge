package com.medibridge.audit;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;

public interface AiActivityEventRepository extends JpaRepository<AiActivityEvent, String> {

    long countByCreatedAtAfter(Instant after);

    @Query("""
            SELECT e FROM AiActivityEvent e
            WHERE (:featureType IS NULL OR e.featureType = :featureType)
              AND (:emergencyOnly IS NULL OR :emergencyOnly = FALSE OR e.emergencyFlagged = TRUE)
              AND (:unclearOnly IS NULL OR :unclearOnly = FALSE OR e.unclearDataFlagged = TRUE)
            ORDER BY e.createdAt DESC
            """)
    Page<AiActivityEvent> searchLogs(
            @Param("featureType") String featureType,
            @Param("emergencyOnly") Boolean emergencyOnly,
            @Param("unclearOnly") Boolean unclearOnly,
            Pageable pageable
    );
}
