CREATE TABLE tcp_monitors (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    system_id UUID NOT NULL,
    environment_id UUID NOT NULL,
    name VARCHAR(160) NOT NULL,
    host VARCHAR(253) NOT NULL,
    port INTEGER NOT NULL,
    interval_seconds INTEGER NOT NULL DEFAULT 60,
    timeout_ms INTEGER NOT NULL DEFAULT 5000,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    state VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    consecutive_successes INTEGER NOT NULL DEFAULT 0,
    last_checked_at TIMESTAMPTZ,
    last_response_time_ms INTEGER,
    last_result VARCHAR(30),
    last_error VARCHAR(500),
    next_run_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lease_owner VARCHAR(120),
    lease_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_tcp_monitor_org_id UNIQUE (organization_id, id),
    CONSTRAINT fk_tcp_monitor_system_tenant FOREIGN KEY (organization_id, system_id)
        REFERENCES monitored_systems (organization_id, id),
    CONSTRAINT fk_tcp_monitor_environment_tenant FOREIGN KEY (organization_id, environment_id)
        REFERENCES environments (organization_id, id),
    CONSTRAINT ck_tcp_monitor_port CHECK (port BETWEEN 1 AND 65535),
    CONSTRAINT ck_tcp_monitor_interval CHECK (interval_seconds >= 30),
    CONSTRAINT ck_tcp_monitor_timeout CHECK (timeout_ms BETWEEN 100 AND 10000 AND timeout_ms < interval_seconds * 1000),
    CONSTRAINT ck_tcp_monitor_state CHECK (state IN ('UP', 'DEGRADED', 'DOWN', 'UNKNOWN'))
);

CREATE INDEX ix_tcp_monitor_org_state ON tcp_monitors (organization_id, state, updated_at DESC);
CREATE INDEX ix_tcp_monitor_due ON tcp_monitors (next_run_at, lease_until) WHERE enabled = TRUE;
CREATE INDEX ix_tcp_monitor_org_environment ON tcp_monitors (organization_id, environment_id, name);
