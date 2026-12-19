package com.medibridge.report;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ExtractedReportValueRepository extends JpaRepository<ExtractedReportValue, String> {

    List<ExtractedReportValue> findByReportId(String reportId);

    void deleteByReportId(String reportId);
}
