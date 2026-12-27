package com.monitorplatform.core.operations;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.events.LoginFailureObservation;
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

class LoginFailureAlertEvaluatorTests {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final ClickHouseClient clickHouse = mock(ClickHouseClient.class);
    private final IncidentService incidents = mock(IncidentService.class);
    private final ClickHouseProperties storage = new ClickHouseProperties();
    private final MonitorWorkerProperties worker = new MonitorWorkerProperties();
    private final ObjectMapper mapper = new ObjectMapper();
    private final UUID organization = UUID.randomUUID();
    private final UUID system = UUID.randomUUID();
    private final UUID environment = UUID.randomUUID();
    private final LoginFailureAlertEvaluator evaluator = new LoginFailureAlertEvaluator(jdbc, clickHouse,
            storage, worker, incidents, mapper, "https://monitor.example/");

    @BeforeEach
    void setUp() throws Exception {
        worker.setEnabled(true);
        storage.setEnabled(true);
        storage.setDatabase("monitor");
        ResultSet row = mock(ResultSet.class);
        when(row.getObject("organization_id", UUID.class)).thenReturn(organization);
        when(row.getObject("system_id", UUID.class)).thenReturn(system);
        when(row.getObject("id", UUID.class)).thenReturn(environment);
        when(row.getString("name")).thenReturn("Homologação");
        when(row.getString("slug")).thenReturn("example");
        when(row.getInt("minimum")).thenReturn(10);
        when(jdbc.query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<?>>any()))
                .thenAnswer(call -> List.of(call.<RowMapper<?>>getArgument(1).mapRow(row, 0)));
    }

    @Test
    void passesTheWindowCountAndStableEnvironmentKeyToIncidentDelivery() {
        returnObservation(organization, environment, 10, true);

        evaluator.evaluate();

        verify(clickHouse).query(contains("organization_id IN {organizations:Array(UUID)}"),
                eq(Map.of("organizations", "['" + organization + "']", "source", LoginFailureObservation.SOURCE,
                        "message", LoginFailureObservation.MESSAGE)),
                eq(storage.getRequestTimeout()));
        verifySignal(true, "ao menos 10 falhas de autenticação em 5 minutos", 10);
    }

    @Test
    void resolvesWithACompleteObservationBelowTheThreshold() {
        returnObservation(organization, environment, 0, false);

        evaluator.evaluate();

        verifySignal(false, "0 falhas de autenticação em 5 minutos", 0);
    }

    @Test
    void leavesTheIncidentAloneWithoutACompleteRecoveryObservation() {
        returnObservation(organization, environment, 1, true);
        evaluator.evaluate();

        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn("");
        evaluator.evaluate();

        verifyNoInteractions(incidents);
    }

    @Test
    void ignoresObservationsFromAnotherTenantOrUnconfiguredEnvironment() {
        returnObservation(UUID.randomUUID(), environment, 10, false);
        evaluator.evaluate();
        returnObservation(organization, UUID.randomUUID(), 10, false);
        evaluator.evaluate();

        verifyNoInteractions(incidents);
    }

    @Test
    void skipsEvaluationInTheApiProcess() {
        worker.setEnabled(false);
        evaluator.evaluate();

        verifyNoInteractions(jdbc, clickHouse, incidents);
    }

    private void returnObservation(UUID org, UUID env, int count, boolean partial) {
        var aggregate = mapper.writeValueAsString(new LoginFailureObservation(count, partial, null));
        var row = mapper.writeValueAsString(Map.of("organization", org, "environment", env,
                "observation", aggregate));
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn(row);
    }

    @Test
    void passesOnlyTheEvidenceReferenceToTheIncident() {
        var event = UUID.randomUUID();
        var observation = mapper.writeValueAsString(
                new LoginFailureObservation(12, false, Map.of("account", "synthetic-account")));
        var row = mapper.writeValueAsString(Map.of("organization", organization, "environment", environment,
                "event_id", event, "observation", observation));
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn(row);

        evaluator.evaluate();

        verify(incidents).signal(eq(organization), eq(system), eq("LOGIN_FAILURE:" + environment),
                eq(AlertService.SourceType.LOGIN_FAILURE), eq(environment), eq(IncidentService.Severity.ERROR),
                anyString(), eq(true), argThat(text -> !text.contains("synthetic-account")), eq(12), eq(event));
    }

    private void verifySignal(boolean active, String evidence, int count) {
        verify(incidents).signal(eq(organization), eq(system), eq("LOGIN_FAILURE:" + environment),
                eq(AlertService.SourceType.LOGIN_FAILURE), eq(environment), eq(IncidentService.Severity.ERROR),
                eq("Suspeita de força bruta no login"), eq(active), argThat(message -> message.contains(evidence)
                        && message.contains("Homologação") && message.contains("https://monitor.example/org/example/operations?tab=incidents")), eq(count), isNull());
    }
}
