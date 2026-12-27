CREATE TABLE incidents (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    system_id UUID,
    problem_key VARCHAR(300) NOT NULL,
    source_type VARCHAR(30) NOT NULL,
    source_id UUID NOT NULL,
    severity VARCHAR(20) NOT NULL,
    title VARCHAR(300) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    cause VARCHAR(1000),
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    acknowledged_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_incident_org_id UNIQUE (organization_id, id),
    CONSTRAINT ck_incident_source CHECK (source_type IN ('HTTP_MONITOR', 'TCP_MONITOR', 'HEARTBEAT', 'ISSUE')),
    CONSTRAINT ck_incident_severity CHECK (severity IN ('WARNING', 'ERROR', 'CRITICAL')),
    CONSTRAINT ck_incident_status CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED'))
);

CREATE UNIQUE INDEX uq_incident_open_problem ON incidents (organization_id, problem_key)
    WHERE status IN ('OPEN', 'ACKNOWLEDGED');
CREATE INDEX ix_incident_org_status ON incidents (organization_id, status, started_at DESC);

CREATE TABLE incident_events (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    incident_id UUID NOT NULL,
    type VARCHAR(30) NOT NULL,
    message VARCHAR(1000) NOT NULL,
    actor_user_id UUID,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_incident_event_incident_tenant FOREIGN KEY (organization_id, incident_id)
        REFERENCES incidents (organization_id, id),
    CONSTRAINT ck_incident_event_type CHECK (type IN ('OPENED', 'SIGNAL', 'ACKNOWLEDGED', 'RECOVERED', 'RESOLVED', 'ALERT_QUEUED', 'ALERT_SUPPRESSED'))
);

CREATE INDEX ix_incident_event_timeline ON incident_events (organization_id, incident_id, occurred_at, id);
ALTER TABLE alert_notifications ADD CONSTRAINT fk_alert_notification_incident_tenant
    FOREIGN KEY (organization_id, incident_id) REFERENCES incidents (organization_id, id);
