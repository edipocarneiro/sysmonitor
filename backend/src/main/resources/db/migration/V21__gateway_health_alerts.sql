ALTER TABLE alert_rules DROP CONSTRAINT ck_alert_rule_source,
    ADD CONSTRAINT ck_alert_rule_source
    CHECK (source_type IN ('HTTP_MONITOR', 'TCP_MONITOR', 'HEARTBEAT', 'ISSUE', 'POWER', 'LOGIN_FAILURE', 'GATEWAY_HEALTH'));

ALTER TABLE incidents DROP CONSTRAINT ck_incident_source,
    ADD CONSTRAINT ck_incident_source
    CHECK (source_type IN ('HTTP_MONITOR', 'TCP_MONITOR', 'HEARTBEAT', 'ISSUE', 'POWER', 'LOGIN_FAILURE', 'GATEWAY_HEALTH'));
