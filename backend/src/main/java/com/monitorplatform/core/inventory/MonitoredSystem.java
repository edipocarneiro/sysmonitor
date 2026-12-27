package com.monitorplatform.core.inventory;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "monitored_systems")
public class MonitoredSystem {
    @Id private UUID id;
    @Column(name = "organization_id", nullable = false) private UUID organizationId;
    @Column(nullable = false, length = 160) private String name;
    @Column(nullable = false, length = 80) private String slug;
    @Column(length = 1000) private String description;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 30)
    private SystemKind kind = SystemKind.SERVICE;
    @Column(name = "owner_team", length = 160) private String ownerTeam;
    @Column(name = "repository_url", length = 500) private String repositoryUrl;
    @Column(name = "service_url", length = 500) private String serviceUrl;
    @Column(length = 160) private String runtime;
    @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb")
    private Set<String> tags = new LinkedHashSet<>();
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 30)
    private SystemCriticality criticality = SystemCriticality.MEDIUM;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 30)
    private SystemStatus status = SystemStatus.ACTIVE;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected MonitoredSystem() {}

    public MonitoredSystem(UUID organizationId, String name, String slug,
            String description, SystemCriticality criticality) {
        this(organizationId, name, slug, description, criticality, SystemKind.SERVICE,
                null, null, null, null, Set.of());
    }

    public MonitoredSystem(UUID organizationId, String name, String slug,
            String description, SystemCriticality criticality, SystemKind kind,
            String ownerTeam, String repositoryUrl, String serviceUrl, String runtime,
            Set<String> tags) {
        this.id = UuidV7.randomUuid();
        this.organizationId = organizationId;
        this.name = name.trim();
        this.slug = normalizeSlug(slug);
        update(name, description, criticality, kind, ownerTeam, repositoryUrl, serviceUrl, runtime, tags);
    }

    @PrePersist void onCreate() {
        Instant now = Instant.now();
        if (id == null) id = UuidV7.randomUuid();
        createdAt = now;
        updatedAt = now;
    }
    @PreUpdate void onUpdate() { updatedAt = Instant.now(); }

    public static String normalizeSlug(String value) {
        return value.trim().toLowerCase(Locale.ROOT);
    }
    private static String normalizeOptional(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
    public void update(String name, String description, SystemCriticality criticality) {
        update(name, description, criticality, kind, ownerTeam, repositoryUrl, serviceUrl, runtime, tags);
    }
    public void update(String name, String description, SystemCriticality criticality,
            SystemKind kind, String ownerTeam, String repositoryUrl, String serviceUrl,
            String runtime, Set<String> tags) {
        this.name = name.trim();
        this.description = normalizeOptional(description);
        this.criticality = criticality == null ? SystemCriticality.MEDIUM : criticality;
        this.kind = kind == null ? SystemKind.SERVICE : kind;
        this.ownerTeam = normalizeOptional(ownerTeam);
        this.repositoryUrl = normalizeOptional(repositoryUrl);
        this.serviceUrl = normalizeOptional(serviceUrl);
        this.runtime = normalizeOptional(runtime);
        this.tags = normalizeTags(tags);
    }
    private static Set<String> normalizeTags(Set<String> values) {
        if (values == null) return new LinkedHashSet<>();
        LinkedHashSet<String> normalized = new LinkedHashSet<>();
        values.stream().filter(value -> value != null && !value.isBlank())
                .map(String::trim).forEach(normalized::add);
        return normalized;
    }
    public void archive() { status = SystemStatus.ARCHIVED; }

    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public String getName() { return name; }
    public String getSlug() { return slug; }
    public String getDescription() { return description; }
    public SystemKind getKind() { return kind; }
    public String getOwnerTeam() { return ownerTeam; }
    public String getRepositoryUrl() { return repositoryUrl; }
    public String getServiceUrl() { return serviceUrl; }
    public String getRuntime() { return runtime; }
    public Set<String> getTags() { return Set.copyOf(tags); }
    public SystemCriticality getCriticality() { return criticality; }
    public SystemStatus getStatus() { return status; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
