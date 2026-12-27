package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.operations.AlertService;
import com.monitorplatform.core.operations.IncidentService;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class HttpMonitorWorkerTests {
    private final HttpMonitor monitor = new HttpMonitor(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
            "Public API", "https://example.com/health", MonitorHttpMethod.GET, 60, 5000, 200, true);
    private final HttpMonitorRepository monitors = mock(HttpMonitorRepository.class);
    private final HttpMonitorExecutor executor = mock(HttpMonitorExecutor.class);
    private final IncidentService incidents = mock(IncidentService.class);
    private final HttpMonitorWorker worker = new HttpMonitorWorker(new MonitorWorkerProperties(),
            mock(JdbcTemplate.class), monitors, executor, mock(MonitorHistoryWriter.class), incidents);

    @BeforeEach
    void loadMonitor() {
        when(monitors.findByIdAndOrganizationId(monitor.getId(), monitor.getOrganizationId()))
                .thenReturn(Optional.of(monitor));
    }

    @AfterEach
    void shutdown() {
        worker.shutdown();
    }

    @Test
    void closesOnlyAfterTwoConsecutiveSuccessesAndDoesNotRepeatRecovery() {
        check(false, false);
        check(false, false);
        verifyNoInteractions(incidents);
        check(false, false);
        assertThat(monitor.getState()).isEqualTo(MonitorState.DOWN);
        verifySignal(true);
        check(false, true);
        check(true, true);
        assertThat(monitor.getState()).isEqualTo(MonitorState.DEGRADED);
        verifyNoMoreInteractions(incidents);

        check(true, true);
        assertThat(monitor.getState()).isEqualTo(MonitorState.UP);
        verifySignal(false);
        check(true, false);
        verifyNoMoreInteractions(incidents);
    }

    @Test
    void reconcilesAnAlreadyHealthyMonitorOnlyWhenAnIncidentIsStillActive() {
        check(true, false);
        check(true, false);
        assertThat(monitor.getState()).isEqualTo(MonitorState.UP);
        verifyNoInteractions(incidents);
        check(true, true);
        verifySignal(false);
        verifyNoMoreInteractions(incidents);
    }

    @Test
    void failedReadingInvalidatesPreviousSuccessesEvenForAnOldIncident() {
        check(true, false);
        check(true, false);
        check(false, true);
        check(true, true);
        verifyNoInteractions(incidents);
        check(true, true);
        verifySignal(false);
    }

    private void check(boolean success, boolean activeIncident) {
        when(executor.execute(monitor)).thenReturn(new HttpMonitorExecutor.Result(success, 10,
                success ? 200 : 503, success ? null : "HTTP_STATUS_MISMATCH"));
        worker.run(new HttpMonitorWorker.Claim(monitor.getId(), monitor.getOrganizationId(), activeIncident));
    }

    private void verifySignal(boolean active) {
        verify(incidents).signal(eq(monitor.getOrganizationId()), eq(monitor.getSystemId()),
                eq("HTTP:" + monitor.getId()), eq(AlertService.SourceType.HTTP_MONITOR), eq(monitor.getId()),
                eq(IncidentService.Severity.CRITICAL), anyString(), eq(active), anyString());
    }
}
