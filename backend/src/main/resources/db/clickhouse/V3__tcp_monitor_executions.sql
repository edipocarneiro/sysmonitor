CREATE TABLE IF NOT EXISTS monitor.tcp_monitor_executions
(
    id UUID,
    organization_id UUID,
    monitor_id UUID,
    timestamp DateTime64(3, 'UTC'),
    status LowCardinality(String),
    response_time_ms UInt32,
    result LowCardinality(String),
    error Nullable(String)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(timestamp)
ORDER BY (organization_id, monitor_id, timestamp, id)
TTL timestamp + INTERVAL 180 DAY DELETE
SETTINGS index_granularity = 8192;
