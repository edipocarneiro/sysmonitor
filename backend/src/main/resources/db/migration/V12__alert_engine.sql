CREATE TABLE alert_channels (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    name VARCHAR(160) NOT NULL,
    type VARCHAR(20) NOT NULL,
    destination VARCHAR(2000) NOT NULL,
    encrypted_secret TEXT,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_alert_channel_org_id UNIQUE (organization_id, id),
    CONSTRAINT ck_alert_channel_type CHECK (type IN ('EMAIL', 'WEBHOOK'))
);

CREATE TABLE alert_rules (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    channel_id UUID NOT NULL,
    name VARCHAR(160) NOT NULL,
    source_type VARCHAR(30) NOT NULL,
    minimum_occurrences INTEGER NOT NULL DEFAULT 1,
    cooldown_seconds INTEGER NOT NULL DEFAULT 900,
    notify_recovery BOOLEAN NOT NULL DEFAULT TRUE,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    mute_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_alert_rule_org_id UNIQUE (organization_id, id),
    CONSTRAINT fk_alert_rule_channel_tenant FOREIGN KEY (organization_id, channel_id)
        REFERENCES alert_channels (organization_id, id),
    CONSTRAINT ck_alert_rule_source CHECK (source_type IN ('HTTP_MONITOR', 'TCP_MONITOR', 'HEARTBEAT', 'ISSUE')),
    CONSTRAINT ck_alert_rule_occurrences CHECK (minimum_occurrences BETWEEN 1 AND 1000000),
    CONSTRAINT ck_alert_rule_cooldown CHECK (cooldown_seconds BETWEEN 0 AND 604800)
);

CREATE TABLE maintenance_windows (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    reason VARCHAR(300) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_maintenance_window_range CHECK (ends_at > starts_at)
);

CREATE TABLE alert_notifications (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    rule_id UUID NOT NULL,
    channel_id UUID NOT NULL,
    incident_id UUID,
    problem_key VARCHAR(300) NOT NULL,
    kind VARCHAR(20) NOT NULL,
    title VARCHAR(300) NOT NULL,
    body TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    delivered_at TIMESTAMPTZ,
    last_error VARCHAR(500),
    idempotency_key VARCHAR(500) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_alert_notification_rule_tenant FOREIGN KEY (organization_id, rule_id)
        REFERENCES alert_rules (organization_id, id),
    CONSTRAINT fk_alert_notification_channel_tenant FOREIGN KEY (organization_id, channel_id)
        REFERENCES alert_channels (organization_id, id),
    CONSTRAINT ck_alert_notification_kind CHECK (kind IN ('TRIGGER', 'RECOVERY')),
    CONSTRAINT ck_alert_notification_status CHECK (status IN ('PENDING', 'RETRY', 'DELIVERED', 'SUPPRESSED', 'DEAD_LETTER'))
);

CREATE TABLE alert_outbox (
    id UUID PRIMARY KEY,
    notification_id UUID NOT NULL UNIQUE REFERENCES alert_notifications(id) ON DELETE CASCADE,
    available_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lease_owner VARCHAR(120),
    lease_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ix_alert_rule_org_source ON alert_rules (organization_id, source_type, enabled);
CREATE INDEX ix_alert_notification_org_created ON alert_notifications (organization_id, created_at DESC);
CREATE INDEX ix_alert_outbox_due ON alert_outbox (available_at, lease_until);
CREATE INDEX ix_maintenance_window_active ON maintenance_windows (organization_id, starts_at, ends_at);
