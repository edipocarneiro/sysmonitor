package com.monitorplatform.core.inventory;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.web.ApiException;
import com.monitorplatform.core.web.RetryableApiException;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class ServerMetricHistoryService {
    private final InventoryService inventory;
    private final ClickHouseProperties properties;
    private final ClickHouseClient clickHouse;
    private final ObjectMapper mapper;

    public ServerMetricHistoryService(InventoryService inventory, ClickHouseProperties properties,
            ClickHouseClient clickHouse, ObjectMapper mapper) {
        this.inventory = inventory;
        this.properties = properties;
        this.clickHouse = clickHouse;
        this.mapper = mapper;
    }

    public History history(UUID organizationId, UUID serverId, String periodValue) {
        Period period = Period.from(periodValue);
        inventory.requireServer(organizationId, serverId);
        if (!properties.isEnabled()) throw unavailable();

        Instant to = Instant.now();
        Instant from = to.minus(period.duration);
        String sql = """
                SELECT toUnixTimestamp(bucket) * 1000 AS metric_timestamp_ms,
                       round(avg(cpu_usage_percent), 2) AS cpu_usage_percent,
                       round(avg(if(memory_total_bytes = 0, NULL,
                           100.0 * (memory_total_bytes - memory_available_bytes) / memory_total_bytes)), 2)
                           AS memory_usage_percent,
                       round(avg(if(disk_total_bytes = 0, NULL,
                           100.0 * (disk_total_bytes - disk_available_bytes) / disk_total_bytes)), 2)
                           AS disk_usage_percent,
                       round(avg(load_average_1m), 2) AS load_average_1m,
                       max(uptime_seconds) AS uptime_seconds,
                       count() AS sample_count
                FROM
                (
                    SELECT toStartOfInterval(timestamp, INTERVAL %s) AS bucket,
                           cpu_usage_percent, memory_total_bytes, memory_available_bytes,
                           disk_total_bytes, disk_available_bytes, load_average_1m, uptime_seconds
                    FROM %s.server_metric_samples FINAL
                    WHERE organization_id = {organizationId:UUID}
                      AND server_id = {serverId:UUID}
                      AND timestamp >= fromUnixTimestamp64Milli({fromMillis:Int64})
                      AND timestamp <= fromUnixTimestamp64Milli({toMillis:Int64})
                )
                GROUP BY bucket
                ORDER BY bucket ASC
                FORMAT JSONEachRow
                """.formatted(period.intervalSql, database());
        try {
            String body = clickHouse.query(sql, Map.of(
                    "organizationId", organizationId.toString(),
                    "serverId", serverId.toString(),
                    "fromMillis", Long.toString(from.toEpochMilli()),
                    "toMillis", Long.toString(to.toEpochMilli())), properties.getRequestTimeout());
            return new History(period.value, from, to, period.bucketSeconds, parse(body));
        } catch (ClickHouseClient.ClickHouseUnavailableException exception) {
            throw unavailable();
        } catch (RuntimeException exception) {
            if (exception instanceof ApiException apiException) throw apiException;
            throw unavailable();
        }
    }

    private List<Point> parse(String body) {
        if (body == null || body.isBlank()) return List.of();
        List<Point> points = new ArrayList<>();
        for (String line : body.lines().filter(value -> !value.isBlank()).toList()) {
            JsonNode node = mapper.readTree(line);
            points.add(new Point(
                    Instant.ofEpochMilli(node.get("metric_timestamp_ms").asLong()),
                    decimal(node, "cpu_usage_percent"),
                    decimal(node, "memory_usage_percent"),
                    decimal(node, "disk_usage_percent"),
                    decimal(node, "load_average_1m"),
                    node.get("uptime_seconds").asLong(),
                    node.get("sample_count").asInt()));
        }
        return points;
    }

    private BigDecimal decimal(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? null : value.decimalValue();
    }

    private RetryableApiException unavailable() {
        return new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "server_metric_history_unavailable",
                "O histórico de métricas está temporariamente indisponível.", 5);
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
            for (Period period : values()) {
                if (period.value.equals(value)) return period;
            }
            throw new ApiException(HttpStatus.BAD_REQUEST, "server_metric_period_invalid",
                    "O período deve ser 24h, 7d ou 30d.");
        }
    }

    public record History(String period, Instant from, Instant to, int bucketSeconds,
            List<Point> points) {}
    public record Point(Instant timestamp, BigDecimal cpuUsagePercent,
            BigDecimal memoryUsagePercent, BigDecimal diskUsagePercent,
            BigDecimal loadAverage1m, long uptimeSeconds, int sampleCount) {}
}
