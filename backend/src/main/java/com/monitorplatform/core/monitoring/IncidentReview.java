package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.web.ApiException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;

/** Incidents overlapping the period, including those already open at the left boundary. */
public record IncidentReview(Instant from, Instant to, long total, long active, long critical,
        long activeCritical, long errors, long longestCriticalMs, long groupCount, int page,
        int pageSize, List<Problem> problems) {
    static final int SIZE = 5;

    public record Problem(UUID organizationId, UUID systemId, String systemName, String sourceType,
            UUID sourceId, String severity, long occurrences, long longestMs, Occurrence latest) {}

    public record Occurrence(UUID id, String title, String status, Instant startedAt, Instant resolvedAt) {}
    public record History(int page, boolean hasNext, List<Occurrence> items) {}

    public record Selection(String period, String filter, int page) {
        public Selection {
            if (!List.of("1h", "24h", "7d").contains(period)
                    || !List.of("all", "active", "critical", "resolved").contains(filter)
                    || page < 0 || page > 100_000) throw invalid();
        }

        Instant from(Instant to) {
            return to.minus(switch (period) {
                case "1h" -> Duration.ofHours(1);
                case "7d" -> Duration.ofDays(7);
                default -> Duration.ofDays(1);
            });
        }
    }

    private static ApiException invalid() {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_incident_review",
                "Confira o período, o filtro e a página de incidentes.");
    }

    private static final String FILTER = """
            AND CASE CAST(? AS text)
                   WHEN 'active' THEN i.status <> 'RESOLVED'
                   WHEN 'critical' THEN i.severity = 'CRITICAL'
                   WHEN 'resolved' THEN i.status = 'RESOLVED'
                   ELSE true END
            """;

    // Aggregate the whole authorized period before filtering or paging the problem list.
    private static final String REVIEW = """
            WITH incidents_in_period AS (
              SELECT i.id, i.organization_id, i.system_id, i.problem_key, i.source_type, i.source_id,
                     i.title, i.severity, i.status, i.started_at, i.resolved_at,
                     greatest(0, round(extract(epoch FROM
                       (coalesce(i.resolved_at, CAST(? AS timestamptz)) - i.started_at)) * 1000))::bigint duration_ms
              FROM incidents i
              WHERE i.organization_id IN (%s) AND i.started_at <= ?
                AND (i.status <> 'RESOLVED' OR i.resolved_at > ?)
            ), totals AS (
              SELECT count(*) total, count(*) FILTER (WHERE status <> 'RESOLVED') active,
                     count(*) FILTER (WHERE severity='CRITICAL') critical,
                     count(*) FILTER (WHERE severity='CRITICAL' AND status <> 'RESOLVED') active_critical,
                     count(*) FILTER (WHERE severity='ERROR') errors,
                     coalesce(max(duration_ms) FILTER (WHERE severity='CRITICAL'),0) longest_critical_ms
                FROM incidents_in_period
            ), ranked AS (
              SELECT i.*, count(*) OVER g occurrences, max(duration_ms) OVER g longest_ms,
                     row_number() OVER (g ORDER BY (status <> 'RESOLVED') DESC, started_at DESC, id) position
              FROM incidents_in_period i WHERE true %s
              WINDOW g AS (PARTITION BY organization_id, system_id, problem_key, source_type, source_id, severity)
            ), problems AS (
              SELECT * FROM ranked WHERE position=1
            )
            SELECT totals.*, (SELECT count(*) FROM problems) group_count, p.*, s.name system_name
              FROM totals LEFT JOIN (
                SELECT * FROM problems
                 ORDER BY (status <> 'RESOLVED') DESC,
                          CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'ERROR' THEN 1 ELSE 2 END,
                          longest_ms DESC, occurrences DESC, started_at DESC, id
                 LIMIT ? OFFSET ?
              ) p ON true
              LEFT JOIN monitored_systems s ON s.organization_id=p.organization_id AND s.id=p.system_id
             ORDER BY (p.status <> 'RESOLVED') DESC,
                      CASE p.severity WHEN 'CRITICAL' THEN 0 WHEN 'ERROR' THEN 1 ELSE 2 END,
                      p.longest_ms DESC, p.occurrences DESC, p.started_at DESC, p.id
            """;

    static IncidentReview read(JdbcTemplate jdbc, Collection<UUID> orgs, Instant to, Selection selection) {
        var from = selection.from(to);
        if (orgs.isEmpty()) {
            return new IncidentReview(from, to, 0, 0, 0, 0, 0, 0, 0, selection.page(), SIZE, List.of());
        }
        String marks = String.join(",", Collections.nCopies(orgs.size(), "?"));
        var args = new ArrayList<Object>();
        args.add(Timestamp.from(to));
        args.addAll(orgs);
        args.addAll(List.of(Timestamp.from(to), Timestamp.from(from), selection.filter(), SIZE, selection.page() * SIZE));
        return jdbc.query(REVIEW.formatted(marks, FILTER), (ResultSetExtractor<IncidentReview>) rs -> {
            if (!rs.next()) throw new SQLException("Missing incident totals");
            var problems = new ArrayList<Problem>();
            var result = new IncidentReview(from, to, rs.getLong("total"), rs.getLong("active"),
                    rs.getLong("critical"), rs.getLong("active_critical"), rs.getLong("errors"),
                    rs.getLong("longest_critical_ms"), rs.getLong("group_count"), selection.page(), SIZE, problems);
            do {
                if (rs.getObject("id") != null) {
                    problems.add(new Problem(rs.getObject("organization_id", UUID.class),
                            rs.getObject("system_id", UUID.class), rs.getString("system_name"),
                            rs.getString("source_type"), rs.getObject("source_id", UUID.class),
                            rs.getString("severity"), rs.getLong("occurrences"), rs.getLong("longest_ms"),
                            occurrence(rs)));
                }
            } while (rs.next());
            return result;
        }, args.toArray());
    }

    private static Occurrence occurrence(ResultSet rs) throws SQLException {
        var resolved = rs.getTimestamp("resolved_at");
        return new Occurrence(rs.getObject("id", UUID.class), rs.getString("title"), rs.getString("status"),
                rs.getTimestamp("started_at").toInstant(), resolved == null ? null : resolved.toInstant());
    }

    static History history(JdbcTemplate jdbc, UUID org, UUID incident, Selection selection, Instant to) {
        var now = Instant.now();
        if (to.isAfter(now.plusSeconds(60)) || to.isBefore(now.minus(Duration.ofDays(1)))) throw invalid();
        String sql = """
                SELECT i.id, i.title, i.status, i.started_at, i.resolved_at
                  FROM incidents a JOIN incidents i
                    ON i.organization_id=a.organization_id AND i.problem_key=a.problem_key
                   AND i.system_id IS NOT DISTINCT FROM a.system_id AND i.source_type=a.source_type
                   AND i.source_id=a.source_id AND i.severity=a.severity
                 WHERE a.organization_id=? AND a.id=? AND i.started_at <= ?
                   AND (i.status <> 'RESOLVED' OR i.resolved_at > ?) %s
                 ORDER BY (i.status <> 'RESOLVED') DESC, i.started_at DESC, i.id
                 LIMIT ? OFFSET ?
                """.formatted(FILTER);
        var items = jdbc.query(sql, (rs, row) -> occurrence(rs), org, incident, Timestamp.from(to),
                Timestamp.from(selection.from(to)), selection.filter(), SIZE + 1, selection.page() * SIZE);
        return new History(selection.page(), items.size() > SIZE, items.stream().limit(SIZE).toList());
    }
}
