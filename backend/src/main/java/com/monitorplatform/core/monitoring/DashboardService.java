package com.monitorplatform.core.monitoring;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DashboardService {
    private final JdbcTemplate jdbc;
    public DashboardService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    // Each branch uses the authorized organization ID supplied by its caller.
    private static final String SOURCES = """
            SELECT id, name, 'HTTP' AS kind, enabled, state, last_checked_at AS observed,
                   last_checked_at >= CURRENT_TIMESTAMP - make_interval(secs => GREATEST(interval_seconds * 3, 300)) AS fresh
              FROM http_monitors WHERE organization_id = %1$s
            UNION ALL
            SELECT id, name, 'TCP', enabled, state, last_checked_at,
                   last_checked_at >= CURRENT_TIMESTAMP - make_interval(secs => GREATEST(interval_seconds * 3, 300))
              FROM tcp_monitors WHERE organization_id = %1$s
            UNION ALL
            SELECT id, name, 'HEARTBEAT', enabled, state, last_received_at, state = 'OK'
              FROM heartbeat_monitors WHERE organization_id = %1$s
            UNION ALL
            SELECT id, name, 'AGENT', true, NULL, telemetry_collected_at,
                   telemetry_collected_at >= CURRENT_TIMESTAMP - INTERVAL '12 hours'
              FROM monitored_servers WHERE organization_id = %1$s AND status='ACTIVE' AND monitoring_method='AGENT'
            """;

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public TenantSummary summarizeTenant(UUID id, IncidentReview.Selection selection) {
        var summary = summarize(List.of(id), selection);
        // All counts include every matching row. Only the first five coverage gaps per kind are returned.
        var sql = """
                WITH sources AS (%s), ranked AS (
                  SELECT *, enabled AND fresh IS NOT TRUE AS pending,
                    count(*) OVER w AS configured,
                    count(*) FILTER (WHERE enabled) OVER w AS enabled_count,
                    count(*) FILTER (WHERE enabled AND state IN ('DOWN','MISSING')) OVER w AS down,
                    count(*) FILTER (WHERE enabled AND state IN ('DEGRADED','LATE')) OVER w AS degraded,
                    count(*) FILTER (WHERE enabled AND fresh IS NOT TRUE) OVER w AS gaps,
                    row_number() OVER (PARTITION BY kind ORDER BY (enabled AND fresh IS NOT TRUE) DESC,
                                      observed NULLS FIRST, name, id) AS position
                  FROM sources WINDOW w AS (PARTITION BY kind)
                )
                SELECT * FROM ranked WHERE position = 1 OR (pending AND position <= 5)
                ORDER BY kind, position
                """.formatted(SOURCES.formatted("?"));
        var groups = new LinkedHashMap<String, SourceGroup>();
        jdbc.query(sql, (RowCallbackHandler) rs -> {
            var kind = rs.getString("kind");
            var group = groups.get(kind);
            if (group == null) {
                group = new SourceGroup(kind, rs.getLong("configured"), rs.getLong("enabled_count"), rs.getLong("down"),
                        rs.getLong("degraded"), rs.getLong("gaps"), new ArrayList<>());
                groups.put(kind, group);
            }
            if (rs.getBoolean("pending")) {
                var observed = rs.getTimestamp("observed");
                group.pendingSources().add(new PendingSource(rs.getObject("id", UUID.class),
                        rs.getString("name"), observed == null ? null : observed.toInstant()));
            }
        }, id, id, id, id);
        return new TenantSummary(summary, List.copyOf(groups.values()));
    }

    public IncidentReview.History history(UUID org, UUID incident, IncidentReview.Selection selection, Instant to) {
        return IncidentReview.history(jdbc, org, incident, selection, to);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Summary summarize(Collection<UUID> organizationIds, IncidentReview.Selection selection) {
        Instant generatedAt = Instant.now();
        var review = IncidentReview.read(jdbc, organizationIds, generatedAt, selection);
        if (organizationIds.isEmpty()) {
            return new Summary(generatedAt, List.of(), List.of(), List.of(), List.of(), review);
        }
        String marks = String.join(",", Collections.nCopies(organizationIds.size(), "?"));
        Object[] args = organizationIds.toArray();
        String organizationSql = """
                SELECT o.id, o.slug, o.display_name,
                  (SELECT count(*) FROM monitored_systems s WHERE s.organization_id=o.id AND s.status='ACTIVE') systems,
                  (SELECT count(*) FROM monitored_servers s WHERE s.organization_id=o.id AND s.status<>'ARCHIVED') servers,
                  (SELECT count(*) FROM issues i WHERE i.organization_id=o.id AND i.status='OPEN') open_issues,
                  (SELECT count(*) FROM incidents i WHERE i.organization_id=o.id AND i.status IN ('OPEN','ACKNOWLEDGED')) open_incidents,
                  (SELECT COALESCE(sum(i.retained_occurrences),0) FROM issues i WHERE i.organization_id=o.id AND i.status='OPEN') retained_occurrences,
                  c.monitors_total, c.monitors_down, c.monitors_degraded, c.signal_sources_total,
                  c.signal_sources_fresh, c.signal_sources_stale, c.signal_sources_missing,
                  GREATEST(c.last_observed,
                    (SELECT max(i.last_seen) FROM issues i WHERE i.organization_id=o.id)
                  ) latest_signal_at
                FROM organizations o CROSS JOIN LATERAL (
                    SELECT count(*) FILTER (WHERE kind <> 'AGENT') AS monitors_total,
                      count(*) FILTER (WHERE enabled AND state IN ('DOWN','MISSING')) AS monitors_down,
                      count(*) FILTER (WHERE enabled AND state IN ('DEGRADED','LATE')) AS monitors_degraded,
                      count(*) FILTER (WHERE enabled) AS signal_sources_total,
                      count(*) FILTER (WHERE enabled AND fresh) AS signal_sources_fresh,
                      count(*) FILTER (WHERE enabled AND fresh IS NOT TRUE AND observed IS NOT NULL) AS signal_sources_stale,
                      count(*) FILTER (WHERE enabled AND fresh IS NOT TRUE AND observed IS NULL) AS signal_sources_missing,
                      max(observed) FILTER (WHERE enabled) AS last_observed
                    FROM (%s) sources
                  ) c WHERE o.id IN (%s) ORDER BY o.display_name
                """.formatted(SOURCES.formatted("o.id"), marks);
        List<OrganizationHealth> organizations = jdbc.query(organizationSql, this::health, args);
        String issueSql = """
                SELECT i.id, i.organization_id, o.display_name, i.title, i.main_frame, i.retained_occurrences,
                       i.last_seen, s.name system_name, e.name environment_name
                FROM issues i JOIN organizations o ON o.id=i.organization_id
                JOIN monitored_systems s ON s.id=i.system_id AND s.organization_id=i.organization_id
                JOIN environments e ON e.id=i.environment_id AND e.organization_id=i.organization_id
                WHERE i.organization_id IN (%s) AND i.status='OPEN'
                ORDER BY i.retained_occurrences DESC, i.last_seen DESC LIMIT 5
                """.formatted(marks);
        List<IssueFailure> issues = jdbc.query(issueSql, this::issue, args);
        String monitorSql = """
                SELECT m.id, m.organization_id, o.display_name, m.name, m.state, m.last_error,
                       m.last_checked_at, s.name system_name, e.name environment_name
                FROM http_monitors m JOIN organizations o ON o.id=m.organization_id
                JOIN monitored_systems s ON s.id=m.system_id AND s.organization_id=m.organization_id
                JOIN environments e ON e.id=m.environment_id AND e.organization_id=m.organization_id
                WHERE m.organization_id IN (%s) AND m.enabled AND m.state IN ('DOWN','DEGRADED')
                ORDER BY CASE m.state WHEN 'DOWN' THEN 0 ELSE 1 END, m.last_checked_at DESC NULLS LAST LIMIT 5
                """.formatted(marks);
        List<MonitorFailure> monitors = jdbc.query(monitorSql, this::monitor, args);
        String incidentSql = """
                SELECT i.id,i.organization_id,o.display_name,i.title,i.severity,i.status,i.started_at
                FROM incidents i JOIN organizations o ON o.id=i.organization_id
                WHERE i.organization_id IN (%s) AND i.status IN ('OPEN','ACKNOWLEDGED')
                ORDER BY CASE i.severity WHEN 'CRITICAL' THEN 0 WHEN 'ERROR' THEN 1 ELSE 2 END,i.started_at DESC LIMIT 5
                """.formatted(marks);
        List<IncidentFailure> incidents = jdbc.query(incidentSql, (rs,row) -> new IncidentFailure(
                rs.getObject("id",UUID.class),rs.getObject("organization_id",UUID.class),rs.getString("display_name"),
                rs.getString("title"),rs.getString("severity"),rs.getString("status"),rs.getTimestamp("started_at").toInstant()), args);
        return new Summary(generatedAt, organizations, issues, monitors, incidents, review);
    }
    private OrganizationHealth health(ResultSet rs, int row) throws SQLException {
        long total = rs.getLong("signal_sources_total");
        long fresh = rs.getLong("signal_sources_fresh");
        long stale = rs.getLong("signal_sources_stale");
        long missing = rs.getLong("signal_sources_missing");
        var latest = rs.getTimestamp("latest_signal_at");
        return new OrganizationHealth(
                rs.getObject("id", UUID.class), rs.getString("slug"), rs.getString("display_name"),
                rs.getLong("systems"), rs.getLong("servers"), rs.getLong("open_issues"), rs.getLong("open_incidents"),
                rs.getLong("retained_occurrences"), rs.getLong("monitors_total"),
                rs.getLong("monitors_down"), rs.getLong("monitors_degraded"),
                new SignalCoverage(total, fresh, stale, missing,
                        latest == null ? null : latest.toInstant(), coverageState(total, fresh, stale)));
    }
    private IssueFailure issue(ResultSet rs, int row) throws SQLException { return new IssueFailure(
            rs.getObject("id", UUID.class), rs.getObject("organization_id", UUID.class), rs.getString("display_name"),
            rs.getString("title"), rs.getString("main_frame"), rs.getLong("retained_occurrences"),
            rs.getTimestamp("last_seen").toInstant(), rs.getString("system_name"), rs.getString("environment_name")); }
    private MonitorFailure monitor(ResultSet rs, int row) throws SQLException { var stamp=rs.getTimestamp("last_checked_at"); return new MonitorFailure(
            rs.getObject("id", UUID.class), rs.getObject("organization_id", UUID.class), rs.getString("display_name"),
            rs.getString("name"), MonitorState.valueOf(rs.getString("state")), rs.getString("last_error"),
            stamp == null ? null : stamp.toInstant(), rs.getString("system_name"), rs.getString("environment_name")); }
    private SignalCoverageState coverageState(long total, long fresh, long stale) {
        if (total == 0) return SignalCoverageState.NO_DATA;
        if (fresh == total) return SignalCoverageState.CURRENT;
        if (fresh > 0) return SignalCoverageState.PARTIAL;
        return stale > 0 ? SignalCoverageState.STALE : SignalCoverageState.NO_DATA;
    }

    public record TenantSummary(@JsonUnwrapped Summary summary,
            List<SourceGroup> sourceGroups) {}
    public record SourceGroup(String kind, long configured, long enabled, long down, long degraded, long gaps,
            List<PendingSource> pendingSources) {}
    public record PendingSource(UUID id, String name, Instant lastObservedAt) {}
    public record Summary(Instant generatedAt, List<OrganizationHealth> organizations,
            List<IssueFailure> topIssues, List<MonitorFailure> topMonitors, List<IncidentFailure> topIncidents,
            IncidentReview review) {}
    public record OrganizationHealth(UUID id, String slug, String displayName, long systems, long servers,
            long openIssues, long openIncidents, long retainedOccurrences, long monitorsTotal, long monitorsDown,
            long monitorsDegraded, SignalCoverage signalCoverage) {}
    public record SignalCoverage(long total, long fresh, long stale, long missing,
            Instant latestSignalAt, SignalCoverageState state) {}
    public enum SignalCoverageState { CURRENT, PARTIAL, STALE, NO_DATA }
    public record IssueFailure(UUID id, UUID organizationId, String organizationName, String title,
            String mainFrame, long retainedOccurrences, Instant lastSeen, String systemName, String environmentName) {}
    public record MonitorFailure(UUID id, UUID organizationId, String organizationName, String name,
            MonitorState state, String lastError, Instant lastCheckedAt, String systemName, String environmentName) {}
    public record IncidentFailure(UUID id,UUID organizationId,String organizationName,String title,
            String severity,String status,Instant startedAt) {}
}
