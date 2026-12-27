package com.monitorplatform.core.security;

import com.monitorplatform.core.shared.UuidV7;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "security_audit_records")
public class SecurityAuditRecord {
    @Id private UUID id;
    @Column(name = "actor_user_id") private UUID actorUserId;
    @Column(name = "organization_id") private UUID organizationId;
    @Column(nullable = false, length = 100) private String action;
    @Column(name = "subject_type", length = 80) private String subjectType;
    @Column(name = "subject_id", length = 160) private String subjectId;
    @Column(name = "ip_address", length = 64) private String ipAddress;
    @Column(name = "user_agent", length = 500) private String userAgent;
    @Column(name = "correlation_id", nullable = false, length = 100) private String correlationId;
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb") private Map<String, Object> details = Map.of();
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;

    protected SecurityAuditRecord() {}
    public SecurityAuditRecord(UUID actorUserId, UUID organizationId, String action,
            String subjectType, String subjectId, String ipAddress, String userAgent,
            String correlationId, Map<String, Object> details) {
        this.id = UuidV7.randomUuid();
        this.actorUserId = actorUserId;
        this.organizationId = organizationId;
        this.action = action;
        this.subjectType = subjectType;
        this.subjectId = subjectId;
        this.ipAddress = truncate(ipAddress, 64);
        this.userAgent = truncate(userAgent, 500);
        this.correlationId = correlationId;
        this.details = details == null ? Map.of() : Map.copyOf(details);
    }
    @PrePersist void onCreate() {
        if (id == null) id = UuidV7.randomUuid();
        createdAt = Instant.now();
    }
    private static String truncate(String value, int max) {
        return value == null || value.length() <= max ? value : value.substring(0, max);
    }
}
