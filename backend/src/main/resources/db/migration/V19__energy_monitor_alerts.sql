ALTER TABLE heartbeat_monitors ADD COLUMN power_monitor BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE alert_rules DROP CONSTRAINT ck_alert_rule_source,
    ADD CONSTRAINT ck_alert_rule_source
    CHECK (source_type IN ('HTTP_MONITOR', 'TCP_MONITOR', 'HEARTBEAT', 'ISSUE', 'POWER'));

ALTER TABLE incidents DROP CONSTRAINT ck_incident_source,
    ADD CONSTRAINT ck_incident_source
    CHECK (source_type IN ('HTTP_MONITOR', 'TCP_MONITOR', 'HEARTBEAT', 'ISSUE', 'POWER'));
