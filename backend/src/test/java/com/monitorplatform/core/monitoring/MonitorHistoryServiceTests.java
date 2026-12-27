package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class MonitorHistoryServiceTests {
    @Test
    void readsRecentExecutionsInsideTenantScope() {
        HttpMonitorRepository monitors = mock(HttpMonitorRepository.class);
        ClickHouseProperties properties = new ClickHouseProperties();
        properties.setEnabled(true);
        ClickHouseClient clickHouse = mock(ClickHouseClient.class);
        UUID organizationId = UUID.randomUUID();
        HttpMonitor monitor = new HttpMonitor(organizationId, UUID.randomUUID(), UUID.randomUUID(),
                "API", "https://example.com/health", MonitorHttpMethod.GET,
                60, 5_000, 200, true);
        UUID executionId = UUID.randomUUID();
        when(monitors.findByIdAndOrganizationId(monitor.getId(), organizationId))
                .thenReturn(Optional.of(monitor));
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn("""
                {"execution_uuid":"%s","execution_timestamp_ms":1787655600000,\
                "status":"DOWN","response_time_ms":5012,"http_status":503,\
                "error":"unexpected status"}
                """.formatted(executionId));

        MonitorHistoryService.History history = new MonitorHistoryService(
                monitors, properties, clickHouse, new ObjectMapper())
                .recent(organizationId, monitor.getId(), 10);

        assertThat(history.executions()).singleElement().satisfies(execution -> {
            assertThat(execution.id()).isEqualTo(executionId);
            assertThat(execution.status()).isEqualTo(MonitorHistoryService.ExecutionStatus.DOWN);
            assertThat(execution.httpStatus()).isEqualTo(503);
            assertThat(execution.responseTimeMs()).isEqualTo(5_012);
        });
        verify(clickHouse).query(argThat(sql -> sql.contains("organization_id = {organizationId:UUID}")
                && sql.contains("monitor_id = {monitorId:UUID}")), anyMap(), any());
    }
}
