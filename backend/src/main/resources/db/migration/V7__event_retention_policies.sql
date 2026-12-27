CREATE TABLE event_retention_policies (
    organization_id UUID PRIMARY KEY REFERENCES organizations(id),
    info_days INTEGER NOT NULL DEFAULT 7,
    warn_days INTEGER NOT NULL DEFAULT 30,
    error_days INTEGER NOT NULL DEFAULT 90,
    critical_days INTEGER NOT NULL DEFAULT 180,
    updated_by UUID REFERENCES app_users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_event_retention_info CHECK (info_days BETWEEN 1 AND 3650),
    CONSTRAINT ck_event_retention_warn CHECK (warn_days BETWEEN 1 AND 3650),
    CONSTRAINT ck_event_retention_error CHECK (error_days BETWEEN 1 AND 3650),
    CONSTRAINT ck_event_retention_critical CHECK (critical_days BETWEEN 1 AND 3650)
);

INSERT INTO event_retention_policies (organization_id)
SELECT id FROM organizations
ON CONFLICT (organization_id) DO NOTHING;
