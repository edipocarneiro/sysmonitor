package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "http_monitors")
public class HttpMonitor {
    @Id private UUID id;
    @Column(name = "organization_id", nullable = false) private UUID organizationId;
    @Column(name = "system_id", nullable = false) private UUID systemId;
    @Column(name = "environment_id", nullable = false) private UUID environmentId;
    @Column(nullable = false, length = 160) private String name;
    @Column(nullable = false, length = 2000) private String url;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10) private MonitorHttpMethod method;
    @Column(name = "interval_seconds", nullable = false) private int intervalSeconds;
    @Column(name = "timeout_ms", nullable = false) private int timeoutMs;
    @Column(name = "expected_status", nullable = false) private int expectedStatus;
    @Column(nullable = false) private boolean enabled;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 20) private MonitorState state;
    @Column(name = "consecutive_failures", nullable = false) private int consecutiveFailures;
    @Column(name = "consecutive_successes", nullable = false) private int consecutiveSuccesses;
    @Column(name = "last_checked_at") private Instant lastCheckedAt;
    @Column(name = "last_response_time_ms") private Integer lastResponseTimeMs;
    @Column(name = "last_http_status") private Integer lastHttpStatus;
    @Column(name = "last_error", length = 500) private String lastError;
    @Column(name = "next_run_at", nullable = false) private Instant nextRunAt;
    @Column(name = "lease_owner", length = 120) private String leaseOwner;
    @Column(name = "lease_until") private Instant leaseUntil;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected HttpMonitor() {}

    public HttpMonitor(UUID organizationId, UUID systemId, UUID environmentId, String name,
            String url, MonitorHttpMethod method, int intervalSeconds, int timeoutMs,
            int expectedStatus, boolean enabled) {
        this.id = UuidV7.randomUuid(); this.organizationId = organizationId;
        this.systemId = systemId; this.environmentId = environmentId;
        this.state = MonitorState.UNKNOWN; this.nextRunAt = Instant.now();
        update(name, url, method, intervalSeconds, timeoutMs, expectedStatus, enabled);
    }

    public void update(String name, String url, MonitorHttpMethod method, int intervalSeconds,
            int timeoutMs, int expectedStatus, boolean enabled) {
        this.name = name.trim(); this.url = url.trim(); this.method = method;
        this.intervalSeconds = intervalSeconds; this.timeoutMs = timeoutMs;
        this.expectedStatus = expectedStatus; this.enabled = enabled;
        if (enabled) nextRunAt = Instant.now();
        if (!enabled) { state = MonitorState.UNKNOWN; consecutiveFailures = 0; consecutiveSuccesses = 0;
            leaseOwner = null; leaseUntil = null; }
    }

    public void requestRun() { if (enabled) nextRunAt = Instant.now(); }

    public void complete(boolean success, int responseTimeMs, Integer httpStatus, String error, Instant checkedAt) {
        lastCheckedAt = checkedAt; lastResponseTimeMs = responseTimeMs; lastHttpStatus = httpStatus;
        lastError = error == null || error.isBlank() ? null : error.substring(0, Math.min(500, error.length()));
        if (success) {
            consecutiveSuccesses++; consecutiveFailures = 0;
            state = consecutiveSuccesses >= 2 ? MonitorState.UP : MonitorState.DEGRADED;
        } else {
            consecutiveFailures++; consecutiveSuccesses = 0;
            state = consecutiveFailures >= 3 ? MonitorState.DOWN : MonitorState.DEGRADED;
        }
        nextRunAt = checkedAt.plusSeconds(intervalSeconds); leaseOwner = null; leaseUntil = null;
    }

    @PrePersist void create() { Instant now = Instant.now(); createdAt = now; updatedAt = now; }
    @PreUpdate void updateTimestamp() { updatedAt = Instant.now(); }

    public UUID getId() { return id; } public UUID getOrganizationId() { return organizationId; }
    public UUID getSystemId() { return systemId; } public UUID getEnvironmentId() { return environmentId; }
    public String getName() { return name; } public String getUrl() { return url; }
    public MonitorHttpMethod getMethod() { return method; } public int getIntervalSeconds() { return intervalSeconds; }
    public int getTimeoutMs() { return timeoutMs; } public int getExpectedStatus() { return expectedStatus; }
    public boolean isEnabled() { return enabled; } public MonitorState getState() { return state; }
    public int getConsecutiveFailures() { return consecutiveFailures; }
    public int getConsecutiveSuccesses() { return consecutiveSuccesses; }
    public Instant getLastCheckedAt() { return lastCheckedAt; }
    public Integer getLastResponseTimeMs() { return lastResponseTimeMs; }
    public Integer getLastHttpStatus() { return lastHttpStatus; } public String getLastError() { return lastError; }
    public Instant getNextRunAt() { return nextRunAt; } public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
