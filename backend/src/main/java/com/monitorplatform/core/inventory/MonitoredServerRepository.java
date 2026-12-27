package com.monitorplatform.core.inventory;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MonitoredServerRepository extends JpaRepository<MonitoredServer, UUID> {
    Page<MonitoredServer> findAllByOrganizationIdAndStatusNot(UUID organizationId,
            ServerStatus status, Pageable pageable);
    String FILTER = """
             FROM monitored_servers
             WHERE organization_id = :organizationId AND status <> 'ARCHIVED'
               AND (:search = '' OR strpos(lower(concat_ws(' ',name,hostname,ip_address,provider)), lower(:search)) > 0)
               AND (:collection = 'ALL' OR :collection = CASE
                    WHEN status <> 'ACTIVE' THEN 'DISABLED'
                    WHEN monitoring_method = 'MANUAL' THEN 'MANUAL'
                    WHEN telemetry_collected_at IS NULL THEN 'MISSING'
                    WHEN telemetry_collected_at >= CURRENT_TIMESTAMP - INTERVAL '12 hours' THEN 'CURRENT'
                    ELSE 'STALE' END)
            """;

    @Query(nativeQuery = true, countQuery = "SELECT count(*)" + FILTER, value = "SELECT *" + FILTER + """
            ORDER BY CASE :resourceOrder
                WHEN 'CPU' THEN cpu_usage_percent
                WHEN 'MEMORY' THEN 1.0 - 1.0 * memory_available_bytes / nullif(memory_total_bytes,0)
                WHEN 'DISK' THEN 1.0 - 1.0 * disk_available_bytes / nullif(disk_total_bytes,0)
                END DESC NULLS LAST, name, id
            """)
    Page<MonitoredServer> search(@Param("organizationId") UUID organizationId, @Param("search") String search,
            @Param("collection") String collection, @Param("resourceOrder") String order, Pageable pageable);
    Optional<MonitoredServer> findByIdAndOrganizationId(UUID id, UUID organizationId);
    Optional<MonitoredServer> findByOrganizationIdAndAgentIdAndAgentTokenHashAndStatus(
            UUID organizationId, UUID agentId, String agentTokenHash, ServerStatus status);
    List<MonitoredServer> findAllByOrganizationIdAndIdIn(UUID organizationId, Collection<UUID> ids);
    long countByOrganizationIdAndStatusNot(UUID organizationId, ServerStatus status);
}
