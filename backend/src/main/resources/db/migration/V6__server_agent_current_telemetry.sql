ALTER TABLE monitored_servers
    ADD COLUMN agent_token_prefix VARCHAR(24),
    ADD COLUMN agent_token_hash VARCHAR(64),
    ADD COLUMN telemetry_refresh_requested_at TIMESTAMPTZ,
    ADD COLUMN telemetry_collected_at TIMESTAMPTZ,
    ADD COLUMN telemetry_received_at TIMESTAMPTZ,
    ADD COLUMN cpu_usage_percent NUMERIC(5, 2),
    ADD COLUMN memory_total_bytes BIGINT,
    ADD COLUMN memory_available_bytes BIGINT,
    ADD COLUMN disk_total_bytes BIGINT,
    ADD COLUMN disk_available_bytes BIGINT,
    ADD COLUMN uptime_seconds BIGINT,
    ADD COLUMN load_average_1m NUMERIC(8, 2),
    ADD COLUMN load_average_5m NUMERIC(8, 2),
    ADD COLUMN load_average_15m NUMERIC(8, 2),
    ADD COLUMN telemetry_disks JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN telemetry_services JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD CONSTRAINT ck_server_agent_credential_pair CHECK (
        (agent_token_prefix IS NULL AND agent_token_hash IS NULL)
        OR (agent_id IS NOT NULL AND agent_token_prefix IS NOT NULL AND agent_token_hash IS NOT NULL)
    ),
    ADD CONSTRAINT ck_server_cpu_usage CHECK (
        cpu_usage_percent IS NULL OR cpu_usage_percent BETWEEN 0 AND 100
    ),
    ADD CONSTRAINT ck_server_memory_values CHECK (
        (memory_total_bytes IS NULL AND memory_available_bytes IS NULL)
        OR (memory_total_bytes >= 0 AND memory_available_bytes BETWEEN 0 AND memory_total_bytes)
    ),
    ADD CONSTRAINT ck_server_disk_values CHECK (
        (disk_total_bytes IS NULL AND disk_available_bytes IS NULL)
        OR (disk_total_bytes >= 0 AND disk_available_bytes BETWEEN 0 AND disk_total_bytes)
    ),
    ADD CONSTRAINT ck_server_uptime CHECK (uptime_seconds IS NULL OR uptime_seconds >= 0),
    ADD CONSTRAINT ck_server_telemetry_disks_array CHECK (jsonb_typeof(telemetry_disks) = 'array'),
    ADD CONSTRAINT ck_server_telemetry_services_array CHECK (jsonb_typeof(telemetry_services) = 'array');

CREATE UNIQUE INDEX uq_server_agent_token_hash
    ON monitored_servers (agent_token_hash)
    WHERE agent_token_hash IS NOT NULL;

CREATE INDEX ix_server_agent_auth
    ON monitored_servers (organization_id, agent_id, agent_token_hash)
    WHERE agent_token_hash IS NOT NULL AND status = 'ACTIVE';
