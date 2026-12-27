package com.monitorplatform.core.inventory;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.math.BigDecimal;
import java.util.UUID;

@Entity
@Table(name = "environments")
public class Environment {
    @Id private UUID id;
    @Column(name = "organization_id", nullable = false) private UUID organizationId;
    @Column(name = "system_id", nullable = false) private UUID systemId;
    @Column(nullable = false, length = 120) private String name;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 30) private EnvironmentType type;
    @Column(nullable = false) private boolean enabled = true;
    @Column(name = "base_url", length = 500) private String baseUrl;
    @Column(length = 120) private String region;
    @Column(length = 80) private String timezone;
    @Column(name = "expected_availability", precision = 5, scale = 2)
    private BigDecimal expectedAvailability;
    @Column(length = 1000) private String notes;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected Environment() {}
    public Environment(UUID organizationId, UUID systemId, String name, EnvironmentType type) {
        this(organizationId, systemId, name, type, null, null, null, null, null);
    }
    public Environment(UUID organizationId, UUID systemId, String name, EnvironmentType type,
            String baseUrl, String region, String timezone, BigDecimal expectedAvailability,
            String notes) {
        this.id = UuidV7.randomUuid();
        this.organizationId = organizationId;
        this.systemId = systemId;
        update(name, type, true, baseUrl, region, timezone, expectedAvailability, notes);
    }
    @PrePersist void onCreate() {
        Instant now = Instant.now();
        if (id == null) id = UuidV7.randomUuid();
        createdAt = now;
        updatedAt = now;
    }
    @PreUpdate void onUpdate() { updatedAt = Instant.now(); }
    public void update(String name, EnvironmentType type, boolean enabled) {
        update(name, type, enabled, baseUrl, region, timezone, expectedAvailability, notes);
    }
    public void update(String name, EnvironmentType type, boolean enabled, String baseUrl,
            String region, String timezone, BigDecimal expectedAvailability, String notes) {
        this.name = name.trim();
        this.type = type;
        this.enabled = enabled;
        this.baseUrl = optional(baseUrl);
        this.region = optional(region);
        this.timezone = optional(timezone);
        this.expectedAvailability = expectedAvailability;
        this.notes = optional(notes);
    }
    private static String optional(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public UUID getSystemId() { return systemId; }
    public String getName() { return name; }
    public EnvironmentType getType() { return type; }
    public boolean isEnabled() { return enabled; }
    public String getBaseUrl() { return baseUrl; }
    public String getRegion() { return region; }
    public String getTimezone() { return timezone; }
    public BigDecimal getExpectedAvailability() { return expectedAvailability; }
    public String getNotes() { return notes; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
