package com.monitorplatform.core.inventory;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "environment_deployments")
public class EnvironmentDeployment {
    @Id private UUID id;
    @Column(name = "organization_id", nullable = false) private UUID organizationId;
    @Column(name = "environment_id", nullable = false) private UUID environmentId;
    @Column(name = "server_id", nullable = false) private UUID serverId;
    @Column(name = "primary_deployment", nullable = false) private boolean primary;
    @Column private Integer port;
    @Enumerated(EnumType.STRING) @Column(length = 20) private DeploymentProtocol protocol;
    @Column(name = "process_name", length = 160) private String processName;
    @Column(name = "context_path", length = 255) private String contextPath;
    @Column(name = "health_path", length = 500) private String healthPath;
    @Column(length = 1000) private String notes;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected EnvironmentDeployment() {}
    public EnvironmentDeployment(UUID organizationId, UUID environmentId, UUID serverId, boolean primary) {
        this(organizationId, environmentId, serverId, primary, null, null, null, null, null, null);
    }
    public EnvironmentDeployment(UUID organizationId, UUID environmentId, UUID serverId, boolean primary,
            Integer port, DeploymentProtocol protocol, String processName, String contextPath,
            String healthPath, String notes) {
        this.id = UuidV7.randomUuid();
        this.organizationId = organizationId;
        this.environmentId = environmentId;
        this.serverId = serverId;
        update(primary, port, protocol, processName, contextPath, healthPath, notes);
    }
    @PrePersist void onCreate() {
        if (id == null) id = UuidV7.randomUuid();
        createdAt = Instant.now();
        updatedAt = createdAt;
    }
    @PreUpdate void onUpdate() { updatedAt = Instant.now(); }
    public void setPrimary(boolean primary) { this.primary = primary; }
    public void update(boolean primary, Integer port, DeploymentProtocol protocol,
            String processName, String contextPath, String healthPath, String notes) {
        this.primary = primary;
        this.port = port;
        this.protocol = protocol;
        this.processName = optional(processName);
        this.contextPath = optional(contextPath);
        this.healthPath = optional(healthPath);
        this.notes = optional(notes);
    }
    private static String optional(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public UUID getEnvironmentId() { return environmentId; }
    public UUID getServerId() { return serverId; }
    public boolean isPrimary() { return primary; }
    public Integer getPort() { return port; }
    public DeploymentProtocol getProtocol() { return protocol; }
    public String getProcessName() { return processName; }
    public String getContextPath() { return contextPath; }
    public String getHealthPath() { return healthPath; }
    public String getNotes() { return notes; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
