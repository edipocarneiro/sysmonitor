ALTER TABLE alert_channels
    DROP CONSTRAINT ck_alert_channel_type;

ALTER TABLE alert_channels
    ADD CONSTRAINT ck_alert_channel_type
        CHECK (type IN ('EMAIL', 'WEBHOOK', 'TELEGRAM'));

ALTER TABLE alert_notifications
    ADD COLUMN platform_identifier VARCHAR(160),
    ADD COLUMN resource_type VARCHAR(20),
    ADD COLUMN resource_name VARCHAR(160);

UPDATE alert_notifications notification
SET platform_identifier = organization.display_name
FROM organizations organization
WHERE organization.id = notification.organization_id;

UPDATE alert_notifications notification
SET resource_type = 'APPLICATION',
    resource_name = monitored_system.name
FROM incidents incident
JOIN monitored_systems monitored_system
  ON monitored_system.organization_id = incident.organization_id
 AND monitored_system.id = incident.system_id
WHERE notification.organization_id = incident.organization_id
  AND notification.incident_id = incident.id;

UPDATE alert_notifications
SET resource_type = 'PLATFORM',
    resource_name = platform_identifier
WHERE resource_type IS NULL;

ALTER TABLE alert_notifications
    ALTER COLUMN platform_identifier SET NOT NULL,
    ALTER COLUMN resource_type SET NOT NULL,
    ALTER COLUMN resource_name SET NOT NULL,
    ADD CONSTRAINT ck_alert_notification_resource_type
        CHECK (resource_type IN ('PLATFORM', 'SERVER', 'APPLICATION'));
