package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class HttpMonitorTests {
    @Test void requiresThreeFailuresBeforeDownAndTwoSuccessesBeforeUp() {
        HttpMonitor monitor = monitor(); Instant now = Instant.now();
        monitor.complete(false, 20, 503, "HTTP_STATUS_MISMATCH", now);
        assertThat(monitor.getState()).isEqualTo(MonitorState.DEGRADED);
        monitor.complete(false, 21, 503, "HTTP_STATUS_MISMATCH", now.plusSeconds(60));
        assertThat(monitor.getState()).isEqualTo(MonitorState.DEGRADED);
        monitor.complete(false, 22, 503, "HTTP_STATUS_MISMATCH", now.plusSeconds(120));
        assertThat(monitor.getState()).isEqualTo(MonitorState.DOWN);
        monitor.complete(true, 18, 200, null, now.plusSeconds(180));
        assertThat(monitor.getState()).isEqualTo(MonitorState.DEGRADED);
        monitor.complete(true, 17, 200, null, now.plusSeconds(240));
        assertThat(monitor.getState()).isEqualTo(MonitorState.UP);
    }
    @Test void schedulesNextRunFromCompletion() {
        HttpMonitor monitor = monitor(); Instant checked = Instant.parse("2026-08-25T12:00:00Z");
        monitor.complete(true, 10, 200, null, checked);
        assertThat(monitor.getNextRunAt()).isEqualTo(checked.plusSeconds(60));
    }
    private HttpMonitor monitor() { return new HttpMonitor(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
            "Public API", "https://example.com/health", MonitorHttpMethod.GET, 60, 5000, 200, true); }
}
