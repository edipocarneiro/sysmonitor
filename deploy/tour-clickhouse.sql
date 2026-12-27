-- Anchor every series to the same fifteen complete minutes. Minute 2 is missing.
INSERT INTO monitor.tcp_monitor_executions
WITH number BETWEEN 3 AND 10 AS failed
SELECT generateUUIDv4(), toUUID('{org}'), toUUID('{tcp}'),
       toDateTime({end} - 900 + number * 60 + 1, 'UTC'),
       if(failed,'DOWN','UP'), if(failed,315,20), if(failed,'REFUSED','CONNECTED'),
       if(failed,'CONNECTION_REFUSED',NULL)
FROM numbers(15)
WHERE number != 2 AND NOT EXISTS (SELECT 1 FROM monitor.tcp_monitor_executions WHERE organization_id=toUUID('{org}'));

INSERT INTO monitor.http_monitor_executions
WITH number BETWEEN 5 AND 10 AS failed
SELECT generateUUIDv4(), toUUID('{org}'), toUUID('{http}'),
       toDateTime({end} - 900 + number * 60 + 1, 'UTC'),
       if(failed,'DOWN','UP'), if(failed,315,45), if(failed,503,200),
       if(failed,'HTTP_503',NULL)
FROM numbers(15)
WHERE number != 2 AND NOT EXISTS (SELECT 1 FROM monitor.http_monitor_executions WHERE organization_id=toUUID('{org}'));

INSERT INTO monitor.events (id,organization_id,system_id,environment_id,timestamp,received_at,level,message,source,host,metadata,expires_at)
WITH toDateTime({end} - 900 + number * 60 + 5, 'UTC') AS ts
SELECT generateUUIDv4(), toUUID('{org}'), toUUID('{system}'), toUUID('{env}'), ts, ts,
       'INFO', 'Catalog cache refreshed', 'catalog', 'srv-catalog', '{{}}', ts + INTERVAL 30 DAY
FROM numbers(15)
WHERE NOT EXISTS (SELECT 1 FROM monitor.events WHERE organization_id=toUUID('{org}'));

INSERT INTO monitor.server_metric_samples
    (sample_id,organization_id,server_id,timestamp,cpu_usage_percent,memory_total_bytes,
     memory_available_bytes,disk_total_bytes,disk_available_bytes,uptime_seconds,
     load_average_1m,load_average_5m,load_average_15m)
SELECT generateUUIDv4(), toUUID('{org}'), toUUID('{server}'),
       toDateTime({end} - 604800 + number * 60 + 10, 'UTC'),
       25 + 10*sin(number/240) + 6*sin(number/30) + if(number BETWEEN 5520 AND 6720,50,0),
       8000000000, toUInt64(4500000000 + 500000000*sin(number/420)),
       100000000000, 73000000000 - number*300000, 86400 + number*60, 0.7, 0.6, 0.5
FROM numbers(10080)
WHERE NOT EXISTS (SELECT 1 FROM monitor.server_metric_samples WHERE organization_id=toUUID('{org}'));
