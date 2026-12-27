CREATE TABLE monitored_systems (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    name VARCHAR(160) NOT NULL,
    slug VARCHAR(80) NOT NULL,
    description VARCHAR(1000),
    criticality VARCHAR(30) NOT NULL,
    status VARCHAR(30) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_system_org_slug UNIQUE (organization_id, slug),
    CONSTRAINT uq_system_org_id UNIQUE (organization_id, id),
    CONSTRAINT ck_system_criticality CHECK (criticality IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT ck_system_status CHECK (status IN ('ACTIVE', 'ARCHIVED'))
);

CREATE INDEX ix_system_org_status_name
    ON monitored_systems (organization_id, status, name);

CREATE TABLE environments (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    system_id UUID NOT NULL,
    name VARCHAR(120) NOT NULL,
    type VARCHAR(30) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_environment_org_id UNIQUE (organization_id, id),
    CONSTRAINT fk_environment_system_tenant FOREIGN KEY (organization_id, system_id)
        REFERENCES monitored_systems (organization_id, id),
    CONSTRAINT ck_environment_type CHECK (type IN ('PRODUCTION', 'STAGING', 'DEVELOPMENT', 'TEST', 'OTHER'))
);

CREATE UNIQUE INDEX uq_environment_system_name_ci
    ON environments (organization_id, system_id, LOWER(name));
CREATE INDEX ix_environment_org_system
    ON environments (organization_id, system_id, enabled);

CREATE TABLE monitored_servers (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    agent_id UUID,
    name VARCHAR(160) NOT NULL,
    hostname VARCHAR(255),
    operating_system VARCHAR(160),
    agent_version VARCHAR(80),
    ip_address VARCHAR(64),
    last_seen_at TIMESTAMPTZ,
    status VARCHAR(30) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_server_org_id UNIQUE (organization_id, id),
    CONSTRAINT uq_server_org_agent UNIQUE (organization_id, agent_id),
    CONSTRAINT ck_server_status CHECK (status IN ('ACTIVE', 'DISABLED', 'ARCHIVED'))
);

CREATE INDEX ix_server_org_status_name
    ON monitored_servers (organization_id, status, name);

CREATE TABLE environment_deployments (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    environment_id UUID NOT NULL,
    server_id UUID NOT NULL,
    primary_deployment BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_deployment_environment_tenant FOREIGN KEY (organization_id, environment_id)
        REFERENCES environments (organization_id, id),
    CONSTRAINT fk_deployment_server_tenant FOREIGN KEY (organization_id, server_id)
        REFERENCES monitored_servers (organization_id, id),
    CONSTRAINT uq_deployment_environment_server UNIQUE (organization_id, environment_id, server_id)
);

CREATE UNIQUE INDEX uq_deployment_primary_environment
    ON environment_deployments (organization_id, environment_id)
    WHERE primary_deployment;
CREATE INDEX ix_deployment_org_server
    ON environment_deployments (organization_id, server_id);

CREATE TABLE integration_api_keys (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id),
    environment_id UUID NOT NULL,
    name VARCHAR(120) NOT NULL,
    key_prefix VARCHAR(20) NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    scopes JSONB NOT NULL,
    expires_at TIMESTAMPTZ,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_by UUID NOT NULL REFERENCES app_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_api_key_environment_tenant FOREIGN KEY (organization_id, environment_id)
        REFERENCES environments (organization_id, id),
    CONSTRAINT uq_api_key_token_hash UNIQUE (token_hash),
    CONSTRAINT ck_api_key_scopes_array CHECK (jsonb_typeof(scopes) = 'array')
);

CREATE INDEX ix_api_key_org_environment_created
    ON integration_api_keys (organization_id, environment_id, created_at DESC);
CREATE INDEX ix_api_key_active_hash
    ON integration_api_keys (token_hash)
    WHERE revoked_at IS NULL;
