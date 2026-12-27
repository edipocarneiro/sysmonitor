package com.monitorplatform.core.operations;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.events.GatewayHealthObservation;
import com.monitorplatform.core.monitoring.MonitorWorkerProperties;
import java.sql.ResultSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.ObjectMapper;

class GatewayHealthAlertEvaluatorTests {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final ClickHouseClient clickHouse = mock(ClickHouseClient.class);
    private final IncidentService incidents = mock(IncidentService.class);
    private final UUID organization = UUID.randomUUID();
    private final UUID system = UUID.randomUUID();
    private final UUID environment = UUID.randomUUID();
    private final ObjectMapper mapper = new ObjectMapper();
    private GatewayHealthAlertEvaluator evaluator;

    @BeforeEach
    void setUp() throws Exception {
        var storage = new ClickHouseProperties();
        storage.setEnabled(true);
        var worker = new MonitorWorkerProperties();
        worker.setEnabled(true);
        evaluator = new GatewayHealthAlertEvaluator(jdbc, clickHouse, storage, worker, incidents, mapper, "");
        var row = mock(ResultSet.class);
        when(row.getObject("organization_id", UUID.class)).thenReturn(organization);
        when(row.getObject("system_id", UUID.class)).thenReturn(system);
        when(row.getObject("id", UUID.class)).thenReturn(environment);
        when(row.getString("name")).thenReturn("Homologação");
        when(row.getString("slug")).thenReturn("xyz");
        when(row.getInt("minimum")).thenReturn(3);
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<?>>any()))
                .thenAnswer(call -> List.of(call.<RowMapper<?>>getArgument(1).mapRow(row, 0)));
    }

    @Test
    void requiresThresholdAndClassifiesRateLimitsSeparately() {
        observation(organization, GatewayHealthObservation.Status.RATE_LIMITED, 2);
        evaluator.evaluate();
        verifyNoInteractions(incidents);

        observation(organization, GatewayHealthObservation.Status.RATE_LIMITED, 3);
        evaluator.evaluate();
        verify(incidents).signal(eq(organization), eq(system), eq("GATEWAY_HEALTH:" + environment),
                eq(AlertService.SourceType.GATEWAY_HEALTH), eq(environment), eq(IncidentService.Severity.WARNING),
                eq("Limite de requisições do Gateway atingido"), eq(true), contains("3 observações"), eq(3));
    }

    @Test
    void requiresTwoHealthyObservationsBeforeRecovery() {
        observation(organization, GatewayHealthObservation.Status.HEALTHY, 1);
        evaluator.evaluate();
        verifyNoInteractions(incidents);

        observation(organization, GatewayHealthObservation.Status.HEALTHY, 2);
        evaluator.evaluate();
        verify(incidents).signal(eq(organization), eq(system), eq("GATEWAY_HEALTH:" + environment),
                eq(AlertService.SourceType.GATEWAY_HEALTH), eq(environment), any(), anyString(), eq(false), anyString(), eq(2));
    }

    @Test
    void skipsMissingObservationsAndObservationsFromAnotherTenant() {
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn("");
        evaluator.evaluate();
        observation(UUID.randomUUID(), GatewayHealthObservation.Status.UNAVAILABLE, 3);
        evaluator.evaluate();
        verifyNoInteractions(incidents);
    }

    private void observation(UUID org, GatewayHealthObservation.Status status, int count) {
        var payload = mapper.writeValueAsString(new GatewayHealthObservation(status, count, 115));
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn(mapper.writeValueAsString(Map.of(
                "organization", org, "environment", environment, "observation", payload)));
    }
}
