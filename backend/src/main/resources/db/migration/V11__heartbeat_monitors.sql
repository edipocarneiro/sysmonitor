CREATE TABLE heartbeat_monitors (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    system_id UUID NOT NULL,
    environment_id UUID NOT NULL,
    name VARCHAR(160) NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    token_hint VARCHAR(12) NOT NULL,
    expected_interval_seconds INTEGER NOT NULL,
    grace_period_seconds INTEGER NOT NULL DEFAULT 1800,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    state VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    last_received_at TIMESTAMPTZ,
    last_late_at TIMESTAMPTZ,
    last_missing_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_heartbeat_monitor_org_id UNIQUE (organization_id, id),
    CONSTRAINT fk_heartbeat_monitor_system_tenant FOREIGN KEY (organization_id, system_id)
        REFERENCES monitored_systems (organization_id, id),
    CONSTRAINT fk_heartbeat_monitor_environment_tenant FOREIGN KEY (organization_id, environment_id)
        REFERENCES environments (organization_id, id),
    CONSTRAINT ck_heartbeat_expected_interval CHECK (expected_interval_seconds BETWEEN 60 AND 2592000),
    CONSTRAINT ck_heartbeat_grace_period CHECK (grace_period_seconds BETWEEN 0 AND 604800),
    CONSTRAINT ck_heartbeat_state CHECK (state IN ('OK', 'LATE', 'MISSING', 'UNKNOWN'))
);

CREATE INDEX ix_heartbeat_monitor_org_state ON heartbeat_monitors (organization_id, state, updated_at DESC);
CREATE INDEX ix_heartbeat_monitor_evaluation ON heartbeat_monitors (enabled, state, last_received_at, created_at);
