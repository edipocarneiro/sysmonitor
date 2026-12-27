package com.monitorplatform.core.inventory;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MonitoredSystemRepository extends JpaRepository<MonitoredSystem, UUID> {
    Page<MonitoredSystem> findAllByOrganizationIdAndStatus(UUID organizationId,
            SystemStatus status, Pageable pageable);
    @Query("""
            select system from MonitoredSystem system
            where system.organizationId = :organizationId and system.status = :status
              and (lower(system.name) like lower(concat('%', :search, '%'))
                or lower(system.slug) like lower(concat('%', :search, '%'))
                or lower(coalesce(system.ownerTeam, '')) like lower(concat('%', :search, '%')))
            """)
    Page<MonitoredSystem> search(@Param("organizationId") UUID organizationId,
            @Param("status") SystemStatus status, @Param("search") String search, Pageable pageable);
    Optional<MonitoredSystem> findByIdAndOrganizationId(UUID id, UUID organizationId);
    List<MonitoredSystem> findAllByOrganizationIdAndIdIn(UUID organizationId, List<UUID> ids);
    boolean existsByOrganizationIdAndSlug(UUID organizationId, String slug);
    long countByOrganizationIdAndStatus(UUID organizationId, SystemStatus status);
}
