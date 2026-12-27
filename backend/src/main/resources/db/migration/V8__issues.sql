CREATE TABLE issues (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    system_id UUID NOT NULL,
    environment_id UUID NOT NULL,
    fingerprint VARCHAR(80) NOT NULL,
    fingerprint_version VARCHAR(20) NOT NULL,
    title VARCHAR(200) NOT NULL,
    main_frame VARCHAR(1000),
    first_seen TIMESTAMPTZ NOT NULL,
    last_seen TIMESTAMPTZ NOT NULL,
    occurrences BIGINT NOT NULL,
    retained_occurrences BIGINT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN',
    reconciled_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_issue_org_id UNIQUE (organization_id, id),
    CONSTRAINT uq_issue_org_environment_fingerprint UNIQUE
        (organization_id, environment_id, fingerprint),
    CONSTRAINT fk_issue_system_tenant FOREIGN KEY (organization_id, system_id)
        REFERENCES monitored_systems (organization_id, id),
    CONSTRAINT fk_issue_environment_tenant FOREIGN KEY (organization_id, environment_id)
        REFERENCES environments (organization_id, id),
    CONSTRAINT ck_issue_status CHECK (status IN ('OPEN', 'RESOLVED', 'IGNORED')),
    CONSTRAINT ck_issue_occurrences CHECK (occurrences >= 1),
    CONSTRAINT ck_issue_retained_occurrences CHECK (retained_occurrences >= 0),
    CONSTRAINT ck_issue_seen_order CHECK (first_seen <= last_seen)
);

CREATE INDEX ix_issue_org_status_last_seen
    ON issues (organization_id, status, last_seen DESC, id DESC);
CREATE INDEX ix_issue_org_system_environment
    ON issues (organization_id, system_id, environment_id, last_seen DESC);
