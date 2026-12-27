CREATE TABLE IF NOT EXISTS monitor.heartbeat_receipts
(
    id UUID,
    organization_id UUID,
    monitor_id UUID,
    timestamp DateTime64(3, 'UTC')
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(timestamp)
ORDER BY (organization_id, monitor_id, timestamp, id)
TTL timestamp + INTERVAL 180 DAY DELETE
SETTINGS index_granularity = 8192;
