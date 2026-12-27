package com.monitorplatform.core.issues;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface IssueRepository extends JpaRepository<Issue, UUID> {
    Optional<Issue> findByIdAndOrganizationId(UUID id, UUID organizationId);

    Page<Issue> findByOrganizationIdAndSystemId(UUID organizationId, UUID systemId,
            Pageable pageable);

    @Query("""
            SELECT issue FROM Issue issue
            WHERE issue.organizationId = :organizationId
              AND (:systemId IS NULL OR issue.systemId = :systemId)
              AND (:environmentId IS NULL OR issue.environmentId = :environmentId)
              AND (:status IS NULL OR issue.status = :status)
            """)
    Page<Issue> search(@Param("organizationId") UUID organizationId,
            @Param("systemId") UUID systemId, @Param("environmentId") UUID environmentId,
            @Param("status") IssueStatus status, Pageable pageable);

    @Query("""
            SELECT issue FROM Issue issue
            WHERE issue.organizationId = :organizationId
              AND (:systemId IS NULL OR issue.systemId = :systemId)
              AND (:environmentId IS NULL OR issue.environmentId = :environmentId)
              AND (:status IS NULL OR issue.status = :status)
              AND (LOWER(issue.title) LIKE LOWER(CONCAT('%', :search, '%'))
                   OR LOWER(COALESCE(issue.mainFrame, '')) LIKE LOWER(CONCAT('%', :search, '%')))
            """)
    Page<Issue> searchWithText(@Param("organizationId") UUID organizationId,
            @Param("systemId") UUID systemId, @Param("environmentId") UUID environmentId,
            @Param("status") IssueStatus status, @Param("search") String search, Pageable pageable);
}
