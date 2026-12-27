package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.web.ApiException;
import com.monitorplatform.core.web.RetryableApiException;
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
public class MonitorHistoryService {
    private static final int MAX_SIZE = 20;

    private final HttpMonitorRepository monitors;
    private final ClickHouseProperties properties;
    private final ClickHouseClient clickHouse;
    private final ObjectMapper mapper;

    public MonitorHistoryService(HttpMonitorRepository monitors, ClickHouseProperties properties,
            ClickHouseClient clickHouse, ObjectMapper mapper) {
        this.monitors = monitors;
        this.properties = properties;
        this.clickHouse = clickHouse;
        this.mapper = mapper;
    }

    public History recent(UUID organizationId, UUID monitorId, int size) {
        if (size < 1 || size > MAX_SIZE) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "monitor_history_size_invalid",
                    "A quantidade de leituras deve estar entre 1 e 20.");
        }
        if (monitors.findByIdAndOrganizationId(monitorId, organizationId).isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "monitor_not_found",
                    "Monitor não encontrado.");
        }
        ensureAvailable();

        String sql = """
                SELECT toString(id) AS execution_uuid,
                       toUnixTimestamp64Milli(timestamp) AS execution_timestamp_ms,
                       status, response_time_ms, http_status, error
                FROM %s.http_monitor_executions
                WHERE organization_id = {organizationId:UUID}
                  AND monitor_id = {monitorId:UUID}
                ORDER BY timestamp DESC, id DESC
                LIMIT %d
                FORMAT JSONEachRow
                """.formatted(database(), size);
        try {
            String body = clickHouse.query(sql, Map.of(
                    "organizationId", organizationId.toString(),
                    "monitorId", monitorId.toString()), properties.getRequestTimeout());
            return new History(Instant.now(), parse(body));
        } catch (ClickHouseClient.ClickHouseUnavailableException exception) {
            throw unavailable("Histórico do monitor temporariamente indisponível.");
        } catch (RuntimeException exception) {
            if (exception instanceof ApiException apiException) throw apiException;
            throw unavailable("Resposta do histórico temporariamente inválida.");
        }
    }

    private List<Execution> parse(String body) {
        if (body == null || body.isBlank()) return List.of();
        List<Execution> result = new ArrayList<>();
        for (String line : body.lines().filter(value -> !value.isBlank()).toList()) {
            JsonNode node = mapper.readTree(line);
            result.add(new Execution(
                    UUID.fromString(node.get("execution_uuid").asText()),
                    Instant.ofEpochMilli(node.get("execution_timestamp_ms").asLong()),
                    ExecutionStatus.valueOf(node.get("status").asText()),
                    node.get("response_time_ms").asInt(), integer(node, "http_status"),
                    text(node, "error")));
        }
        return result;
    }

    private void ensureAvailable() {
        if (!properties.isEnabled()) {
            throw unavailable("Histórico do monitor temporariamente indisponível.");
        }
    }

    private RetryableApiException unavailable(String message) {
        return new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "monitor_history_unavailable", message, 5);
    }

    private String database() {
        String value = properties.getDatabase();
        if (value == null || !value.matches("[A-Za-z_][A-Za-z0-9_]*")) {
            throw new IllegalStateException("Invalid ClickHouse database name");
        }
        return value;
    }

    private Integer integer(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? null : value.asInt();
    }

    private String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() || value.asText().isBlank() ? null : value.asText();
    }

    public record History(Instant generatedAt, List<Execution> executions) {}
    public record Execution(UUID id, Instant timestamp, ExecutionStatus status,
            int responseTimeMs, Integer httpStatus, String error) {}
    public enum ExecutionStatus { UP, DOWN }
}
