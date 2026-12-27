package com.monitorplatform.core.inventory;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "integration_api_keys")
public class IntegrationApiKey {
    @Id private UUID id;
    @Column(name = "organization_id", nullable = false) private UUID organizationId;
    @Column(name = "environment_id", nullable = false) private UUID environmentId;
    @Column(nullable = false, length = 120) private String name;
    @Column(length = 500) private String purpose;
    @Column(length = 160) private String responsible;
    @Column(name = "key_prefix", nullable = false, length = 20) private String keyPrefix;
    @Column(name = "token_hash", nullable = false, length = 64) private String tokenHash;
    @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb")
    private Set<ApiKeyScope> scopes = new HashSet<>();
    @Column(name = "expires_at") private Instant expiresAt;
    @Column(name = "last_used_at") private Instant lastUsedAt;
    @Column(name = "revoked_at") private Instant revokedAt;
    @Column(name = "created_by", nullable = false) private UUID createdBy;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;

    protected IntegrationApiKey() {}
    public IntegrationApiKey(UUID organizationId, UUID environmentId, String name,
            String keyPrefix, String tokenHash, Set<ApiKeyScope> scopes,
            Instant expiresAt, UUID createdBy) {
        this(organizationId, environmentId, name, null, null, keyPrefix, tokenHash,
                scopes, expiresAt, createdBy);
    }
    public IntegrationApiKey(UUID organizationId, UUID environmentId, String name,
            String purpose, String responsible, String keyPrefix, String tokenHash,
            Set<ApiKeyScope> scopes, Instant expiresAt, UUID createdBy) {
        this.id = UuidV7.randomUuid();
        this.organizationId = organizationId;
        this.environmentId = environmentId;
        this.name = name.trim();
        this.purpose = optional(purpose);
        this.responsible = optional(responsible);
        rotate(keyPrefix, tokenHash);
        this.scopes = new HashSet<>(scopes);
        this.expiresAt = expiresAt;
        this.createdBy = createdBy;
    }
    @PrePersist void onCreate() {
        if (id == null) id = UuidV7.randomUuid();
        createdAt = Instant.now();
    }
    public void rotate(String keyPrefix, String tokenHash) {
        this.keyPrefix = keyPrefix;
        this.tokenHash = tokenHash;
        this.revokedAt = null;
        this.lastUsedAt = null;
    }
    public void revoke() { if (revokedAt == null) revokedAt = Instant.now(); }
    private static String optional(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public UUID getEnvironmentId() { return environmentId; }
    public String getName() { return name; }
    public String getPurpose() { return purpose; }
    public String getResponsible() { return responsible; }
    public String getKeyPrefix() { return keyPrefix; }
    String getTokenHash() { return tokenHash; }
    public Set<ApiKeyScope> getScopes() { return Set.copyOf(scopes); }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getLastUsedAt() { return lastUsedAt; }
    public Instant getRevokedAt() { return revokedAt; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
}
