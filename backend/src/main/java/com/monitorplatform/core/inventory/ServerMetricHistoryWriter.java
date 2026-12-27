package com.monitorplatform.core.inventory;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.web.RetryableApiException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

@Component
public class ServerMetricHistoryWriter {
    private final ClickHouseProperties properties;
    private final ClickHouseClient clickHouse;
    private final ObjectMapper mapper;

    public ServerMetricHistoryWriter(ClickHouseProperties properties, ClickHouseClient clickHouse,
            ObjectMapper mapper) {
        this.properties = properties;
        this.clickHouse = clickHouse;
        this.mapper = mapper;
    }

    public void write(MonitoredServer server, AgentTelemetryService.TelemetryInput input) {
        if (!properties.isEnabled()) return;

        UUID sampleId = UUID.nameUUIDFromBytes(
                (server.getId() + ":" + input.collectedAt()).getBytes(StandardCharsets.UTF_8));
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("sample_id", sampleId);
        row.put("organization_id", server.getOrganizationId());
        row.put("server_id", server.getId());
        row.put("timestamp", input.collectedAt().toString());
        row.put("cpu_usage_percent", input.cpuUsagePercent());
        row.put("memory_total_bytes", input.memoryTotalBytes());
        row.put("memory_available_bytes", input.memoryAvailableBytes());
        row.put("disk_total_bytes", input.diskTotalBytes());
        row.put("disk_available_bytes", input.diskAvailableBytes());
        row.put("uptime_seconds", input.uptimeSeconds());
        row.put("load_average_1m", input.loadAverage1m());
        row.put("load_average_5m", input.loadAverage5m());
        row.put("load_average_15m", input.loadAverage15m());
        row.put("received_at", Instant.now().toString());

        try {
            clickHouse.insertJsonEachRow(
                    "INSERT INTO " + database() + ".server_metric_samples FORMAT JSONEachRow",
                    mapper.writeValueAsString(row), true, sampleId.toString());
        } catch (ClickHouseClient.ClickHouseUnavailableException exception) {
            throw new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "server_metric_ingestion_unavailable",
                    "O histórico de métricas está temporariamente indisponível.", 5);
        } catch (JacksonException exception) {
            throw new IllegalStateException("Unable to serialize server metric sample", exception);
        }
    }

    private String database() {
        String value = properties.getDatabase();
        if (value == null || !value.matches("[A-Za-z_][A-Za-z0-9_]*")) {
            throw new IllegalStateException("Invalid ClickHouse database name");
        }
        return value;
    }
}
