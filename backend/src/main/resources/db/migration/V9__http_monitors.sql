CREATE TABLE http_monitors (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    system_id UUID NOT NULL,
    environment_id UUID NOT NULL,
    name VARCHAR(160) NOT NULL,
    url VARCHAR(2000) NOT NULL,
    method VARCHAR(10) NOT NULL DEFAULT 'GET',
    interval_seconds INTEGER NOT NULL DEFAULT 60,
    timeout_ms INTEGER NOT NULL DEFAULT 5000,
    expected_status INTEGER NOT NULL DEFAULT 200,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    state VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    consecutive_successes INTEGER NOT NULL DEFAULT 0,
    last_checked_at TIMESTAMPTZ,
    last_response_time_ms INTEGER,
    last_http_status INTEGER,
    last_error VARCHAR(500),
    next_run_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lease_owner VARCHAR(120),
    lease_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_http_monitor_org_id UNIQUE (organization_id, id),
    CONSTRAINT fk_http_monitor_system_tenant FOREIGN KEY (organization_id, system_id)
        REFERENCES monitored_systems (organization_id, id),
    CONSTRAINT fk_http_monitor_environment_tenant FOREIGN KEY (organization_id, environment_id)
        REFERENCES environments (organization_id, id),
    CONSTRAINT ck_http_monitor_method CHECK (method IN ('GET', 'HEAD')),
    CONSTRAINT ck_http_monitor_interval CHECK (interval_seconds >= 30),
    CONSTRAINT ck_http_monitor_timeout CHECK (timeout_ms BETWEEN 100 AND 10000 AND timeout_ms < interval_seconds * 1000),
    CONSTRAINT ck_http_monitor_expected_status CHECK (expected_status BETWEEN 100 AND 599),
    CONSTRAINT ck_http_monitor_state CHECK (state IN ('UP', 'DEGRADED', 'DOWN', 'UNKNOWN'))
);

CREATE INDEX ix_http_monitor_org_state ON http_monitors (organization_id, state, updated_at DESC);
CREATE INDEX ix_http_monitor_due ON http_monitors (next_run_at, lease_until) WHERE enabled = TRUE;
CREATE INDEX ix_http_monitor_org_environment ON http_monitors (organization_id, environment_id, name);
