package com.monitorplatform.core.monitoring;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.monitorplatform.core.events.*;
import com.monitorplatform.core.shared.UuidV7;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class MonitorHistoryWriter {
    private static final Logger LOGGER = LoggerFactory.getLogger(MonitorHistoryWriter.class);
    private final ClickHouseProperties properties; private final ClickHouseClient client; private final ObjectMapper mapper;
    public MonitorHistoryWriter(ClickHouseProperties properties, ClickHouseClient client, ObjectMapper mapper) {
        this.properties = properties; this.client = client; this.mapper = mapper;
    }
    public void write(HttpMonitor monitor, HttpMonitorExecutor.Result result, Instant timestamp) {
        if (!properties.isEnabled()) return;
        Map<String, Object> row = new LinkedHashMap<>(); row.put("id", UuidV7.randomUuid());
        row.put("organization_id", monitor.getOrganizationId()); row.put("monitor_id", monitor.getId());
        row.put("timestamp", timestamp.toString()); row.put("status", result.success() ? "UP" : "DOWN");
        row.put("response_time_ms", result.responseTimeMs()); row.put("http_status", result.httpStatus());
        row.put("error", result.error());
        try {
            client.insertJsonEachRow("INSERT INTO " + database() + ".http_monitor_executions FORMAT JSONEachRow",
                    mapper.writeValueAsString(row), false, null);
        } catch (JacksonException | ClickHouseClient.ClickHouseUnavailableException exception) {
            LOGGER.warn("Monitor execution history unavailable; current state remains recorded");
        }
    }
    private String database() {
        String value = properties.getDatabase();
        if (value == null || !value.matches("[A-Za-z_][A-Za-z0-9_]*")) throw new IllegalStateException("Invalid database");
        return value;
    }
}
