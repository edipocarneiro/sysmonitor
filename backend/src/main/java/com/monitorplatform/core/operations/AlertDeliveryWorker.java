package com.monitorplatform.core.operations;

import com.monitorplatform.core.monitoring.MonitorWorkerProperties;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.slf4j.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class AlertDeliveryWorker {
    private static final Logger LOGGER=LoggerFactory.getLogger(AlertDeliveryWorker.class);
    private final MonitorWorkerProperties worker;private final JdbcTemplate jdbc;private final AlertDeliverySender sender;
    public AlertDeliveryWorker(MonitorWorkerProperties worker,JdbcTemplate jdbc,AlertDeliverySender sender){this.worker=worker;this.jdbc=jdbc;this.sender=sender;}
    @Scheduled(fixedDelayString="${app.alert-worker.poll-delay:5s}")public void poll(){if(!worker.isEnabled())return;for(UUID outbox:claim()){deliver(outbox);}}
    private List<UUID> claim(){return jdbc.query("""
            WITH due AS (SELECT id FROM alert_outbox WHERE available_at<=CURRENT_TIMESTAMP AND (lease_until IS NULL OR lease_until<CURRENT_TIMESTAMP) ORDER BY available_at LIMIT 20 FOR UPDATE SKIP LOCKED)
            UPDATE alert_outbox o SET lease_owner=?,lease_until=CURRENT_TIMESTAMP+INTERVAL '30 seconds' FROM due WHERE o.id=due.id RETURNING o.id
            """,(rs,row)->rs.getObject(1,UUID.class),worker.getWorkerId());}
    private void deliver(UUID outboxId) {
        Delivery delivery = jdbc.query("""
                SELECT o.id AS outbox_id,n.id AS notification_id,n.title,n.body,n.kind,n.attempts,
                       n.platform_identifier,n.resource_type,n.resource_name,n.delivery_provider,
                       c.destination,c.encrypted_secret,c.encrypted_callmebot_credentials,c.enabled,
                       i.source_type = 'LOGIN_FAILURE' AS login_failure_incident
                FROM alert_outbox o
                JOIN alert_notifications n ON n.id=o.notification_id
                JOIN alert_channels c ON c.id=n.channel_id AND c.organization_id=n.organization_id
                LEFT JOIN incidents i ON i.id=n.incident_id AND i.organization_id=n.organization_id
                WHERE o.id=?
                """, (rs,row) -> new Delivery(rs.getObject("outbox_id",UUID.class),
                        rs.getObject("notification_id",UUID.class), rs.getString("title"), rs.getString("body"),
                        rs.getString("kind"), rs.getInt("attempts"), AlertService.DeliveryProvider.valueOf(rs.getString("delivery_provider")),
                        rs.getString("destination"), rs.getString("encrypted_secret"), rs.getString("encrypted_callmebot_credentials"),
                        rs.getBoolean("enabled"), rs.getString("platform_identifier"), AlertService.ResourceType.valueOf(rs.getString("resource_type")),
                        rs.getString("resource_name"), rs.getBoolean("login_failure_incident")), outboxId).stream().findFirst().orElse(null);
        if (delivery == null) {
            jdbc.update("DELETE FROM alert_outbox WHERE id=?", outboxId);
            return;
        }
        if (!delivery.enabled()) {
            jdbc.update("UPDATE alert_notifications SET status='SUPPRESSED',last_error='ChannelDisabled',updated_at=CURRENT_TIMESTAMP WHERE id=?", delivery.notificationId());
            jdbc.update("DELETE FROM alert_outbox WHERE id=?", outboxId);
            return;
        }
        try {
            String secret = delivery.provider() == AlertService.DeliveryProvider.CALLMEBOT
                    ? delivery.encryptedCallMeBotCredentials() : delivery.encryptedSecret();
            sender.send(new AlertDeliverySender.Message(delivery.provider(), delivery.destination(), secret,
                    delivery.title(), delivery.body(), delivery.kind(), delivery.platformIdentifier(), delivery.resourceType(),
                    delivery.resourceName(), delivery.loginFailureIncident()));
            jdbc.update("UPDATE alert_notifications SET status='DELIVERED',attempts=attempts+1,delivered_at=CURRENT_TIMESTAMP,last_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?", delivery.notificationId());
            jdbc.update("DELETE FROM alert_outbox WHERE id=?", outboxId);
        } catch (Exception exception) {
            int attempts = delivery.attempts() + 1;
            String error = exception.getClass().getSimpleName();
            if (attempts >= 5) {
                jdbc.update("UPDATE alert_notifications SET status='DEAD_LETTER',attempts=?,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", attempts,error,delivery.notificationId());
                jdbc.update("DELETE FROM alert_outbox WHERE id=?", outboxId);
            } else {
                long seconds = Math.min(900,(1L<<attempts)*15L+java.util.concurrent.ThreadLocalRandom.current().nextLong(15));
                Timestamp next = Timestamp.from(Instant.now().plusSeconds(seconds));
                jdbc.update("UPDATE alert_notifications SET status='RETRY',attempts=?,next_attempt_at=?,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", attempts,next,error,delivery.notificationId());
                jdbc.update("UPDATE alert_outbox SET available_at=?,lease_owner=NULL,lease_until=NULL WHERE id=?", next,outboxId);
            }
            LOGGER.warn("Alert delivery failed; notification remains bounded for retry");
        }
    }

    private record Delivery(UUID outboxId, UUID notificationId, String title, String body, String kind,
            int attempts, AlertService.DeliveryProvider provider, String destination, String encryptedSecret,
            String encryptedCallMeBotCredentials, boolean enabled, String platformIdentifier,
            AlertService.ResourceType resourceType, String resourceName, boolean loginFailureIncident) {}
}
