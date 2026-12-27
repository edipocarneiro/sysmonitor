package com.monitorplatform.core.identity;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "password_recovery_tokens")
public class PasswordRecoveryToken {
    @Id private UUID id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;
    @Column(name = "token_hash", nullable = false, length = 64) private String tokenHash;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    @Column(name = "used_at") private Instant usedAt;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;

    protected PasswordRecoveryToken() {}
    public PasswordRecoveryToken(User user, String tokenHash, Instant expiresAt) {
        this.id = UuidV7.randomUuid();
        this.user = user;
        this.tokenHash = tokenHash;
        this.expiresAt = expiresAt;
    }
    @PrePersist void onCreate() {
        if (id == null) id = UuidV7.randomUuid();
        createdAt = Instant.now();
    }
    public User getUser() { return user; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getUsedAt() { return usedAt; }
    public void markUsed() { usedAt = Instant.now(); }
}
