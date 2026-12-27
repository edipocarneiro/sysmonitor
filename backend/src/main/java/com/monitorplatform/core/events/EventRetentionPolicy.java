package com.monitorplatform.core.events;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "event_retention_policies")
public class EventRetentionPolicy {
    @Id @Column(name = "organization_id") private UUID organizationId;
    @Column(name = "info_days", nullable = false) private int infoDays = 7;
    @Column(name = "warn_days", nullable = false) private int warnDays = 30;
    @Column(name = "error_days", nullable = false) private int errorDays = 90;
    @Column(name = "critical_days", nullable = false) private int criticalDays = 180;
    @Column(name = "updated_by") private UUID updatedBy;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected EventRetentionPolicy() {}

    public EventRetentionPolicy(UUID organizationId) {
        this.organizationId = organizationId;
    }

    @PrePersist @PreUpdate
    void touch() { updatedAt = Instant.now(); }

    public void update(int infoDays, int warnDays, int errorDays, int criticalDays, UUID updatedBy) {
        this.infoDays = infoDays;
        this.warnDays = warnDays;
        this.errorDays = errorDays;
        this.criticalDays = criticalDays;
        this.updatedBy = updatedBy;
    }

    public int daysFor(EventLevel level) {
        return switch (level) {
            case INFO -> infoDays;
            case WARN -> warnDays;
            case ERROR -> errorDays;
            case CRITICAL -> criticalDays;
        };
    }

    public UUID getOrganizationId() { return organizationId; }
    public int getInfoDays() { return infoDays; }
    public int getWarnDays() { return warnDays; }
    public int getErrorDays() { return errorDays; }
    public int getCriticalDays() { return criticalDays; }
    public UUID getUpdatedBy() { return updatedBy; }
    public Instant getUpdatedAt() { return updatedAt; }
}
