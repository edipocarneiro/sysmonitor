ALTER TABLE alert_notifications
    ALTER COLUMN rule_id DROP NOT NULL;

ALTER TABLE alert_notifications
    DROP CONSTRAINT ck_alert_notification_kind;

ALTER TABLE alert_notifications
    ADD CONSTRAINT ck_alert_notification_kind
        CHECK (kind IN ('TRIGGER', 'RECOVERY', 'TEST'));
