-- New, isolated organizations only. No agent credentials, alert channels or live checks.
BEGIN;
INSERT INTO organizations (id,slug,display_name,status,created_at) VALUES
 ('{org}','demoworks','DemoWorks','ACTIVE',to_timestamp({end})),
 ('{north}','northwind','Northwind','ACTIVE',to_timestamp({end}));

INSERT INTO organization_memberships (id,organization_id,user_id,role,status) VALUES
 (gen_random_uuid(),'{org}','{admin}','ADMIN','ACTIVE'),
 (gen_random_uuid(),'{north}','{admin}','ADMIN','ACTIVE');

INSERT INTO monitored_systems (id,organization_id,name,slug,criticality,status,kind) VALUES
 ('{system}','{org}','Catalog','catalog','CRITICAL','ACTIVE','API'),
 ('{billing}','{north}','Billing','billing','HIGH','ACTIVE','WORKER');
INSERT INTO environments (id,organization_id,system_id,name,type) VALUES
 ('{env}','{org}','{system}','Production','PRODUCTION'),
 ('{prod}','{north}','{billing}','Production','PRODUCTION');

INSERT INTO monitored_servers
 (id,organization_id,name,hostname,operating_system,operating_system_version,agent_version,
  status,server_type,monitoring_method,last_seen_at,telemetry_collected_at,telemetry_received_at,
  cpu_usage_percent,memory_total_bytes,memory_available_bytes,disk_total_bytes,disk_available_bytes,
  uptime_seconds,telemetry_disks,telemetry_services)
VALUES ('{server}','{org}','Catalog server','srv-catalog','Ubuntu','24.04','0.2.1',
 'ACTIVE','VPS','AGENT',to_timestamp({end}),to_timestamp({end}),to_timestamp({end}),
 12,8000000000,5000000000,100000000000,70000000000,691200,
 '[{{"mountPoint":"/","filesystem":"ext4","totalBytes":100000000000,"availableBytes":70000000000,"totalInodes":800000,"freeInodes":28000}}]',
 '[{{"name":"webadmin.service","status":"failed"}}]');
INSERT INTO environment_deployments (id,organization_id,environment_id,server_id,primary_deployment)
VALUES (gen_random_uuid(),'{org}','{env}','{server}',true);

-- Keep historical sources visible without scheduling outbound network probes.
INSERT INTO tcp_monitors (id,organization_id,system_id,environment_id,name,host,port,state,
 last_checked_at,last_response_time_ms,last_result,next_run_at) VALUES
 ('{tcp}','{org}','{system}','{env}','Orders database','orders.invalid',5432,'UP',
  to_timestamp({end}-59),20,'CONNECTED','9999-01-01 UTC'),
 ('{sync}','{north}','{billing}','{prod}','Invoice queue','queue.invalid',5672,'DOWN',
  to_timestamp({end}-59),315,'REFUSED','9999-01-01 UTC');
INSERT INTO http_monitors (id,organization_id,system_id,environment_id,name,url,state,
 last_checked_at,last_response_time_ms,last_http_status,next_run_at)
VALUES ('{http}','{org}','{system}','{env}','Order portal','https://portal.invalid','UP',
 to_timestamp({end}-59),45,200,'9999-01-01 UTC');

INSERT INTO incidents (id,organization_id,system_id,problem_key,source_type,source_id,
 severity,title,status,started_at,resolved_at) VALUES
 (gen_random_uuid(),'{org}','{system}','orders','TCP_MONITOR','{tcp}','CRITICAL',
  'Orders database unavailable','RESOLVED',to_timestamp({end}-3600),to_timestamp({end}-3540)),
 (gen_random_uuid(),'{org}','{system}','orders','TCP_MONITOR','{tcp}','CRITICAL',
  'Orders database unavailable','RESOLVED',to_timestamp({end}-580),to_timestamp({end}-179)),
 (gen_random_uuid(),'{north}','{billing}','invoices','TCP_MONITOR','{sync}','CRITICAL',
  'Invoice queue unavailable','OPEN',to_timestamp({end}-180),NULL);

INSERT INTO incident_events (id,organization_id,incident_id,type,message,occurred_at)
SELECT gen_random_uuid(),organization_id,id,'OPENED',title,started_at
FROM incidents WHERE organization_id IN ('{org}','{north}')
UNION ALL
SELECT gen_random_uuid(),organization_id,id,'RESOLVED','Connectivity restored',resolved_at
FROM incidents WHERE organization_id='{org}';
COMMIT;
