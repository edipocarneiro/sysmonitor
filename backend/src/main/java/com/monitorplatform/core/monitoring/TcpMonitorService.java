package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.inventory.*;
import com.monitorplatform.core.shared.UuidV7;
import com.monitorplatform.core.web.ApiException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TcpMonitorService {
    private final JdbcTemplate jdbc;
    private final MonitoredSystemRepository systems;
    private final EnvironmentRepository environments;
    private final MonitorNetworkPolicy networkPolicy;

    public TcpMonitorService(JdbcTemplate jdbc, MonitoredSystemRepository systems,
            EnvironmentRepository environments, MonitorNetworkPolicy networkPolicy) {
        this.jdbc = jdbc; this.systems = systems; this.environments = environments;
        this.networkPolicy = networkPolicy;
    }

    @Transactional(readOnly = true)
    public PageResult list(UUID organizationId, MonitorState state, int page, int size) {
        return list(organizationId, null, state, page, size);
    }

    @Transactional(readOnly = true)
    public PageResult list(UUID organizationId, UUID systemId, MonitorState state, int page, int size) {
        if (systemId != null) systems.findByIdAndOrganizationId(systemId, organizationId).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "system_not_found", "Sistema não encontrado."));
        String systemClause = systemId == null ? "" : " AND system_id=?";
        String stateClause = state == null ? "" : " AND state=?";
        List<Object> arguments = new ArrayList<>(List.of(organizationId));
        if (systemId != null) arguments.add(systemId);
        if (state != null) arguments.add(state.name());
        String clause = systemClause + stateClause;
        long total = jdbc.queryForObject("SELECT count(*) FROM tcp_monitors WHERE organization_id=?" + clause,
                Long.class, arguments.toArray());
        arguments.add(size); arguments.add((long) page * size);
        List<View> content = jdbc.query("SELECT * FROM tcp_monitors WHERE organization_id=?" + clause
                + " ORDER BY name LIMIT ? OFFSET ?", this::view, arguments.toArray());
        return new PageResult(content, page, size, total, (int) Math.ceil((double) total / size));
    }

    @Transactional(readOnly = true)
    public View detail(UUID organizationId, UUID id) {
        return jdbc.query("SELECT * FROM tcp_monitors WHERE organization_id=? AND id=?",
                this::view, organizationId, id).stream().findFirst().orElseThrow(this::notFound);
    }

    @Transactional
    public View create(UUID organizationId, Input input) {
        validateOwnership(organizationId, input.systemId(), input.environmentId());
        String host = validate(input);
        UUID id = UuidV7.randomUuid();
        jdbc.update("""
                INSERT INTO tcp_monitors (id, organization_id, system_id, environment_id, name, host,
                  port, interval_seconds, timeout_ms, enabled)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, id, organizationId, input.systemId(), input.environmentId(), input.name().trim(),
                host, input.port(), input.intervalSeconds(), input.timeoutMs(), input.enabled());
        return detail(organizationId, id);
    }

    @Transactional
    public View update(UUID organizationId, UUID id, Input input) {
        View current = detail(organizationId, id);
        if (!current.systemId().equals(input.systemId()) || !current.environmentId().equals(input.environmentId())) {
            throw new ApiException(HttpStatus.CONFLICT, "monitor_scope_immutable",
                    "Sistema e ambiente do monitor não podem ser alterados.");
        }
        String host = validate(input);
        int changed = jdbc.update("""
                UPDATE tcp_monitors SET name=?, host=?, port=?, interval_seconds=?, timeout_ms=?, enabled=?,
                  state=CASE WHEN ? THEN state ELSE 'UNKNOWN' END,
                  consecutive_failures=CASE WHEN ? THEN consecutive_failures ELSE 0 END,
                  consecutive_successes=CASE WHEN ? THEN consecutive_successes ELSE 0 END,
                  next_run_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE next_run_at END,
                  lease_owner=NULL, lease_until=NULL, updated_at=CURRENT_TIMESTAMP
                WHERE organization_id=? AND id=?
                """, input.name().trim(), host, input.port(), input.intervalSeconds(), input.timeoutMs(),
                input.enabled(), input.enabled(), input.enabled(), input.enabled(), input.enabled(),
                organizationId, id);
        if (changed != 1) throw notFound();
        return detail(organizationId, id);
    }

    @Transactional
    public View requestRun(UUID organizationId, UUID id) {
        View monitor = detail(organizationId, id);
        if (monitor.enabled()) jdbc.update("UPDATE tcp_monitors SET next_run_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=?", organizationId, id);
        return detail(organizationId, id);
    }

    @Transactional
    public void delete(UUID organizationId, UUID id) {
        if (jdbc.update("DELETE FROM tcp_monitors WHERE organization_id=? AND id=?", organizationId, id) != 1) throw notFound();
    }

    @Transactional
    public Transition complete(UUID id, TcpMonitorExecutor.Result result, Instant checkedAt) {
        Snapshot current = jdbc.query("SELECT organization_id, system_id, name, state, consecutive_failures, consecutive_successes, interval_seconds FROM tcp_monitors WHERE id=? FOR UPDATE",
                (rs, row) -> new Snapshot(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3), MonitorState.valueOf(rs.getString(4)), rs.getInt(5), rs.getInt(6), rs.getInt(7)), id)
                .stream().findFirst().orElse(null);
        if (current == null) return null;
        int failures = result.success() ? 0 : current.failures() + 1;
        int successes = result.success() ? current.successes() + 1 : 0;
        MonitorState next = result.success() ? (successes >= 2 ? MonitorState.UP : MonitorState.DEGRADED)
                : (failures >= 3 ? MonitorState.DOWN : MonitorState.DEGRADED);
        jdbc.update("""
                UPDATE tcp_monitors SET state=?, consecutive_failures=?, consecutive_successes=?,
                  last_checked_at=?, last_response_time_ms=?, last_result=?, last_error=?,
                  next_run_at=?, lease_owner=NULL, lease_until=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?
                """, next.name(), failures, successes, Timestamp.from(checkedAt), result.responseTimeMs(), result.result(),
                truncate(result.error()), Timestamp.from(checkedAt.plusSeconds(current.intervalSeconds())), id);
        return new Transition(current.organizationId(), current.systemId(), id, current.name(), current.state(), next);
    }

    private String validate(Input input) {
        if (input.name() == null || input.name().isBlank()) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_monitor_name", "Informe o nome do monitor.");
        if (input.port() < 1 || input.port() > 65535 || input.intervalSeconds() < 30
                || input.timeoutMs() < 100 || input.timeoutMs() > 10000
                || input.timeoutMs() >= input.intervalSeconds() * 1000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_tcp_monitor", "Porta, intervalo ou timeout inválido.");
        }
        return networkPolicy.validateHost(input.host());
    }

    private void validateOwnership(UUID organizationId, UUID systemId, UUID environmentId) {
        MonitoredSystem system = systems.findByIdAndOrganizationId(systemId, organizationId).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "system_not_found", "Sistema não encontrado."));
        Environment environment = environments.findByIdAndOrganizationIdAndSystemId(environmentId, organizationId, systemId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "environment_not_found", "Ambiente não encontrado."));
        if (system.getStatus() == SystemStatus.ARCHIVED || !environment.isEnabled()) throw new ApiException(
                HttpStatus.CONFLICT, "monitor_scope_inactive", "Use um sistema e ambiente ativos.");
    }

    private View view(ResultSet rs, int row) throws SQLException {
        return new View(rs.getObject("id", UUID.class), rs.getObject("system_id", UUID.class),
                rs.getObject("environment_id", UUID.class), rs.getString("name"), rs.getString("host"),
                rs.getInt("port"), rs.getInt("interval_seconds"), rs.getInt("timeout_ms"),
                rs.getBoolean("enabled"), MonitorState.valueOf(rs.getString("state")),
                rs.getInt("consecutive_failures"), rs.getInt("consecutive_successes"),
                instant(rs, "last_checked_at"), (Integer) rs.getObject("last_response_time_ms"),
                rs.getString("last_result"), rs.getString("last_error"), instant(rs, "next_run_at"),
                instant(rs, "created_at"), instant(rs, "updated_at"));
    }
    private Instant instant(ResultSet rs, String column) throws SQLException { var value = rs.getTimestamp(column); return value == null ? null : value.toInstant(); }
    private String truncate(String value) { return value == null ? null : value.substring(0, Math.min(500, value.length())); }
    private ApiException notFound() { return new ApiException(HttpStatus.NOT_FOUND, "tcp_monitor_not_found", "Monitor TCP não encontrado."); }

    public record Input(UUID systemId, UUID environmentId, String name, String host, int port,
            int intervalSeconds, int timeoutMs, boolean enabled) {}
    public record View(UUID id, UUID systemId, UUID environmentId, String name, String host, int port,
            int intervalSeconds, int timeoutMs, boolean enabled, MonitorState state,
            int consecutiveFailures, int consecutiveSuccesses, Instant lastCheckedAt,
            Integer lastResponseTimeMs, String lastResult, String lastError, Instant nextRunAt,
            Instant createdAt, Instant updatedAt) {}
    public record PageResult(List<View> content, int number, int size, long totalElements, int totalPages) {}
    public record Transition(UUID organizationId, UUID systemId, UUID monitorId, String name,
            MonitorState previous, MonitorState current) {}
    private record Snapshot(UUID organizationId, UUID systemId, String name, MonitorState state,
            int failures, int successes, int intervalSeconds) {}
}
