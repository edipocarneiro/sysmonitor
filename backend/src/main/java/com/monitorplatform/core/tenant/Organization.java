package com.monitorplatform.core.tenant;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;

@Entity
@Table(name = "organizations")
public class Organization {

    @Id
    private UUID id;
    @Column(nullable = false, length = 80, unique = true)
    private String slug;
    @Column(name = "display_name", nullable = false, length = 160)
    private String displayName;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 30)
    private OrganizationStatus status = OrganizationStatus.ACTIVE;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Organization() {
    }

    public Organization(String slug, String displayName) {
        this.id = UuidV7.randomUuid();
        this.slug = normalizeSlug(slug);
        this.displayName = displayName.trim();
    }

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (id == null) id = UuidV7.randomUuid();
        createdAt = now;
        updatedAt = now;
        slug = normalizeSlug(slug);
    }

    @PreUpdate
    void onUpdate() { updatedAt = Instant.now(); }

    public static String normalizeSlug(String value) {
        return value.trim().toLowerCase(Locale.ROOT);
    }

    public UUID getId() { return id; }
    public String getSlug() { return slug; }
    public String getDisplayName() { return displayName; }
    public OrganizationStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public void setDisplayName(String displayName) { this.displayName = displayName.trim(); }
    public void setStatus(OrganizationStatus status) { this.status = status; }
}
