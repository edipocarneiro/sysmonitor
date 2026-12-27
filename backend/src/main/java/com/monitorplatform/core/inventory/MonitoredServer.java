package com.monitorplatform.core.inventory;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.math.BigDecimal;
import java.util.List;
import java.util.LinkedHashSet;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "monitored_servers")
public class MonitoredServer {
    @Id private UUID id;
    @Column(name = "organization_id", nullable = false) private UUID organizationId;
    @Column(name = "agent_id") private UUID agentId;
    @Column(name = "agent_token_prefix", length = 24) private String agentTokenPrefix;
    @Column(name = "agent_token_hash", length = 64) private String agentTokenHash;
    @Column(nullable = false, length = 160) private String name;
    @Column(length = 255) private String hostname;
    @Column(name = "operating_system", length = 160) private String operatingSystem;
    @Column(name = "operating_system_version", length = 80) private String operatingSystemVersion;
    @Enumerated(EnumType.STRING) @Column(name = "server_type", nullable = false, length = 30)
    private ServerType serverType = ServerType.OTHER;
    @Column(length = 120) private String provider;
    @Column(length = 120) private String region;
    @Column(length = 80) private String timezone;
    @Column(length = 500) private String purpose;
    @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb")
    private Set<String> tags = new LinkedHashSet<>();
    @Enumerated(EnumType.STRING) @Column(name = "monitoring_method", nullable = false, length = 30)
    private ServerMonitoringMethod monitoringMethod = ServerMonitoringMethod.MANUAL;
    @Column(name = "agent_version", length = 80) private String agentVersion;
    @Column(name = "ip_address", length = 64) private String ipAddress;
    @Column(name = "last_seen_at") private Instant lastSeenAt;
    @Column(name = "telemetry_refresh_requested_at") private Instant telemetryRefreshRequestedAt;
    @Column(name = "telemetry_collected_at") private Instant telemetryCollectedAt;
    @Column(name = "telemetry_received_at") private Instant telemetryReceivedAt;
    @Column(name = "cpu_usage_percent", precision = 5, scale = 2) private BigDecimal cpuUsagePercent;
    @Column(name = "memory_total_bytes") private Long memoryTotalBytes;
    @Column(name = "memory_available_bytes") private Long memoryAvailableBytes;
    @Column(name = "disk_total_bytes") private Long diskTotalBytes;
    @Column(name = "disk_available_bytes") private Long diskAvailableBytes;
    @Column(name = "uptime_seconds") private Long uptimeSeconds;
    @Column(name = "load_average_1m", precision = 8, scale = 2) private BigDecimal loadAverage1m;
    @Column(name = "load_average_5m", precision = 8, scale = 2) private BigDecimal loadAverage5m;
    @Column(name = "load_average_15m", precision = 8, scale = 2) private BigDecimal loadAverage15m;
    @JdbcTypeCode(SqlTypes.JSON) @Column(name = "telemetry_disks", nullable = false, columnDefinition = "jsonb")
    private List<ServerDiskSnapshot> telemetryDisks = List.of();
    @JdbcTypeCode(SqlTypes.JSON) @Column(name = "telemetry_services", nullable = false, columnDefinition = "jsonb")
    private List<ServerServiceSnapshot> telemetryServices = List.of();
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 30)
    private ServerStatus status = ServerStatus.ACTIVE;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected MonitoredServer() {}
    public MonitoredServer(UUID organizationId, String name, String hostname,
            String operatingSystem, String ipAddress) {
        this(organizationId, name, hostname, operatingSystem, null, ipAddress,
                ServerType.OTHER, null, null, null, null, Set.of(), ServerMonitoringMethod.MANUAL);
    }
    public MonitoredServer(UUID organizationId, String name, String hostname,
            String operatingSystem, String operatingSystemVersion, String ipAddress,
            ServerType serverType, String provider, String region, String timezone,
            String purpose, Set<String> tags, ServerMonitoringMethod monitoringMethod) {
        this.id = UuidV7.randomUuid();
        this.organizationId = organizationId;
        update(name, hostname, operatingSystem, operatingSystemVersion, ipAddress, serverType,
                provider, region, timezone, purpose, tags, monitoringMethod, ServerStatus.ACTIVE);
    }
    @PrePersist void onCreate() {
        Instant now = Instant.now();
        if (id == null) id = UuidV7.randomUuid();
        createdAt = now;
        updatedAt = now;
    }
    @PreUpdate void onUpdate() { updatedAt = Instant.now(); }
    public void update(String name, String hostname, String operatingSystem,
            String ipAddress, ServerStatus status) {
        update(name, hostname, operatingSystem, operatingSystemVersion, ipAddress, serverType,
                provider, region, timezone, purpose, tags, monitoringMethod, status);
    }
    public void update(String name, String hostname, String operatingSystem,
            String operatingSystemVersion, String ipAddress, ServerType serverType,
            String provider, String region, String timezone, String purpose, Set<String> tags,
            ServerMonitoringMethod monitoringMethod, ServerStatus status) {
        this.name = name.trim();
        this.hostname = optional(hostname);
        this.operatingSystem = optional(operatingSystem);
        this.operatingSystemVersion = optional(operatingSystemVersion);
        this.ipAddress = optional(ipAddress);
        this.serverType = serverType == null ? ServerType.OTHER : serverType;
        this.provider = optional(provider);
        this.region = optional(region);
        this.timezone = optional(timezone);
        this.purpose = optional(purpose);
        this.tags = normalizeTags(tags);
        this.monitoringMethod = monitoringMethod == null ? ServerMonitoringMethod.MANUAL : monitoringMethod;
        if (this.monitoringMethod == ServerMonitoringMethod.MANUAL && agentId != null) {
            agentId = null;
            agentTokenPrefix = null;
            agentTokenHash = null;
        }
        this.status = status == null ? ServerStatus.ACTIVE : status;
    }
    private static String optional(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
    private static Set<String> normalizeTags(Set<String> values) {
        if (values == null) return new LinkedHashSet<>();
        LinkedHashSet<String> normalized = new LinkedHashSet<>();
        values.stream().filter(value -> value != null && !value.isBlank())
                .map(String::trim).forEach(normalized::add);
        return normalized;
    }
    public void archive() { status = ServerStatus.ARCHIVED; }
    public void enableAgent(UUID newAgentId, String tokenPrefix, String tokenHash) {
        agentId = Objects.requireNonNull(newAgentId);
        agentTokenPrefix = Objects.requireNonNull(tokenPrefix);
        agentTokenHash = Objects.requireNonNull(tokenHash);
        monitoringMethod = ServerMonitoringMethod.AGENT;
    }
    public void requestTelemetryRefresh() { telemetryRefreshRequestedAt = Instant.now(); }
    public void recordTelemetry(String newHostname, String newOperatingSystem,
            String newOperatingSystemVersion, String newAgentVersion, Instant collectedAt,
            BigDecimal cpuPercent, long memoryTotal, long memoryAvailable,
            long diskTotal, long diskAvailable, long newUptimeSeconds,
            BigDecimal load1m, BigDecimal load5m, BigDecimal load15m,
            List<ServerDiskSnapshot> disks, List<ServerServiceSnapshot> services) {
        hostname = optional(newHostname);
        operatingSystem = optional(newOperatingSystem);
        operatingSystemVersion = optional(newOperatingSystemVersion);
        agentVersion = optional(newAgentVersion);
        telemetryCollectedAt = collectedAt;
        telemetryReceivedAt = Instant.now();
        lastSeenAt = telemetryReceivedAt;
        cpuUsagePercent = cpuPercent;
        memoryTotalBytes = memoryTotal;
        memoryAvailableBytes = memoryAvailable;
        diskTotalBytes = diskTotal;
        diskAvailableBytes = diskAvailable;
        uptimeSeconds = newUptimeSeconds;
        loadAverage1m = load1m;
        loadAverage5m = load5m;
        loadAverage15m = load15m;
        telemetryDisks = List.copyOf(disks);
        telemetryServices = List.copyOf(services);
        if (telemetryRefreshRequestedAt != null && !collectedAt.isBefore(telemetryRefreshRequestedAt)) {
            telemetryRefreshRequestedAt = null;
        }
    }
    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public UUID getAgentId() { return agentId; }
    public String getAgentTokenPrefix() { return agentTokenPrefix; }
    public String getName() { return name; }
    public String getHostname() { return hostname; }
    public String getOperatingSystem() { return operatingSystem; }
    public String getOperatingSystemVersion() { return operatingSystemVersion; }
    public ServerType getServerType() { return serverType; }
    public String getProvider() { return provider; }
    public String getRegion() { return region; }
    public String getTimezone() { return timezone; }
    public String getPurpose() { return purpose; }
    public Set<String> getTags() { return Set.copyOf(tags); }
    public ServerMonitoringMethod getMonitoringMethod() { return monitoringMethod; }
    public String getAgentVersion() { return agentVersion; }
    public String getIpAddress() { return ipAddress; }
    public Instant getLastSeenAt() { return lastSeenAt; }
    public Instant getTelemetryRefreshRequestedAt() { return telemetryRefreshRequestedAt; }
    public Instant getTelemetryCollectedAt() { return telemetryCollectedAt; }
    public Instant getTelemetryReceivedAt() { return telemetryReceivedAt; }
    public BigDecimal getCpuUsagePercent() { return cpuUsagePercent; }
    public Long getMemoryTotalBytes() { return memoryTotalBytes; }
    public Long getMemoryAvailableBytes() { return memoryAvailableBytes; }
    public Long getDiskTotalBytes() { return diskTotalBytes; }
    public Long getDiskAvailableBytes() { return diskAvailableBytes; }
    public Long getUptimeSeconds() { return uptimeSeconds; }
    public BigDecimal getLoadAverage1m() { return loadAverage1m; }
    public BigDecimal getLoadAverage5m() { return loadAverage5m; }
    public BigDecimal getLoadAverage15m() { return loadAverage15m; }
    public List<ServerDiskSnapshot> getTelemetryDisks() { return List.copyOf(telemetryDisks); }
    public List<ServerServiceSnapshot> getTelemetryServices() { return List.copyOf(telemetryServices); }
    public ServerStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
