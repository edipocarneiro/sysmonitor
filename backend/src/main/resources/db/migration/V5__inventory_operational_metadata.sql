ALTER TABLE monitored_systems
    ADD COLUMN kind VARCHAR(30) NOT NULL DEFAULT 'SERVICE',
    ADD COLUMN owner_team VARCHAR(160),
    ADD COLUMN repository_url VARCHAR(500),
    ADD COLUMN service_url VARCHAR(500),
    ADD COLUMN runtime VARCHAR(160),
    ADD COLUMN tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD CONSTRAINT ck_system_kind CHECK (kind IN (
        'API', 'BACKEND', 'FRONTEND', 'WORKER', 'SERVICE', 'DATABASE', 'EXTERNAL', 'OTHER'
    )),
    ADD CONSTRAINT ck_system_tags_array CHECK (jsonb_typeof(tags) = 'array');

ALTER TABLE environments
    ADD COLUMN base_url VARCHAR(500),
    ADD COLUMN region VARCHAR(120),
    ADD COLUMN timezone VARCHAR(80),
    ADD COLUMN expected_availability NUMERIC(5, 2),
    ADD COLUMN notes VARCHAR(1000),
    ADD CONSTRAINT ck_environment_expected_availability CHECK (
        expected_availability IS NULL OR expected_availability BETWEEN 0 AND 100
    );

ALTER TABLE monitored_servers
    ADD COLUMN server_type VARCHAR(30) NOT NULL DEFAULT 'OTHER',
    ADD COLUMN operating_system_version VARCHAR(80),
    ADD COLUMN provider VARCHAR(120),
    ADD COLUMN region VARCHAR(120),
    ADD COLUMN timezone VARCHAR(80),
    ADD COLUMN purpose VARCHAR(500),
    ADD COLUMN tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN monitoring_method VARCHAR(30) NOT NULL DEFAULT 'MANUAL',
    ADD CONSTRAINT ck_server_type CHECK (server_type IN (
        'VPS', 'VIRTUAL_MACHINE', 'PHYSICAL', 'CONTAINER_HOST', 'OTHER'
    )),
    ADD CONSTRAINT ck_server_monitoring_method CHECK (monitoring_method IN ('MANUAL', 'AGENT')),
    ADD CONSTRAINT ck_server_tags_array CHECK (jsonb_typeof(tags) = 'array');

ALTER TABLE environment_deployments
    ADD COLUMN port INTEGER,
    ADD COLUMN protocol VARCHAR(20),
    ADD COLUMN process_name VARCHAR(160),
    ADD COLUMN context_path VARCHAR(255),
    ADD COLUMN health_path VARCHAR(500),
    ADD COLUMN notes VARCHAR(1000),
    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD CONSTRAINT ck_deployment_port CHECK (port IS NULL OR port BETWEEN 1 AND 65535),
    ADD CONSTRAINT ck_deployment_protocol CHECK (
        protocol IS NULL OR protocol IN ('HTTP', 'HTTPS', 'TCP', 'OTHER')
    );

ALTER TABLE integration_api_keys
    ADD COLUMN purpose VARCHAR(500),
    ADD COLUMN responsible VARCHAR(160);
