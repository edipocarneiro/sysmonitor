package com.monitorplatform.core.tenant;

import com.monitorplatform.core.identity.User;
import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "organization_invitations")
public class OrganizationInvitation {
    @Id private UUID id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "organization_id", nullable = false)
    private Organization organization;
    @Column(nullable = false, length = 320) private String email;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 30)
    private MembershipRole role;
    @Column(name = "token_hash", nullable = false, length = 64) private String tokenHash;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    @Column(name = "used_at") private Instant usedAt;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "created_by", nullable = false)
    private User createdBy;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;

    protected OrganizationInvitation() {}
    public OrganizationInvitation(Organization organization, String email, MembershipRole role,
            String tokenHash, Instant expiresAt, User createdBy) {
        this.id = UuidV7.randomUuid();
        this.organization = organization;
        this.email = User.normalizeEmail(email);
        this.role = role;
        this.tokenHash = tokenHash;
        this.expiresAt = expiresAt;
        this.createdBy = createdBy;
    }
    @PrePersist void onCreate() {
        if (id == null) id = UuidV7.randomUuid();
        createdAt = Instant.now();
    }
    public UUID getId() { return id; }
    public Organization getOrganization() { return organization; }
    public String getEmail() { return email; }
    public MembershipRole getRole() { return role; }
    public String getTokenHash() { return tokenHash; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getUsedAt() { return usedAt; }
    public void markUsed() { usedAt = Instant.now(); }
}
