package com.monitorplatform.core.issues;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.events.*;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

class IssueReconciliationServiceTests {
    @Test
    void readsTenantScopedDimensionsAndRetainedCountsFromClickHouseAggregate() {
        ClickHouseProperties properties = new ClickHouseProperties();
        properties.setEnabled(true);
        properties.setDatabase("monitor");
        properties.setRequestTimeout(Duration.ofSeconds(3));
        ClickHouseClient clickHouse = mock(ClickHouseClient.class);
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        UUID environmentId = UUID.randomUUID();
        when(clickHouse.query(anyString(), eq(Map.of()), eq(Duration.ofSeconds(3)))).thenReturn("""
                {"organization_uuid":"%s","system_uuid":"%s","environment_uuid":"%s",\
                "fingerprint":"v1:abc","latest_message":"Pedido 42 falhou",\
                "latest_exception_type":"IllegalStateException",\
                "latest_stack_trace":"at com.example.PedidoService.run(PedidoService.java:183)",\
                "first_seen_ms":1787544000000,"last_seen_ms":1787716800000,"retained_occurrences":1000}
                """.formatted(organizationId, systemId, environmentId));
        IssueReconciliationService service = new IssueReconciliationService(properties, clickHouse,
                new ObjectMapper(), mock(JdbcTemplate.class), new EventFingerprintService(),
                mock(TransactionTemplate.class));

        List<IssueReconciliationService.Aggregate> rows = service.readAggregates();

        assertThat(rows).singleElement().satisfies(row -> {
            assertThat(row.organizationId()).isEqualTo(organizationId);
            assertThat(row.systemId()).isEqualTo(systemId);
            assertThat(row.environmentId()).isEqualTo(environmentId);
            assertThat(row.retainedOccurrences()).isEqualTo(1_000);
            assertThat(row.title()).isEqualTo("IllegalStateException");
            assertThat(row.mainFrame()).contains("PedidoService.run");
        });
        verify(clickHouse).query(argThat(sql -> sql.contains("FROM monitor.events FINAL")
                && sql.contains("GROUP BY organization_id, system_id, environment_id, fingerprint")),
                eq(Map.of()), eq(Duration.ofSeconds(3)));
    }
}
