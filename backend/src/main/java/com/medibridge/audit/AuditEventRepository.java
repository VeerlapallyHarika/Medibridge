package com.medibridge.audit;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface AuditEventRepository extends JpaRepository<AuditEvent, String> {

    List<AuditEvent> findTop10ByOrderByCreatedAtDesc();

    long countBySeverityIn(List<String> severities);

    @Query("""
            SELECT a FROM AuditEvent a
            WHERE (:severity IS NULL OR a.severity = :severity)
              AND (:outcome IS NULL OR a.outcome = :outcome)
              AND (:query IS NULL OR LOWER(a.actorEmail) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(a.action) LIKE LOWER(CONCAT('%', :query, '%'))
                   OR LOWER(a.resourceType) LIKE LOWER(CONCAT('%', :query, '%')))
            ORDER BY a.createdAt DESC
            """)
    Page<AuditEvent> searchLogs(
            @Param("query") String query,
            @Param("severity") String severity,
            @Param("outcome") String outcome,
            Pageable pageable
    );
}
