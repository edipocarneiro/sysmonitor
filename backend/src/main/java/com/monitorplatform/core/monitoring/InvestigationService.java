package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.web.ApiException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

/** A page of sources, their registered relationships and observations on a common time axis. */
@Service
public class InvestigationService {
    static final int PAGE_SIZE = 8;
    static final int LINK_LIMIT = 64;
    static final int INCIDENT_LIMIT = 80;

    private final NamedParameterJdbcTemplate jdbc;
    private final ClickHouseClient history;
    private final ClickHouseProperties config;
    private final ObjectMapper mapper;

    public InvestigationService(NamedParameterJdbcTemplate jdbc, ClickHouseClient history,
            ClickHouseProperties config, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.history = history;
        this.config = config;
        this.mapper = mapper;
    }

    public record Source(UUID id, String kind, String name, UUID environmentId, String environment,
                         UUID systemId, String system, boolean enabled) {}
    public record Deployment(UUID environmentId, String environment, UUID systemId, String system,
                             UUID serverId, String server) {}
    public record Incident(UUID id, UUID sourceId, UUID systemId, String title, String severity,
                           Instant startedAt, Instant resolvedAt) {}
    public record Sample(UUID sourceId, String kind, int slot, long count, long failures,
                         double value, long lastMs, Long firstFailureMs) {}
    public record Window(Instant from, Instant to, int stepSeconds, int slots) {}
    public record Result(Window window, int page, boolean hasNext, List<Source> sources,
                         List<Deployment> deployments, boolean moreDeployments,
                         List<Incident> incidents, boolean moreIncidents, boolean historyAvailable,
                         List<Sample> samples) {}

    static Window window(String period, Instant end, Instant now) {
        int minutes = switch (period) {
            case "15m" -> 15;
            case "1h" -> 60;
            case "6h" -> 360;
            case "24h" -> 1440;
            case "7d" -> 10080;
            default -> throw invalid();
        };
        int step = switch (period) {
            case "6h" -> 300;
            case "24h" -> 900;
            case "7d" -> 7200;
            default -> 60;
        };
        if (end != null && (end.isAfter(now.plusSeconds(60)) || end.isBefore(now.minusSeconds(180L * 86400)))) {
            throw invalid();
        }
        Instant to = Instant.ofEpochMilli(end == null || end.isAfter(now) ? now.toEpochMilli() : end.toEpochMilli());
        return new Window(to.minusSeconds(minutes * 60L), to, step, minutes * 60 / step);
    }

    private static ApiException invalid() {
        return new ApiException(HttpStatus.BAD_REQUEST, "investigation_invalid",
                "Confira o período, a página e os filtros da investigação.");
    }

    private static final String SOURCES = """
            WITH probes AS (
              SELECT id, 'HTTP' kind, name, environment_id, enabled, state
              FROM http_monitors WHERE organization_id=:org
              UNION ALL SELECT id,'TCP',name,environment_id,enabled,state
              FROM tcp_monitors WHERE organization_id=:org
              UNION ALL SELECT id,'HEARTBEAT',name,environment_id,enabled,state
              FROM heartbeat_monitors WHERE organization_id=:org
              UNION ALL SELECT id,'EVENT',name,id,enabled,'UNKNOWN'
              FROM environments WHERE organization_id=:org
            ), sources AS (
              SELECT p.id,p.kind,p.name,e.id environment_id,e.name environment_name,
                     s.id system_id,s.name system_name,p.enabled,p.state
              FROM probes p
              JOIN environments e ON e.id=p.environment_id AND e.organization_id=:org
              JOIN monitored_systems s ON s.id=e.system_id AND s.organization_id=:org
              WHERE s.status='ACTIVE' AND (:allSystems OR s.id=:system)
                AND (:allServers OR EXISTS (
                  SELECT 1 FROM environment_deployments d
                  WHERE d.organization_id=:org AND d.server_id=:server AND d.environment_id=e.id))
              UNION ALL
              SELECT m.id,'SERVER',m.name,NULL,NULL,NULL,NULL,
                     m.status='ACTIVE' AND m.monitoring_method='AGENT','UNKNOWN'
              FROM monitored_servers m WHERE m.organization_id=:org AND m.status<>'ARCHIVED'
                AND (:allServers OR m.id=:server)
                AND (:allSystems OR EXISTS (
                  SELECT 1 FROM environment_deployments d
                  JOIN environments e ON e.id=d.environment_id AND e.organization_id=:org
                  WHERE d.organization_id=:org AND d.server_id=m.id AND e.system_id=:system))
            )
            SELECT * FROM sources
            ORDER BY (id=:focus) DESC, enabled DESC,
                     CASE WHEN state IN ('DOWN','MISSING') THEN 0 WHEN state IN ('DEGRADED','LATE') THEN 1
                          WHEN kind IN ('HTTP','TCP','HEARTBEAT') THEN 2 WHEN kind='SERVER' THEN 3 ELSE 4 END,
                     lower(name),kind,id LIMIT 9 OFFSET :offset
            """;

    private static final String LINKS = """
            SELECT e.id environment_id,e.name environment_name,s.id system_id,s.name system_name,
                   m.id server_id,m.name server_name
            FROM environment_deployments d
            JOIN environments e ON e.id=d.environment_id AND e.organization_id=:org
            JOIN monitored_systems s ON s.id=e.system_id AND s.organization_id=:org
            JOIN monitored_servers m ON m.id=d.server_id AND m.organization_id=:org
            WHERE d.organization_id=:org AND s.status='ACTIVE' AND m.status<>'ARCHIVED'
              AND (e.id IN (:ids) OR m.id IN (:ids))
              AND (:allSystems OR s.id=:system) AND (:allServers OR m.id=:server)
            ORDER BY d.primary_deployment DESC,e.id,m.id LIMIT 65
            """;

    private static final String INCIDENTS = """
            SELECT i.id,i.source_id,i.system_id,i.title,i.severity,i.started_at,i.resolved_at
            FROM incidents i WHERE i.organization_id=:org
              AND i.started_at<:to AND (i.resolved_at IS NULL OR i.resolved_at>=:from)
              AND (:allSystems OR i.system_id=:system)
              AND (:allServers OR EXISTS (
                SELECT 1 FROM environment_deployments d
                JOIN environments e ON e.id=d.environment_id AND e.organization_id=:org
                WHERE d.organization_id=:org AND d.server_id=:server AND e.system_id=i.system_id))
            ORDER BY (i.source_id=:focus) DESC,i.started_at DESC,i.id LIMIT 81
            """;

    public Result load(UUID organizationId, String period, Instant end, int page,
                       UUID system, UUID server, UUID focus) {
        if (page < 0 || page > 100000 || (system != null && server != null)) throw invalid();
        Window window = window(period, end, Instant.now());
        var params = new MapSqlParameterSource("org", organizationId)
                .addValue("allSystems", system == null).addValue("system", system)
                .addValue("allServers", server == null).addValue("server", server)
                .addValue("focus", focus).addValue("offset", page * PAGE_SIZE)
                .addValue("from", Timestamp.from(window.from())).addValue("to", Timestamp.from(window.to()));
        var rows = jdbc.query(SOURCES, params, (rs, i) -> new Source(
                rs.getObject("id", UUID.class), rs.getString("kind"), rs.getString("name"),
                rs.getObject("environment_id", UUID.class), rs.getString("environment_name"),
                rs.getObject("system_id", UUID.class), rs.getString("system_name"), rs.getBoolean("enabled")));
        var sources = rows.stream().limit(PAGE_SIZE).toList();
        var ids = sources.stream().map(s -> s.environmentId() == null ? s.id() : s.environmentId()).distinct().toList();
        List<Deployment> links = ids.isEmpty() ? List.of() : jdbc.query(LINKS, params.addValue("ids", ids),
                (rs, i) -> new Deployment(rs.getObject("environment_id", UUID.class), rs.getString("environment_name"),
                        rs.getObject("system_id", UUID.class),rs.getString("system_name"),
                        rs.getObject("server_id", UUID.class),rs.getString("server_name")));
        var incidents = jdbc.query(INCIDENTS, params, (rs, i) -> {
            Timestamp resolved = rs.getTimestamp("resolved_at");
            return new Incident(rs.getObject("id", UUID.class),rs.getObject("source_id", UUID.class),
                    rs.getObject("system_id", UUID.class),rs.getString("title"),rs.getString("severity"),
                    rs.getTimestamp("started_at").toInstant(), resolved == null ? null : resolved.toInstant());
        });
        List<Sample> samples = List.of();
        boolean available = config.isEnabled();
        if (available && !sources.isEmpty()) {
            try {
                samples = samples(organizationId, sources, window);
            } catch (RuntimeException unavailable) {
                // Inventory and incident evidence remain usable during a history outage.
                available = false;
            }
        }
        return new Result(window, page, rows.size() > PAGE_SIZE, sources,
                links.stream().limit(LINK_LIMIT).toList(), links.size() > LINK_LIMIT,
                incidents.stream().limit(INCIDENT_LIMIT).toList(), incidents.size() > INCIDENT_LIMIT,
                available, samples);
    }

    private record Series(String kind, String table, String id, String bad, String value) {}
    private static final List<Series> SERIES = List.of(
            new Series("HTTP","http_monitor_executions","monitor_id","status!='UP'","response_time_ms"),
            new Series("TCP","tcp_monitor_executions","monitor_id","status!='UP'","response_time_ms"),
            new Series("HEARTBEAT","heartbeat_receipts","monitor_id","0","1"),
            new Series("SERVER","server_metric_samples FINAL","server_id","0","cpu_usage_percent"),
            new Series("EVENT","events FINAL","environment_id","level IN ('ERROR','CRITICAL')","1"));

    List<Sample> samples(UUID org, List<Source> sources, Window window) {
        String database = config.getDatabase();
        if (database == null || !database.matches("[A-Za-z_][A-Za-z0-9_]*")) throw invalid();
        Map<String, String> parameters = new HashMap<>();
        parameters.put("org", org.toString());
        parameters.put("start", Long.toString(window.from().toEpochMilli()));
        parameters.put("end", Long.toString(window.to().toEpochMilli()));
        parameters.put("step", Long.toString(window.stepSeconds() * 1000L));
        List<String> parts = new ArrayList<>();
        for (Series series : SERIES) {
            List<String> ids = new ArrayList<>();
            for (Source source : sources) {
                if (!source.kind().equals(series.kind())) continue;
                String key = "id" + parameters.size();
                parameters.put(key, source.id().toString());
                ids.add("{" + key + ":UUID}");
            }
            if (ids.isEmpty()) continue;
            parts.add("""
                    SELECT '%s' AS kind, toString(%s) AS source,
                           intDiv(toUnixTimestamp64Milli(timestamp)-{start:Int64},{step:Int64}) AS slot,
                           count() AS observations, countIf(toUInt8(%s)) AS failures,
                           round(avg(toFloat64(%s)),2) AS reading,
                           max(toUnixTimestamp64Milli(timestamp)) AS last_ms,
                           minIf(toUnixTimestamp64Milli(timestamp),toUInt8(%s)) AS first_failure
                    FROM %s.%s WHERE organization_id={org:UUID} AND %s IN (%s)
                      AND timestamp>=fromUnixTimestamp64Milli({start:Int64})
                      AND timestamp<fromUnixTimestamp64Milli({end:Int64}) %s
                    GROUP BY source, slot
                    """.formatted(series.kind(), series.id(), series.bad(), series.value(), series.bad(),
                    database, series.table(), series.id(), String.join(",", ids),
                    series.kind().equals("EVENT") ? "AND expires_at>now64(3)" : ""));
        }
        if (parts.isEmpty()) return List.of();
        String sql = String.join(" UNION ALL ", parts) + " FORMAT JSONEachRow";
        String result = history.query(sql, parameters, config.getRequestTimeout());
        return result.lines().filter(line -> !line.isBlank()).map(mapper::readTree).map(row -> {
            long failures = row.get("failures").asLong();
            return new Sample(UUID.fromString(row.get("source").asText()), row.get("kind").asText(),
                    row.get("slot").asInt(), row.get("observations").asLong(), failures,
                    row.get("reading").asDouble(), row.get("last_ms").asLong(),
                    failures > 0 ? row.get("first_failure").asLong() : null);
        }).toList();
    }
}
