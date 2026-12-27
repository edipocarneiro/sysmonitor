package com.monitorplatform.core.monitoring;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class SystemOperationalRepository {
    private final JdbcTemplate jdbc;

    public SystemOperationalRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    List<MonitorRef> monitors(UUID organizationId, UUID systemId) {
        return jdbc.query("""
                SELECT id,'HTTP' AS kind,state FROM http_monitors
                WHERE organization_id=? AND system_id=? AND enabled=TRUE
                UNION ALL
                SELECT id,'TCP' AS kind,state FROM tcp_monitors
                WHERE organization_id=? AND system_id=? AND enabled=TRUE
                UNION ALL
                SELECT id,'HEARTBEAT' AS kind,state FROM heartbeat_monitors
                WHERE organization_id=? AND system_id=? AND enabled=TRUE
                ORDER BY kind,id
                """, (rs, row) -> new MonitorRef(rs.getObject("id", UUID.class),
                        rs.getString("kind"), rs.getString("state")),
                organizationId, systemId, organizationId, systemId, organizationId, systemId);
    }

    List<IncidentInterval> incidents(UUID organizationId, UUID systemId, Instant from,
            Instant to) {
        return jdbc.query("""
                SELECT started_at,resolved_at FROM incidents
                WHERE organization_id=? AND system_id=? AND started_at<=?
                  AND (resolved_at IS NULL OR resolved_at>=?)
                ORDER BY started_at
                """, this::incident, organizationId, systemId, java.sql.Timestamp.from(to),
                java.sql.Timestamp.from(from));
    }

    private IncidentInterval incident(ResultSet rs, int row) throws SQLException {
        var resolved = rs.getTimestamp("resolved_at");
        return new IncidentInterval(rs.getTimestamp("started_at").toInstant(),
                resolved == null ? null : resolved.toInstant());
    }

    record MonitorRef(UUID id, String kind, String state) {}
    record IncidentInterval(Instant startedAt, Instant resolvedAt) {}
}
