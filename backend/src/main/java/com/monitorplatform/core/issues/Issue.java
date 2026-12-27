package com.monitorplatform.core.issues;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "issues")
public class Issue {
    @Id private UUID id;
    @Column(name = "organization_id", nullable = false) private UUID organizationId;
    @Column(name = "system_id", nullable = false) private UUID systemId;
    @Column(name = "environment_id", nullable = false) private UUID environmentId;
    @Column(nullable = false, length = 80) private String fingerprint;
    @Column(name = "fingerprint_version", nullable = false, length = 20) private String fingerprintVersion;
    @Column(nullable = false, length = 200) private String title;
    @Column(name = "main_frame", length = 1000) private String mainFrame;
    @Column(name = "first_seen", nullable = false) private Instant firstSeen;
    @Column(name = "last_seen", nullable = false) private Instant lastSeen;
    @Column(nullable = false) private long occurrences;
    @Column(name = "retained_occurrences", nullable = false) private long retainedOccurrences;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 30) private IssueStatus status;
    @Column(name = "reconciled_at", nullable = false) private Instant reconciledAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected Issue() {}

    Issue(UUID id, UUID organizationId, UUID systemId, UUID environmentId,
            String fingerprint, String title, String mainFrame, Instant firstSeen,
            Instant lastSeen, long occurrences, long retainedOccurrences, IssueStatus status) {
        this.id = id;
        this.organizationId = organizationId;
        this.systemId = systemId;
        this.environmentId = environmentId;
        this.fingerprint = fingerprint;
        this.fingerprintVersion = fingerprint.substring(0, fingerprint.indexOf(':'));
        this.title = title;
        this.mainFrame = mainFrame;
        this.firstSeen = firstSeen;
        this.lastSeen = lastSeen;
        this.occurrences = occurrences;
        this.retainedOccurrences = retainedOccurrences;
        this.status = status;
        this.reconciledAt = lastSeen;
        this.createdAt = firstSeen;
        this.updatedAt = lastSeen;
    }

    public void changeStatus(IssueStatus status) {
        this.status = status;
        this.updatedAt = Instant.now();
    }

    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public UUID getSystemId() { return systemId; }
    public UUID getEnvironmentId() { return environmentId; }
    public String getFingerprint() { return fingerprint; }
    public String getFingerprintVersion() { return fingerprintVersion; }
    public String getTitle() { return title; }
    public String getMainFrame() { return mainFrame; }
    public Instant getFirstSeen() { return firstSeen; }
    public Instant getLastSeen() { return lastSeen; }
    public long getOccurrences() { return occurrences; }
    public long getRetainedOccurrences() { return retainedOccurrences; }
    public IssueStatus getStatus() { return status; }
    public Instant getReconciledAt() { return reconciledAt; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
