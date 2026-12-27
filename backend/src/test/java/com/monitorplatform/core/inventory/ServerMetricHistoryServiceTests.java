package com.monitorplatform.core.inventory;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.web.ApiException;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class ServerMetricHistoryServiceTests {
    @Test
    void returnsAggregatedPointsInsideTenantAndServerScope() {
        UUID organizationId = UUID.randomUUID();
        UUID serverId = UUID.randomUUID();
        InventoryService inventory = mock(InventoryService.class);
        ClickHouseProperties properties = new ClickHouseProperties();
        properties.setEnabled(true);
        ClickHouseClient clickHouse = mock(ClickHouseClient.class);
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn(
                "{\"metric_timestamp_ms\":1787655600000,\"cpu_usage_percent\":18.25,"
                + "\"memory_usage_percent\":50.0,\"disk_usage_percent\":60.0,"
                + "\"load_average_1m\":0.5,\"uptime_seconds\":12000,\"sample_count\":2}\n");

        ServerMetricHistoryService.History result = new ServerMetricHistoryService(
                inventory, properties, clickHouse, new ObjectMapper())
                .history(organizationId, serverId, "7d");

        assertThat(result.period()).isEqualTo("7d");
        assertThat(result.bucketSeconds()).isEqualTo(3600);
        assertThat(result.points()).singleElement().satisfies(point -> {
            assertThat(point.cpuUsagePercent()).isEqualByComparingTo("18.25");
            assertThat(point.memoryUsagePercent()).isEqualByComparingTo("50.0");
            assertThat(point.sampleCount()).isEqualTo(2);
        });
        verify(inventory).requireServer(organizationId, serverId);
        verify(clickHouse).query(argThat(sql -> sql.contains("organization_id = {organizationId:UUID}")
                && sql.contains("server_id = {serverId:UUID}")
                && sql.contains("INTERVAL 1 HOUR")
                && sql.contains("toUnixTimestamp(bucket) * 1000")
                && !sql.contains("toUnixTimestamp64Milli(bucket)")),
                argThat(parameters -> organizationId.toString().equals(parameters.get("organizationId"))
                        && serverId.toString().equals(parameters.get("serverId"))), any());
    }

    @Test
    void rejectsUnsupportedPeriodBeforeQueryingStorage() {
        ServerMetricHistoryService service = new ServerMetricHistoryService(
                mock(InventoryService.class), new ClickHouseProperties(),
                mock(ClickHouseClient.class), new ObjectMapper());

        assertThatThrownBy(() -> service.history(UUID.randomUUID(), UUID.randomUUID(), "1y"))
                .isInstanceOf(ApiException.class);
    }
}
