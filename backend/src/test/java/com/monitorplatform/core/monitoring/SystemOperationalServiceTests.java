package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.inventory.InventoryService;
import com.monitorplatform.core.issues.IssueService;
import com.monitorplatform.core.monitoring.SystemOperationalRepository.IncidentInterval;
import com.monitorplatform.core.monitoring.SystemOperationalRepository.MonitorRef;
import com.monitorplatform.core.web.ApiException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class SystemOperationalServiceTests {
    @Test
    void combinesTenantScopedCurrentStateAndHistoricalSignals() {
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        InventoryService inventory = mock(InventoryService.class);
        SystemOperationalRepository repository = mock(SystemOperationalRepository.class);
        when(repository.monitors(organizationId, systemId)).thenReturn(List.of(
                new MonitorRef(UUID.randomUUID(), "HTTP", "UP"),
                new MonitorRef(UUID.randomUUID(), "TCP", "DEGRADED"),
                new MonitorRef(UUID.randomUUID(), "HEARTBEAT", "MISSING")));
        when(repository.incidents(any(), any(), any(), any())).thenReturn(List.of(
                new IncidentInterval(Instant.now().minusSeconds(120), null)));
        IssueService issues = mock(IssueService.class);
        when(issues.recentForSystem(organizationId, systemId, 5))
                .thenReturn(new IssueService.IssuePage(List.of(), 0, 5, 0, 0));
        ClickHouseProperties properties = new ClickHouseProperties();
        properties.setEnabled(true);
        ClickHouseClient clickHouse = mock(ClickHouseClient.class);
        long now = Instant.now().minusSeconds(60).toEpochMilli();
        when(clickHouse.query(contains(".events FINAL"), anyMap(), any())).thenReturn(
                "{\"bucket_ms\":" + now + ",\"event_count\":10,\"error_count\":2,"
                        + "\"last_event_ms\":" + now + "}\n");
        when(clickHouse.query(contains("http_monitor_executions"), anyMap(), any())).thenReturn(
                "{\"bucket_ms\":" + now + ",\"check_count\":4,"
                        + "\"successful_count\":3,\"latency_ms\":125.5}\n");

        SystemOperationalService.Summary result = new SystemOperationalService(inventory,
                properties, clickHouse, repository, issues, new ObjectMapper())
                .summary(organizationId, systemId, "24h");

        assertThat(result.state()).isEqualTo(SystemOperationalService.State.DOWN);
        assertThat(result.availabilityPercent()).isEqualByComparingTo("75.00");
        assertThat(result.errorEventRatePercent()).isEqualByComparingTo("20.00");
        assertThat(result.totalEvents()).isEqualTo(10);
        assertThat(result.errorEvents()).isEqualTo(2);
        assertThat(result.activeIncidents()).isEqualTo(1);
        assertThat(result.monitors().total()).isEqualTo(3);
        assertThat(result.historyState()).isEqualTo(SystemOperationalService.HistoryState.AVAILABLE);
        assertThat(result.points()).isNotEmpty();
        verify(inventory).requireSystem(organizationId, systemId);
        verify(clickHouse, times(2)).query(contains("organization_id={organizationId:UUID}"),
                anyMap(), any());
    }

    @Test
    void keepsCurrentStateWhenHistoricalStorageIsUnavailable() {
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        SystemOperationalRepository repository = mock(SystemOperationalRepository.class);
        when(repository.monitors(organizationId, systemId)).thenReturn(List.of(
                new MonitorRef(UUID.randomUUID(), "HTTP", "UP")));
        when(repository.incidents(any(), any(), any(), any())).thenReturn(List.of());
        IssueService issues = mock(IssueService.class);
        when(issues.recentForSystem(organizationId, systemId, 5))
                .thenReturn(new IssueService.IssuePage(List.of(), 0, 5, 0, 0));
        ClickHouseProperties properties = new ClickHouseProperties();
        properties.setEnabled(false);

        SystemOperationalService.Summary result = new SystemOperationalService(
                mock(InventoryService.class), properties, mock(ClickHouseClient.class), repository,
                issues, new ObjectMapper()).summary(organizationId, systemId, "7d");

        assertThat(result.state()).isEqualTo(SystemOperationalService.State.HEALTHY);
        assertThat(result.historyState()).isEqualTo(SystemOperationalService.HistoryState.UNAVAILABLE);
        assertThat(result.availabilityPercent()).isNull();
        assertThat(result.points()).isNotEmpty();
    }

    @Test
    void rejectsUnsupportedPeriodBeforeReadingInventory() {
        SystemOperationalService service = new SystemOperationalService(
                mock(InventoryService.class), new ClickHouseProperties(),
                mock(ClickHouseClient.class), mock(SystemOperationalRepository.class),
                mock(IssueService.class), new ObjectMapper());

        assertThatThrownBy(() -> service.summary(UUID.randomUUID(), UUID.randomUUID(), "1y"))
                .isInstanceOf(ApiException.class);
    }
}
