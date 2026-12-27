package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.RowCallbackHandler;
import tools.jackson.databind.json.JsonMapper;

class DashboardServiceTests {
    private final IncidentReview.Selection selection = new IncidentReview.Selection("24h", "all", 0);

    @Test
    void reviewRejectsUnboundedOrInvalidInput() {
        for (Runnable query : List.<Runnable>of(
                () -> new IncidentReview.Selection("1y", "all", 0),
                () -> new IncidentReview.Selection("1h", "other", 0),
                () -> new IncidentReview.Selection("24h", "active", -1),
                () -> new IncidentReview.Selection("7d", "critical", 100001),
                () -> IncidentReview.history(mock(JdbcTemplate.class), UUID.randomUUID(), UUID.randomUUID(),
                        selection, java.time.Instant.EPOCH))) {
            org.assertj.core.api.Assertions.assertThatThrownBy(query::run)
                    .isInstanceOf(com.monitorplatform.core.web.ApiException.class);
        }
    }

    @Test
    void emptyScopeIsBoundedAndUsesTheChosenWindow() {
        var jdbc = mock(JdbcTemplate.class);
        var to = java.time.Instant.parse("2026-12-12T01:00:00Z");
        var period = IncidentReview.read(jdbc, List.of(), to, new IncidentReview.Selection("7d", "all", 0));
        assertThat(period.from()).isEqualTo(to.minus(java.time.Duration.ofDays(7)));
        assertThat(period.total()).isZero();
        assertThat(period.problems()).isEmpty();
        org.mockito.Mockito.verifyNoInteractions(jdbc);
    }

    @Test
    void organizationSummaryIncludesAllConfiguredMonitors() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID organizationId = UUID.randomUUID();
        var health = new DashboardService.OrganizationHealth(
                organizationId, "acme", "Acme", 3, 1, 1, 0, 2, 2, 0, 0,
                new DashboardService.SignalCoverage(2, 2, 0, 0,
                        java.time.Instant.parse("2026-08-25T12:00:00Z"),
                        DashboardService.SignalCoverageState.CURRENT));

        when(jdbc.query(argThat(sql -> sql != null && sql.contains("monitors_total")), any(RowMapper.class), any(Object[].class)))
                .thenReturn(List.of(health));
        when(jdbc.query(argThat(sql -> sql != null && sql.contains("SELECT i.id")), any(RowMapper.class), any(Object[].class)))
                .thenReturn(List.of());
        when(jdbc.query(argThat(sql -> sql != null && sql.contains("FROM http_monitors m JOIN")), any(RowMapper.class), any(Object[].class)))
                .thenReturn(List.of());
        when(jdbc.query(argThat(sql -> sql != null && sql.contains("FROM incidents i JOIN")), any(RowMapper.class), any(Object[].class)))
                .thenReturn(List.of());

        DashboardService.Summary result = new DashboardService(jdbc).summarize(List.of(organizationId), selection);

        assertThat(result.organizations()).singleElement()
                .extracting(DashboardService.OrganizationHealth::monitorsTotal)
                .isEqualTo(2L);
        assertThat(result.generatedAt()).isNotNull();
        assertThat(result.organizations().getFirst().signalCoverage().state())
                .isEqualTo(DashboardService.SignalCoverageState.CURRENT);
    }

    @Test
    void tenantDetailsUseAuthorizedIdForEverySourceAndPreserveSummaryFields() {
        var jdbc = mock(JdbcTemplate.class);
        var id = UUID.randomUUID();
        var result = new DashboardService(jdbc).summarizeTenant(id, selection);
        verify(jdbc).query(argThat(sql -> sql.contains("position <= 5")),
                any(RowCallbackHandler.class), eq(id), eq(id), eq(id), eq(id));
        var mapper = JsonMapper.builder().findAndAddModules().build();
        var json = mapper.readTree(mapper.writeValueAsString(result));
        assertThat(json.has("generatedAt")).isTrue();
        assertThat(json.has("organizations")).isTrue();
        assertThat(json.has("sourceGroups")).isTrue();
        assertThat(json.has("summary")).isFalse();
    }

    @Test
    void emptyScopeStillReturnsGenerationTime() {
        DashboardService.Summary result = new DashboardService(mock(JdbcTemplate.class))
                .summarize(List.of(), selection);

        assertThat(result.generatedAt()).isNotNull();
        assertThat(result.organizations()).isEmpty();
    }
}
