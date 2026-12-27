CREATE TABLE IF NOT EXISTS monitor.events
(
    id UUID,
    organization_id UUID,
    system_id UUID,
    environment_id UUID,
    client_event_id Nullable(UUID),
    timestamp DateTime64(3, 'UTC'),
    received_at DateTime64(3, 'UTC'),
    level LowCardinality(String),
    message String,
    source Nullable(String),
    host Nullable(String),
    exception_type Nullable(String),
    stack_trace Nullable(String),
    metadata String,
    fingerprint Nullable(String),
    expires_at DateTime64(3, 'UTC'),
    INDEX ix_event_message message TYPE tokenbf_v1(32768, 3, 0) GRANULARITY 4,
    INDEX ix_event_source source TYPE set(1000) GRANULARITY 4,
    INDEX ix_event_host host TYPE set(1000) GRANULARITY 4
)
ENGINE = ReplacingMergeTree(received_at)
PARTITION BY toYYYYMM(timestamp)
ORDER BY (organization_id, environment_id, timestamp, id)
TTL expires_at DELETE
SETTINGS index_granularity = 8192;
