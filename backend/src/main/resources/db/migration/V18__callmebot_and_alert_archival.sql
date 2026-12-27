ALTER TABLE alert_channels
    ADD COLUMN callmebot_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN encrypted_callmebot_credentials TEXT,
    ADD COLUMN callmebot_phone_hint VARCHAR(8),
    ADD COLUMN archived_at TIMESTAMPTZ;

ALTER TABLE alert_channels
    ADD CONSTRAINT ck_alert_channel_callmebot
        CHECK (
            (callmebot_enabled = FALSE
                AND encrypted_callmebot_credentials IS NULL
                AND callmebot_phone_hint IS NULL)
            OR
            (callmebot_enabled = TRUE
                AND type = 'TELEGRAM'
                AND encrypted_callmebot_credentials IS NOT NULL
                AND callmebot_phone_hint IS NOT NULL)
        );

ALTER TABLE alert_rules
    ADD COLUMN archived_at TIMESTAMPTZ;

ALTER TABLE alert_notifications
    ADD COLUMN delivery_provider VARCHAR(20);

UPDATE alert_notifications notification
SET delivery_provider = channel.type
FROM alert_channels channel
WHERE channel.id = notification.channel_id
  AND channel.organization_id = notification.organization_id;

ALTER TABLE alert_notifications
    ALTER COLUMN delivery_provider SET NOT NULL,
    ADD CONSTRAINT ck_alert_notification_provider
        CHECK (delivery_provider IN ('EMAIL', 'WEBHOOK', 'TELEGRAM', 'CALLMEBOT'));

CREATE INDEX ix_alert_channel_org_active
    ON alert_channels (organization_id, archived_at, name);

CREATE INDEX ix_alert_rule_org_active
    ON alert_rules (organization_id, archived_at, name);
