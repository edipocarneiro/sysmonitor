package com.monitorplatform.core.monitoring;

import jakarta.annotation.PreDestroy;
import com.monitorplatform.core.operations.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class HttpMonitorWorker {
    private static final Logger LOGGER = LoggerFactory.getLogger(HttpMonitorWorker.class);
    private final MonitorWorkerProperties properties; private final JdbcTemplate jdbc;
    private final HttpMonitorRepository monitors; private final HttpMonitorExecutor executor;
    private final MonitorHistoryWriter history; private final IncidentService incidents; private final ThreadPoolExecutor pool;
    public HttpMonitorWorker(MonitorWorkerProperties properties, JdbcTemplate jdbc,
            HttpMonitorRepository monitors, HttpMonitorExecutor executor, MonitorHistoryWriter history,
            IncidentService incidents) {
        this.properties = properties; this.jdbc = jdbc; this.monitors = monitors;
        this.executor = executor; this.history = history; this.incidents = incidents;
        this.pool = new ThreadPoolExecutor(properties.getThreads(), properties.getThreads(), 0L,
                TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(properties.getQueueCapacity()),
                new ThreadPoolExecutor.AbortPolicy());
    }
    @Scheduled(fixedDelayString = "${app.monitor-worker.poll-delay:5s}")
    public void poll() {
        if (!properties.isEnabled()) return;
        for (Claim claim : claim()) {
            try { pool.execute(() -> run(claim)); }
            catch (RejectedExecutionException exception) { release(claim); LOGGER.warn("HTTP monitor queue is full"); }
        }
    }
    record Claim(UUID id, UUID organizationId, boolean hasActiveIncident) {}

    private List<Claim> claim() {
        return jdbc.query("""
                WITH due AS (
                  SELECT id, organization_id FROM http_monitors
                  WHERE enabled = TRUE AND next_run_at <= CURRENT_TIMESTAMP
                    AND (lease_until IS NULL OR lease_until < CURRENT_TIMESTAMP)
                  ORDER BY next_run_at LIMIT ? FOR UPDATE SKIP LOCKED
                )
                UPDATE http_monitors m SET lease_owner = ?, lease_until = CURRENT_TIMESTAMP + INTERVAL '30 seconds'
                FROM due WHERE m.id = due.id AND m.organization_id = due.organization_id
                RETURNING m.id, m.organization_id, EXISTS (
                    SELECT 1 FROM incidents i
                    WHERE i.organization_id = m.organization_id AND i.problem_key = 'HTTP:' || m.id::text
                      AND i.source_type = 'HTTP_MONITOR' AND i.source_id = m.id
                      AND i.status IN ('OPEN', 'ACKNOWLEDGED')
                ) AS has_active_incident
                """, (rs, row) -> new Claim(rs.getObject("id", UUID.class), rs.getObject("organization_id", UUID.class),
                        rs.getBoolean("has_active_incident")), properties.getClaimLimit(), properties.getWorkerId());
    }
    void run(Claim claim) {
        HttpMonitor monitor = monitors.findByIdAndOrganizationId(claim.id(), claim.organizationId()).orElse(null);
        if (monitor == null || !monitor.isEnabled()) return;
        MonitorState previous = monitor.getState();
        HttpMonitorExecutor.Result result = executor.execute(monitor); Instant checkedAt = Instant.now();
        monitor.complete(result.success(), result.responseTimeMs(), result.httpStatus(), result.error(), checkedAt);
        monitors.save(monitor); history.write(monitor, result, checkedAt);
        if (monitor.getState() == MonitorState.DOWN && previous != MonitorState.DOWN) {
            incidents.signal(monitor.getOrganizationId(), monitor.getSystemId(), "HTTP:" + monitor.getId(),
                    AlertService.SourceType.HTTP_MONITOR, monitor.getId(), IncidentService.Severity.CRITICAL,
                    "Monitor HTTP indisponível: " + monitor.getName(), true,
                    "O endpoint falhou após três leituras confirmadas (" + result.error() + ").");
        } else if (monitor.getState() == MonitorState.UP && claim.hasActiveIncident()) {
            // Recovery passes through DEGRADED. Also retry a missed recovery on a fresh UP reading.
            incidents.signal(monitor.getOrganizationId(), monitor.getSystemId(), "HTTP:" + monitor.getId(),
                    AlertService.SourceType.HTTP_MONITOR, monitor.getId(), IncidentService.Severity.CRITICAL,
                    "Monitor HTTP indisponível: " + monitor.getName(), false,
                    "Disponibilidade confirmada por pelo menos duas leituras consecutivas bem-sucedidas.");
        }
    }
    private void release(Claim claim) {
        jdbc.update("UPDATE http_monitors SET lease_owner=NULL, lease_until=NULL WHERE organization_id=? AND id=? AND lease_owner=?",
                claim.organizationId(), claim.id(), properties.getWorkerId());
    }
    @PreDestroy void shutdown() { pool.shutdownNow(); }
}
