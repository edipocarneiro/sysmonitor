package com.monitorplatform.core.inventory;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class ServerMetricHistoryWriterTests {
    @Test
    void writesTenantScopedSampleWithStableDeduplicationToken() {
        ClickHouseProperties properties = new ClickHouseProperties();
        properties.setEnabled(true);
        ClickHouseClient clickHouse = mock(ClickHouseClient.class);
        MonitoredServer server = new MonitoredServer(java.util.UUID.randomUUID(),
                "Servidor", "srv01", "Linux", "10.0.0.1");
        Instant timestamp = Instant.parse("2026-08-25T12:00:00Z");
        AgentTelemetryService.TelemetryInput input = input(timestamp);
        ServerMetricHistoryWriter writer = new ServerMetricHistoryWriter(
                properties, clickHouse, new ObjectMapper());

        writer.write(server, input);
        writer.write(server, input);

        verify(clickHouse, times(2)).insertJsonEachRow(
                contains("server_metric_samples"),
                argThat(json -> json.contains(server.getOrganizationId().toString())
                        && json.contains(server.getId().toString())
                        && json.contains("\"cpu_usage_percent\":18.25")),
                eq(true), sameStringTwice());
    }

    private String sameStringTwice() {
        return argThat(new org.mockito.ArgumentMatcher<>() {
            private String first;
            @Override public boolean matches(String value) {
                if (first == null) first = value;
                return first.equals(value);
            }
        });
    }

    private AgentTelemetryService.TelemetryInput input(Instant timestamp) {
        return new AgentTelemetryService.TelemetryInput("srv01", "Linux", "1", "0.2.1",
                timestamp, new BigDecimal("18.25"), 16_000, 8_000, 100_000, 40_000,
                12_000, new BigDecimal("0.5"), new BigDecimal("0.4"),
                new BigDecimal("0.3"), List.of(), List.of());
    }
}
