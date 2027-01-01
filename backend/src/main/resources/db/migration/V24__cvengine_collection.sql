ALTER TABLE incidents DROP CONSTRAINT ck_incident_source,
    ADD CONSTRAINT ck_incident_source
    CHECK (source_type IN ('HTTP_MONITOR', 'TCP_MONITOR', 'HEARTBEAT', 'ISSUE', 'POWER',
                           'LOGIN_FAILURE', 'GATEWAY_HEALTH', 'CVENGINE'));

CREATE TABLE cvengine_collections (
    id uuid PRIMARY KEY,
    organization_id uuid NOT NULL REFERENCES organizations(id),
    source varchar(10) NOT NULL CHECK (source IN ('MANAGED','EXTERNAL')),
    origin varchar(255) NOT NULL,
    project varchar(100) NOT NULL,
    revision uuid NOT NULL,
    minutes integer NOT NULL CHECK (minutes IN (0,15,60,360,1440)),
    next_at timestamptz,
    lease uuid,
    lease_until timestamptz,
    failed_at timestamptz,
    collected_at timestamptz,
    total integer,
    opened integer,
    eligible jsonb NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE (organization_id, source, origin, project),
    UNIQUE (organization_id, source, revision),
    CHECK ((minutes = 0) = (next_at IS NULL)),
    CHECK ((lease IS NULL) = (lease_until IS NULL))
);
CREATE INDEX ix_cvengine_due ON cvengine_collections (next_at) WHERE minutes > 0;
