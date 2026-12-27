package com.monitorplatform.core.monitoring;

import java.time.Instant;
import org.springframework.data.jpa.repository.Query;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface HttpMonitorRepository extends JpaRepository<HttpMonitor, UUID> {
    interface SystemReading {
        UUID getSystemId();
        long getMonitorCount();
        String getState();
        Instant getCheckedAt();
        Integer getLatencyMs();
    }

    // Show the reading of the most concerning endpoint, with its own timestamp and latency.
    @Query(value = """
            SELECT DISTINCT ON (system_id) system_id AS "systemId",
                   count(*) OVER (PARTITION BY system_id) AS "monitorCount",
                   CASE WHEN enabled THEN state ELSE 'PAUSED' END AS state,
                   last_checked_at AS "checkedAt", last_response_time_ms AS "latencyMs"
              FROM http_monitors
             WHERE organization_id = :organizationId AND system_id IN (:ids)
             ORDER BY system_id, CASE WHEN NOT enabled THEN 4 WHEN state = 'DOWN' THEN 0
                                      WHEN state = 'DEGRADED' THEN 1 WHEN state = 'UNKNOWN' THEN 2
                                      ELSE 3 END, last_checked_at DESC NULLS LAST, id
            """, nativeQuery = true)
    List<SystemReading> readingsForSystems(UUID organizationId, List<UUID> ids);

    interface AdditionalSources {
        UUID getSystemId();
        long getTcp();
        long getHeartbeats();
    }

    @Query(value = """
            SELECT system_id AS "systemId", count(*) FILTER (WHERE kind='TCP') AS tcp,
                   count(*) FILTER (WHERE kind='HEARTBEAT') AS heartbeats
              FROM (
                  SELECT system_id, 'TCP' AS kind FROM tcp_monitors
                   WHERE organization_id=:organizationId AND system_id IN (:ids)
                  UNION ALL
                  SELECT system_id, 'HEARTBEAT' AS kind FROM heartbeat_monitors
                   WHERE organization_id=:organizationId AND system_id IN (:ids)
              ) sources GROUP BY system_id
            """, nativeQuery = true)
    List<AdditionalSources> additionalSources(UUID organizationId, List<UUID> ids);

    Page<HttpMonitor> findAllByOrganizationId(UUID organizationId, Pageable pageable);
    Page<HttpMonitor> findAllByOrganizationIdAndState(UUID organizationId, MonitorState state,
            Pageable pageable);
    Page<HttpMonitor> findAllByOrganizationIdAndSystemId(UUID organizationId, UUID systemId,
            Pageable pageable);
    Page<HttpMonitor> findAllByOrganizationIdAndSystemIdAndState(UUID organizationId, UUID systemId,
            MonitorState state, Pageable pageable);
    Optional<HttpMonitor> findByIdAndOrganizationId(UUID id, UUID organizationId);
    List<HttpMonitor> findAllByOrganizationIdAndIdIn(UUID organizationId, List<UUID> ids);
    long countByOrganizationIdAndState(UUID organizationId, MonitorState state);
    void deleteAllByOrganizationIdAndSystemId(UUID organizationId, UUID systemId);
}
