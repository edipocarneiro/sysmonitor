package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.inventory.InventoryService;
import com.monitorplatform.core.issues.IssueService;
import com.monitorplatform.core.monitoring.SystemOperationalRepository.IncidentInterval;
import com.monitorplatform.core.monitoring.SystemOperationalRepository.MonitorRef;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class SystemOperationalService {
    private static final int MAX_MONITORS_IN_HISTORY = 500;
    private final InventoryService inventory;
    private final ClickHouseProperties properties;
    private final ClickHouseClient clickHouse;
    private final SystemOperationalRepository repository;
    private final IssueService issues;
    private final ObjectMapper mapper;

    public SystemOperationalService(InventoryService inventory, ClickHouseProperties properties,
            ClickHouseClient clickHouse, SystemOperationalRepository repository, IssueService issues,
            ObjectMapper mapper) {
        this.inventory = inventory;
        this.properties = properties;
        this.clickHouse = clickHouse;
        this.repository = repository;
        this.issues = issues;
        this.mapper = mapper;
    }

    @Transactional(readOnly = true)
    public Summary summary(UUID organizationId, UUID systemId, String periodValue) {
        Period period = Period.from(periodValue);
        inventory.requireSystem(organizationId, systemId);
        Instant to = Instant.now();
        Instant from = to.minus(period.duration);
        List<MonitorRef> monitors = repository.monitors(organizationId, systemId);
        MonitorSummary monitorSummary = monitorSummary(monitors);
        List<IncidentInterval> incidents = repository.incidents(organizationId, systemId, from, to);
        int activeIncidents = (int) incidents.stream().filter(value -> value.resolvedAt() == null).count();
        IssueService.IssuePage recentErrors = issues.recentForSystem(organizationId, systemId, 5);

        HistoryRead history = history(organizationId, systemId, monitors, period, from, to);
        List<TrendPoint> points = buildPoints(period, from, to, history, incidents);
        long totalEvents = history.events().values().stream().mapToLong(EventBucket::total).sum();
        long errorEvents = history.events().values().stream().mapToLong(EventBucket::errors).sum();
        long monitorChecks = history.monitors().values().stream().mapToLong(MonitorBucket::checks).sum();
        long successfulChecks = history.monitors().values().stream().mapToLong(MonitorBucket::successful).sum();
        BigDecimal availability = monitorChecks == 0 ? null : percent(successfulChecks, monitorChecks);
        BigDecimal errorRate = totalEvents == 0 ? null : percent(errorEvents, totalEvents);
        Instant lastEventAt = history.events().values().stream().map(EventBucket::lastEventAt)
                .filter(value -> value != null).max(Comparator.naturalOrder()).orElse(null);

        State state = state(activeIncidents, monitorSummary);
        return new Summary(period.value, period.bucketSeconds, from, to, state, availability, errorRate, totalEvents,
                errorEvents, lastEventAt, activeIncidents, monitorSummary, history.state(), points,
                recentErrors.content());
    }

    private HistoryRead history(UUID organizationId, UUID systemId, List<MonitorRef> monitorRefs,
            Period period, Instant from, Instant to) {
        if (!properties.isEnabled()) return HistoryRead.unavailable();
        List<MonitorRef> historyMonitors = monitorRefs.stream()
                .filter(value -> !value.kind().equals("HEARTBEAT"))
                .limit(MAX_MONITORS_IN_HISTORY).toList();
        HistoryState initialState = monitorRefs.stream().filter(value -> !value.kind().equals("HEARTBEAT"))
                .count() > historyMonitors.size() ? HistoryState.PARTIAL : HistoryState.AVAILABLE;
        try {
            Map<Long, EventBucket> events = eventHistory(organizationId, systemId, period, from, to);
            Map<Long, MonitorBucket> monitors = historyMonitors.isEmpty() ? Map.of()
                    : monitorHistory(organizationId, historyMonitors, period, from, to);
            return new HistoryRead(initialState, events, monitors);
        } catch (RuntimeException exception) {
            return HistoryRead.unavailable();
        }
    }

    private Map<Long, EventBucket> eventHistory(UUID organizationId, UUID systemId, Period period,
            Instant from, Instant to) {
        String sql = """
                SELECT toUnixTimestamp(bucket) * 1000 AS bucket_ms,
                       count() AS event_count,
                       countIf(level IN ('ERROR','CRITICAL')) AS error_count,
                       toUnixTimestamp64Milli(max(timestamp)) AS last_event_ms
                FROM
                (
                  SELECT toStartOfInterval(timestamp, INTERVAL %s) AS bucket,timestamp,level
                  FROM %s.events FINAL
                  WHERE organization_id={organizationId:UUID}
                    AND system_id={systemId:UUID}
                    AND timestamp>=fromUnixTimestamp64Milli({fromMillis:Int64})
                    AND timestamp<=fromUnixTimestamp64Milli({toMillis:Int64})
                )
                GROUP BY bucket ORDER BY bucket FORMAT JSONEachRow
                """.formatted(period.intervalSql, database());
        String body = clickHouse.query(sql, Map.of(
                "organizationId", organizationId.toString(),
                "systemId", systemId.toString(),
                "fromMillis", Long.toString(from.toEpochMilli()),
                "toMillis", Long.toString(to.toEpochMilli())), properties.getRequestTimeout());
        Map<Long, EventBucket> result = new HashMap<>();
        for (JsonNode node : lines(body)) {
            long bucket = node.get("bucket_ms").asLong();
            result.put(bucket, new EventBucket(node.get("event_count").asLong(),
                    node.get("error_count").asLong(),
                    Instant.ofEpochMilli(node.get("last_event_ms").asLong())));
        }
        return result;
    }

    private Map<Long, MonitorBucket> monitorHistory(UUID organizationId,
            List<MonitorRef> monitors, Period period, Instant from, Instant to) {
        Map<String, String> parameters = new LinkedHashMap<>();
        parameters.put("organizationId", organizationId.toString());
        parameters.put("fromMillis", Long.toString(from.toEpochMilli()));
        parameters.put("toMillis", Long.toString(to.toEpochMilli()));
        List<String> unions = new ArrayList<>();
        addMonitorUnion(unions, parameters, monitors, "HTTP", "http_monitor_executions", "http");
        addMonitorUnion(unions, parameters, monitors, "TCP", "tcp_monitor_executions", "tcp");
        String sql = """
                SELECT toUnixTimestamp(bucket) * 1000 AS bucket_ms,
                       count() AS check_count,
                       countIf(status='UP') AS successful_count,
                       round(avg(response_time_ms),2) AS latency_ms
                FROM
                (
                  SELECT toStartOfInterval(timestamp, INTERVAL %s) AS bucket,status,response_time_ms
                  FROM
                  (
                    %s
                  )
                )
                GROUP BY bucket ORDER BY bucket FORMAT JSONEachRow
                """.formatted(period.intervalSql, String.join(" UNION ALL ", unions));
        String body = clickHouse.query(sql, parameters, properties.getRequestTimeout());
        Map<Long, MonitorBucket> result = new HashMap<>();
        for (JsonNode node : lines(body)) {
            result.put(node.get("bucket_ms").asLong(), new MonitorBucket(
                    node.get("check_count").asLong(), node.get("successful_count").asLong(),
                    decimal(node, "latency_ms")));
        }
        return result;
    }

    private void addMonitorUnion(List<String> unions, Map<String, String> parameters,
            List<MonitorRef> monitors, String kind, String table, String prefix) {
        List<MonitorRef> selected = monitors.stream().filter(value -> value.kind().equals(kind)).toList();
        if (selected.isEmpty()) return;
        List<String> placeholders = new ArrayList<>();
        for (int index = 0; index < selected.size(); index++) {
            String name = prefix + index;
            placeholders.add("{" + name + ":UUID}");
            parameters.put(name, selected.get(index).id().toString());
        }
        unions.add("SELECT timestamp,status,response_time_ms FROM " + database() + "." + table
                + " WHERE organization_id={organizationId:UUID} AND monitor_id IN ("
                + String.join(",", placeholders) + ")"
                + " AND timestamp>=fromUnixTimestamp64Milli({fromMillis:Int64})"
                + " AND timestamp<=fromUnixTimestamp64Milli({toMillis:Int64})");
    }

    private List<TrendPoint> buildPoints(Period period, Instant from, Instant to,
            HistoryRead history, List<IncidentInterval> incidents) {
        long bucketMillis = period.bucketSeconds * 1000L;
        long first = Math.floorDiv(from.toEpochMilli(), bucketMillis) * bucketMillis;
        List<TrendPoint> result = new ArrayList<>();
        for (long bucket = first; bucket <= to.toEpochMilli(); bucket += bucketMillis) {
            EventBucket events = history.events().getOrDefault(bucket, EventBucket.empty());
            MonitorBucket monitors = history.monitors().getOrDefault(bucket, MonitorBucket.empty());
            Instant bucketStart = Instant.ofEpochMilli(bucket);
            Instant bucketEnd = bucketStart.plusSeconds(period.bucketSeconds);
            int active = (int) incidents.stream().filter(value -> value.startedAt().isBefore(bucketEnd)
                    && (value.resolvedAt() == null || !value.resolvedAt().isBefore(bucketStart))).count();
            result.add(new TrendPoint(bucketStart,
                    monitors.checks() == 0 ? null : percent(monitors.successful(), monitors.checks()),
                    monitors.latencyMs(), events.total(), events.errors(), active,
                    monitors.checks()));
        }
        return result;
    }

    private MonitorSummary monitorSummary(List<MonitorRef> monitors) {
        int up = 0, degraded = 0, down = 0, noData = 0;
        for (MonitorRef monitor : monitors) {
            switch (monitor.state()) {
                case "UP", "OK" -> up++;
                case "DEGRADED", "LATE" -> degraded++;
                case "DOWN", "MISSING" -> down++;
                default -> noData++;
            }
        }
        return new MonitorSummary(monitors.size(), up, degraded, down, noData);
    }

    private State state(int activeIncidents, MonitorSummary monitors) {
        if (monitors.down() > 0) return State.DOWN;
        if (activeIncidents > 0 || monitors.degraded() > 0) return State.DEGRADED;
        if (monitors.total() > 0 && monitors.noData() == 0) return State.HEALTHY;
        return State.NO_DATA;
    }

    private List<JsonNode> lines(String body) {
        if (body == null || body.isBlank()) return List.of();
        return body.lines().filter(value -> !value.isBlank()).map(mapper::readTree).toList();
    }

    private BigDecimal decimal(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? null : value.decimalValue();
    }

    private BigDecimal percent(long numerator, long denominator) {
        return BigDecimal.valueOf(numerator).multiply(BigDecimal.valueOf(100))
                .divide(BigDecimal.valueOf(denominator), 2, RoundingMode.HALF_UP);
    }

    private String database() {
        String value = properties.getDatabase();
        if (value == null || !value.matches("[A-Za-z_][A-Za-z0-9_]*")) {
            throw new IllegalStateException("Invalid ClickHouse database name");
        }
        return value;
    }

    private enum Period {
        HOURS_24("24h", Duration.ofHours(24), 900, "15 MINUTE"),
        DAYS_7("7d", Duration.ofDays(7), 3600, "1 HOUR"),
        DAYS_30("30d", Duration.ofDays(30), 21600, "6 HOUR");

        private final String value;
        private final Duration duration;
        private final int bucketSeconds;
        private final String intervalSql;

        Period(String value, Duration duration, int bucketSeconds, String intervalSql) {
            this.value = value;
            this.duration = duration;
            this.bucketSeconds = bucketSeconds;
            this.intervalSql = intervalSql;
        }

        static Period from(String value) {
            for (Period period : values()) if (period.value.equals(value)) return period;
            throw new com.monitorplatform.core.web.ApiException(
                    org.springframework.http.HttpStatus.BAD_REQUEST,
                    "system_operational_period_invalid", "The period should be 24h, 7d or 30d.");
        }
    }

    public enum State { HEALTHY, DEGRADED, DOWN, NO_DATA }
    public enum HistoryState { AVAILABLE, PARTIAL, UNAVAILABLE }
    public record MonitorSummary(int total, int up, int degraded, int down, int noData) {}
    public record TrendPoint(Instant timestamp, BigDecimal availabilityPercent,
            BigDecimal latencyMs, long eventCount, long errorCount, int activeIncidents,
            long monitorChecks) {}
    public record Summary(String period, int bucketSeconds, Instant from, Instant to, State state,
            BigDecimal availabilityPercent, BigDecimal errorEventRatePercent, long totalEvents,
            long errorEvents, Instant lastEventAt, int activeIncidents, MonitorSummary monitors,
            HistoryState historyState, List<TrendPoint> points,
            List<IssueService.IssueView> recentErrors) {}

    private record EventBucket(long total, long errors, Instant lastEventAt) {
        static EventBucket empty() { return new EventBucket(0, 0, null); }
    }
    private record MonitorBucket(long checks, long successful, BigDecimal latencyMs) {
        static MonitorBucket empty() { return new MonitorBucket(0, 0, null); }
    }
    private record HistoryRead(HistoryState state, Map<Long, EventBucket> events,
            Map<Long, MonitorBucket> monitors) {
        static HistoryRead unavailable() {
            return new HistoryRead(HistoryState.UNAVAILABLE, Map.of(), Map.of());
        }
    }
}
