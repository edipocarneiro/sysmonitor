CREATE TABLE IF NOT EXISTS monitor.server_metric_samples
(
    sample_id UUID,
    organization_id UUID,
    server_id UUID,
    timestamp DateTime64(3, 'UTC'),
    cpu_usage_percent Float64,
    memory_total_bytes UInt64,
    memory_available_bytes UInt64,
    disk_total_bytes UInt64,
    disk_available_bytes UInt64,
    uptime_seconds UInt64,
    load_average_1m Float64,
    load_average_5m Float64,
    load_average_15m Float64,
    received_at DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(received_at)
PARTITION BY toYYYYMM(timestamp)
ORDER BY (organization_id, server_id, timestamp, sample_id)
TTL timestamp + INTERVAL 180 DAY DELETE
SETTINGS index_granularity = 8192;
