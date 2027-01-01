package com.monitorplatform.core.operations;

import com.monitorplatform.core.shared.UuidV7;
import com.monitorplatform.core.web.ApiException;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AlertService {
    private final JdbcTemplate jdbc;
    private final AlertSecretCipher cipher;
    private final TelegramBotClient telegram;

    public AlertService(JdbcTemplate jdbc, AlertSecretCipher cipher, TelegramBotClient telegram) {
        this.jdbc = jdbc; this.cipher = cipher; this.telegram = telegram;
    }

    @Transactional(readOnly = true)
    public List<ChannelView> channels(UUID org) {
        return jdbc.query("SELECT * FROM alert_channels WHERE organization_id=? AND archived_at IS NULL ORDER BY name", this::channel, org);
    }

    @Transactional
    public ChannelView createChannel(UUID org, ChannelInput input) {
        validateChannel(input, input.type() == ChannelType.TELEGRAM, input.callMeBotEnabled());
        UUID id = UuidV7.randomUuid();
        String callMeBotCredentials = input.callMeBotEnabled() ? cipher.encrypt(callMeBotCredentials(input)) : null;
        String phoneHint = input.callMeBotEnabled() ? phoneHint(normalizePhone(input.callMeBotPhone())) : null;
        jdbc.update("""
                INSERT INTO alert_channels
                  (id,organization_id,name,type,destination,encrypted_secret,enabled,
                   callmebot_enabled,encrypted_callmebot_credentials,callmebot_phone_hint)
                VALUES(?,?,?,?,?,?,?,?,?,?)
                """, id, org, input.name().trim(), input.type().name(), input.destination().trim(),
                cipher.encrypt(input.secret()), input.enabled(), input.callMeBotEnabled(),
                callMeBotCredentials, phoneHint);
        return channel(org, id);
    }

    @Transactional
    public ChannelView updateChannel(UUID org, UUID id, ChannelInput input) {
        ChannelView current = channel(org, id);
        boolean callMeBotCredentialsProvided = hasText(input.callMeBotPhone()) || hasText(input.callMeBotApiKey());
        boolean telegramSecretRequired = input.type() == ChannelType.TELEGRAM
                && (!current.secretConfigured() || current.type() != ChannelType.TELEGRAM);
        boolean callMeBotCredentialsRequired = input.callMeBotEnabled()
                && !current.callMeBotConfigured() && !callMeBotCredentialsProvided;
        validateChannel(input, telegramSecretRequired, callMeBotCredentialsRequired);

        String encryptedSecret = hasText(input.secret()) ? cipher.encrypt(input.secret()) : null;
        boolean clearSecret = current.type() != input.type() && encryptedSecret == null;
        boolean clearCallMeBot = !input.callMeBotEnabled();
        String encryptedCallMeBot = null;
        String callMeBotPhoneHint = null;
        if (input.callMeBotEnabled() && callMeBotCredentialsProvided) {
            encryptedCallMeBot = cipher.encrypt(callMeBotCredentials(input));
            callMeBotPhoneHint = phoneHint(normalizePhone(input.callMeBotPhone()));
        }
        jdbc.update("""
                UPDATE alert_channels
                SET name=?,type=?,destination=?,
                    encrypted_secret=CASE WHEN ? THEN NULL ELSE COALESCE(?,encrypted_secret) END,
                    enabled=?,callmebot_enabled=?,
                    encrypted_callmebot_credentials=CASE WHEN ? THEN NULL ELSE COALESCE(?,encrypted_callmebot_credentials) END,
                    callmebot_phone_hint=CASE WHEN ? THEN NULL ELSE COALESCE(?,callmebot_phone_hint) END,
                    updated_at=CURRENT_TIMESTAMP
                WHERE organization_id=? AND id=? AND archived_at IS NULL
                """, input.name().trim(), input.type().name(), input.destination().trim(),
                clearSecret, encryptedSecret, input.enabled(), input.callMeBotEnabled(),
                clearCallMeBot, encryptedCallMeBot, clearCallMeBot, callMeBotPhoneHint, org, id);
        return channel(org, id);
    }

    public TelegramBotClient.Discovery discoverTelegramChats(String token) {
        if (!validTelegramToken(token)) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_telegram_token", "Enter the complete token from BotFather.");
        try { return telegram.discover(token.trim()); }
        catch (TelegramBotClient.TelegramApiException exception) { throw new ApiException(HttpStatus.BAD_GATEWAY, "telegram_bot_rejected", "Telegram rejected the token or query. Confirm the token and try again."); }
        catch (InterruptedException exception) { Thread.currentThread().interrupt(); throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "telegram_unavailable", "Telegram query has been interrupted. Try again."); }
        catch (Exception exception) { throw new ApiException(HttpStatus.BAD_GATEWAY, "telegram_unavailable", "Could not contact Telegram. Try again."); }
    }

    @Transactional
    public void deleteChannel(UUID org, UUID id) {
        Long rules = jdbc.queryForObject("SELECT count(*) FROM alert_rules WHERE organization_id=? AND channel_id=? AND archived_at IS NULL", Long.class, org, id);
        if (rules != null && rules > 0) throw new ApiException(HttpStatus.CONFLICT, "alert_channel_in_use", "Remove or change the rules that use this channel.");
        Long pending = jdbc.queryForObject("SELECT count(*) FROM alert_notifications WHERE organization_id=? AND channel_id=? AND status IN ('PENDING','RETRY')", Long.class, org, id);
        if (pending != null && pending > 0) throw new ApiException(HttpStatus.CONFLICT, "alert_channel_has_pending_deliveries", "Wait for pending deliveries before deleting this channel.");
        int updated = jdbc.update("""
                UPDATE alert_channels SET enabled=FALSE,archived_at=CURRENT_TIMESTAMP,encrypted_secret=NULL,
                  callmebot_enabled=FALSE,encrypted_callmebot_credentials=NULL,callmebot_phone_hint=NULL,
                  updated_at=CURRENT_TIMESTAMP
                WHERE organization_id=? AND id=? AND archived_at IS NULL
                """, org, id);
        if (updated != 1) throw notFound("alert_channel_not_found", "Channel not found.");
    }

    @Transactional
    public TestDeliveryResult testChannel(UUID org, UUID id) {
        ChannelView channel = channel(org, id);
        if (!channel.enabled()) throw new ApiException(HttpStatus.CONFLICT, "alert_channel_disabled", "Activate the channel before testing the delivery.");
        Long recent = jdbc.queryForObject("SELECT count(*) FROM alert_notifications WHERE organization_id=? AND channel_id=? AND kind='TEST' AND created_at>CURRENT_TIMESTAMP-INTERVAL '1 minute'", Long.class, org, id);
        if (recent != null && recent > 0) throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "alert_test_rate_limited", "Wait one minute before testing this channel again.");
        Instant createdAt = Instant.now();
        ResourceContext context = platformContext(org);
        String title = "[Monitor] Channel test " + channel.name();
        String body = "This is a test delivery from the current organization. Receiving confirms the path to the configured destination.";
        List<NotificationView> deliveries = new ArrayList<>();
        for (DeliveryProvider provider : deliveryProviders(channel)) {
            UUID notificationId = UuidV7.randomUuid();
            jdbc.update("""
                    INSERT INTO alert_notifications
                      (id,organization_id,rule_id,channel_id,incident_id,problem_key,kind,title,body,status,
                       idempotency_key,platform_identifier,resource_type,resource_name,delivery_provider,created_at,updated_at)
                    VALUES(?,?,NULL,?,NULL,?,'TEST',?,?,'PENDING',?,?,?,?,?,?,?)
                    """, notificationId, org, id, "CHANNEL_TEST:" + id, title, body,
                    "test:" + id + ":" + provider + ":" + UUID.randomUUID(), context.platformIdentifier(),
                    context.resourceType().name(), context.resourceName(), provider.name(),
                    Timestamp.from(createdAt), Timestamp.from(createdAt));
            jdbc.update("INSERT INTO alert_outbox(id,notification_id) VALUES(?,?)", UuidV7.randomUuid(), notificationId);
            deliveries.add(new NotificationView(notificationId, null, "TEST", title, "PENDING", provider, 0, null, null, createdAt, channel.name(), context.resourceName()));
        }
        return new TestDeliveryResult(deliveries);
    }

    @Transactional(readOnly = true)
    public List<RuleView> rules(UUID org) { return jdbc.query("SELECT * FROM alert_rules WHERE organization_id=? AND archived_at IS NULL ORDER BY name", this::rule, org); }

    @Transactional
    public RuleView createRule(UUID org, RuleInput input) {
        validateRule(org, input); UUID id = UuidV7.randomUuid();
        jdbc.update("INSERT INTO alert_rules(id,organization_id,channel_id,name,source_type,minimum_occurrences,cooldown_seconds,notify_recovery,enabled,mute_until) VALUES(?,?,?,?,?,?,?,?,?,?)",
                id, org, input.channelId(), input.name().trim(), input.sourceType().name(), input.minimumOccurrences(), input.cooldownSeconds(), input.notifyRecovery(), input.enabled(), timestamp(input.muteUntil()));
        return rule(org, id);
    }

    @Transactional
    public RuleView updateRule(UUID org, UUID id, RuleInput input) {
        rule(org, id); validateRule(org, input);
        jdbc.update("UPDATE alert_rules SET channel_id=?,name=?,source_type=?,minimum_occurrences=?,cooldown_seconds=?,notify_recovery=?,enabled=?,mute_until=?,updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=? AND archived_at IS NULL",
                input.channelId(), input.name().trim(), input.sourceType().name(), input.minimumOccurrences(), input.cooldownSeconds(), input.notifyRecovery(), input.enabled(), timestamp(input.muteUntil()), org, id);
        return rule(org, id);
    }

    @Transactional
    public void deleteRule(UUID org, UUID id) {
        if (jdbc.update("UPDATE alert_rules SET enabled=FALSE,archived_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE organization_id=? AND id=? AND archived_at IS NULL", org, id) != 1)
            throw notFound("alert_rule_not_found", "Rule not found.");
    }

    @Transactional(readOnly = true)
    public List<MaintenanceView> maintenance(UUID org) { return jdbc.query("SELECT * FROM maintenance_windows WHERE organization_id=? ORDER BY starts_at DESC LIMIT 100", this::maintenanceView, org); }

    @Transactional
    public MaintenanceView createMaintenance(UUID org, MaintenanceInput input) {
        if (input.startsAt() == null || input.endsAt() == null || !input.endsAt().isAfter(input.startsAt()) || input.reason() == null || input.reason().isBlank())
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_maintenance_window", "Enter a valid start, end and reason.");
        UUID id = UuidV7.randomUuid();
        jdbc.update("INSERT INTO maintenance_windows(id,organization_id,starts_at,ends_at,reason) VALUES(?,?,?,?,?)", id, org, timestamp(input.startsAt()), timestamp(input.endsAt()), input.reason().trim());
        return jdbc.query("SELECT * FROM maintenance_windows WHERE organization_id=? AND id=?", this::maintenanceView, org, id).getFirst();
    }

    @Transactional public void deleteMaintenance(UUID org, UUID id) { if (jdbc.update("DELETE FROM maintenance_windows WHERE organization_id=? AND id=?", org, id) != 1) throw notFound("maintenance_window_not_found", "Maintenance window not found."); }

    @Transactional(readOnly = true)
    public NotificationPage notifications(UUID org, int page, int size, DeliveryStatus status,
            String destination, Instant from, Instant to) {
        if (from != null && to != null && !from.isBefore(to)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_period", "The final date shall be after the beginning.");
        }
        StringBuilder query = new StringBuilder("""
                FROM alert_notifications n LEFT JOIN alert_channels c
                  ON c.id=n.channel_id AND c.organization_id=n.organization_id
                WHERE n.organization_id=?
                """);
        List<Object> args = new ArrayList<>(List.of(org));
        if (status != null) { query.append(" AND n.status=?"); args.add(status.name()); }
        if (destination != null && !destination.isBlank()) {
            query.append(" AND lower(c.name)=lower(?)"); args.add(destination.strip());
        }
        if (from != null) { query.append(" AND n.created_at>=?"); args.add(Timestamp.from(from)); }
        if (to != null) { query.append(" AND n.created_at<?"); args.add(Timestamp.from(to)); }
        long total = jdbc.queryForObject("SELECT count(*) " + query, Long.class, args.toArray());
        args.add(size); args.add((long) page * size);
        List<NotificationView> content = jdbc.query("SELECT n.*, c.name AS channel_name " + query
                + " ORDER BY n.created_at DESC, n.id DESC LIMIT ? OFFSET ?", this::notification, args.toArray());
        return new NotificationPage(content, page, size, total, (int) Math.ceil((double) total / size));
    }

    public void evaluate(UUID org, UUID incidentId, String problemKey, SourceType sourceType, boolean recovery, String title, String body) { evaluate(org, incidentId, problemKey, sourceType, recovery, title, body, 1); }

    public void evaluate(UUID org, UUID incidentId, String problemKey, SourceType sourceType, boolean recovery, String title, String body, int occurrenceCount) {
        Instant now = Instant.now();
        List<RuleView> candidates = jdbc.query("SELECT * FROM alert_rules WHERE organization_id=? AND source_type=? AND enabled=TRUE AND archived_at IS NULL ORDER BY id", this::rule, org, sourceType.name());
        if (candidates.isEmpty()) return;
        ResourceContext context = incidentContext(org, incidentId);
        Timestamp databaseNow = Timestamp.from(now);
        boolean maintenance = Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM maintenance_windows WHERE organization_id=? AND starts_at<=? AND ends_at>?)", Boolean.class, org, databaseNow, databaseNow));
        for (RuleView rule : candidates) {
            String kind = SignalDecision.notification(recovery, occurrenceCount,
                    rule.minimumOccurrences(), rule.notifyRecovery());
            if (kind == null) continue;
            ChannelView channel = channel(org, rule.channelId());
            if (!channel.enabled()) continue;
            boolean suppressed = maintenance || (rule.muteUntil() != null && rule.muteUntil().isAfter(now));
            int queued = 0;
            for (DeliveryProvider provider : deliveryProviders(channel)) {
                String key = rule.id() + ":" + incidentId + ":" + kind + ":" + provider;
                if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM alert_notifications WHERE idempotency_key=?)", Boolean.class, key))) continue;
                UUID notificationId = UuidV7.randomUuid();
                jdbc.update("""
                        INSERT INTO alert_notifications(id,organization_id,rule_id,channel_id,incident_id,problem_key,kind,title,body,status,idempotency_key,platform_identifier,resource_type,resource_name,delivery_provider)
                        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                        """, notificationId, org, rule.id(), rule.channelId(), incidentId, problemKey, kind, title, body,
                        suppressed ? "SUPPRESSED" : "PENDING", key, context.platformIdentifier(), context.resourceType().name(), context.resourceName(), provider.name());
                if (!suppressed) jdbc.update("INSERT INTO alert_outbox(id,notification_id) VALUES(?,?)", UuidV7.randomUuid(), notificationId);
                queued++;
            }
            if (queued > 0) jdbc.update("INSERT INTO incident_events(id,organization_id,incident_id,type,message) VALUES(?,?,?,?,?)", UuidV7.randomUuid(), org, incidentId,
                    suppressed ? "ALERT_SUPPRESSED" : "ALERT_QUEUED", suppressed ? "Notifications deleted by mute or maintenance." : queued + (queued == 1 ? " delivery queued." : " deliveries queued."));
        }
    }

    private void validateChannel(ChannelInput input, boolean telegramSecretRequired, boolean callMeBotCredentialsRequired) {
        if (input.name() == null || input.name().isBlank() || input.type() == null || input.destination() == null || input.destination().isBlank()) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_alert_channel", "Enter a channel name, type and destination.");
        if (input.type() == ChannelType.EMAIL && !input.destination().matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_alert_email", "Enter a valid email address.");
        if (input.type() == ChannelType.WEBHOOK && !input.destination().startsWith("https://")) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_alert_webhook", "Use an HTTPS URL for webhook.");
        if (input.type() == ChannelType.TELEGRAM && !input.destination().matches("^-?[0-9]{1,20}$|^@[A-Za-z][A-Za-z0-9_]{4,31}$")) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_telegram_chat", "Select a valid Telegram conversation.");
        if (input.type() == ChannelType.TELEGRAM && telegramSecretRequired && !validTelegramToken(input.secret())) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_telegram_token", "Enter the complete token from BotFather.");
        if (input.callMeBotEnabled() && input.type() != ChannelType.TELEGRAM) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_callmebot_channel", "CallMeBot requires a Telegram channel.");
        boolean phoneProvided = hasText(input.callMeBotPhone()); boolean apiKeyProvided = hasText(input.callMeBotApiKey());
        if (phoneProvided != apiKeyProvided) throw new ApiException(HttpStatus.BAD_REQUEST, "incomplete_callmebot_credentials", "Enter the CallMeBot phone number and API key.");
        if (input.callMeBotEnabled() && (callMeBotCredentialsRequired || phoneProvided)) {
            try { CallMeBotClient.requireCredentials(normalizePhone(input.callMeBotPhone()), input.callMeBotApiKey() == null ? null : input.callMeBotApiKey().trim()); }
            catch (IllegalArgumentException exception) { throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_callmebot_credentials", "Enter a valid international phone number and CallMeBot API key."); }
        }
    }

    private void validateRule(UUID org, RuleInput input) {
        if (input.sourceType() == SourceType.CVENGINE) throw new ApiException(HttpStatus.BAD_REQUEST,
                "invalid_alert_rule", "cvENGINE incidents are internal only.");
        if (input.name() == null || input.name().isBlank() || input.sourceType() == null || input.channelId() == null || input.minimumOccurrences() < 1 || input.cooldownSeconds() < 0 || input.cooldownSeconds() > 604800) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_alert_rule", "Enter a valid alert rule.");
        ChannelView target = channel(org, input.channelId());
        if (input.enabled() && !target.enabled()) throw new ApiException(HttpStatus.CONFLICT, "alert_rule_channel_disabled", "Activate the channel before you enable this rule.");
    }

    private List<DeliveryProvider> deliveryProviders(ChannelView channel) {
        List<DeliveryProvider> providers = new ArrayList<>(); providers.add(DeliveryProvider.valueOf(channel.type().name()));
        if (channel.type() == ChannelType.TELEGRAM && channel.callMeBotEnabled()) providers.add(DeliveryProvider.CALLMEBOT);
        return providers;
    }
    private String callMeBotCredentials(ChannelInput input) { return normalizePhone(input.callMeBotPhone()) + "\n" + input.callMeBotApiKey().trim(); }
    private String normalizePhone(String value) { String normalized = value == null ? "" : value.trim().replaceAll("[\\s().-]", ""); return normalized.startsWith("+") ? normalized : "+" + normalized; }
    private String phoneHint(String phone) { return "••••" + phone.substring(Math.max(0, phone.length() - 4)); }
    private boolean validTelegramToken(String value) { return value != null && value.trim().matches("^[0-9]{5,20}:[A-Za-z0-9_-]{20,128}$"); }
    private boolean hasText(String value) { return value != null && !value.isBlank(); }
    private ResourceContext platformContext(UUID org) { return jdbc.query("SELECT display_name FROM organizations WHERE id=?", (rs,row) -> new ResourceContext(rs.getString(1), ResourceType.PLATFORM, rs.getString(1)), org).stream().findFirst().orElseThrow(() -> notFound("organization_not_found", "Organization not found.")); }
    private ResourceContext incidentContext(UUID org, UUID incidentId) { return jdbc.query("SELECT o.display_name,CASE WHEN i.system_id IS NULL THEN 'PLATFORM' ELSE 'APPLICATION' END resource_type,COALESCE(s.name,o.display_name) resource_name FROM organizations o JOIN incidents i ON i.organization_id=o.id AND i.id=? LEFT JOIN monitored_systems s ON s.organization_id=i.organization_id AND s.id=i.system_id WHERE o.id=?", (rs,row) -> new ResourceContext(rs.getString("display_name"), ResourceType.valueOf(rs.getString("resource_type")), rs.getString("resource_name")), incidentId, org).stream().findFirst().orElseGet(() -> platformContext(org)); }
    private ChannelView channel(UUID org, UUID id) { return jdbc.query("SELECT * FROM alert_channels WHERE organization_id=? AND id=? AND archived_at IS NULL", this::channel, org, id).stream().findFirst().orElseThrow(() -> notFound("alert_channel_not_found", "Channel not found.")); }
    private RuleView rule(UUID org, UUID id) { return jdbc.query("SELECT * FROM alert_rules WHERE organization_id=? AND id=? AND archived_at IS NULL", this::rule, org, id).stream().findFirst().orElseThrow(() -> notFound("alert_rule_not_found", "Rule not found.")); }
    private ChannelView channel(ResultSet rs, int row) throws SQLException { return new ChannelView(rs.getObject("id",UUID.class), rs.getString("name"), ChannelType.valueOf(rs.getString("type")), rs.getString("destination"), rs.getString("encrypted_secret") != null, rs.getBoolean("callmebot_enabled"), rs.getString("encrypted_callmebot_credentials") != null, rs.getString("callmebot_phone_hint"), rs.getBoolean("enabled"), instant(rs,"created_at"), instant(rs,"updated_at")); }
    private RuleView rule(ResultSet rs, int row) throws SQLException { return new RuleView(rs.getObject("id",UUID.class), rs.getObject("channel_id",UUID.class), rs.getString("name"), SourceType.valueOf(rs.getString("source_type")), rs.getInt("minimum_occurrences"), rs.getInt("cooldown_seconds"), rs.getBoolean("notify_recovery"), rs.getBoolean("enabled"), instant(rs,"mute_until"), instant(rs,"created_at"), instant(rs,"updated_at")); }
    private MaintenanceView maintenanceView(ResultSet rs, int row) throws SQLException { return new MaintenanceView(rs.getObject("id",UUID.class), instant(rs,"starts_at"), instant(rs,"ends_at"), rs.getString("reason"), instant(rs,"created_at")); }
    private NotificationView notification(ResultSet rs, int row) throws SQLException { return new NotificationView(rs.getObject("id",UUID.class), rs.getObject("incident_id",UUID.class), rs.getString("kind"), rs.getString("title"), rs.getString("status"), DeliveryProvider.valueOf(rs.getString("delivery_provider")), rs.getInt("attempts"), instant(rs,"delivered_at"), rs.getString("last_error"), instant(rs,"created_at"), rs.getString("channel_name"), rs.getString("resource_name")); }
    private Instant instant(ResultSet rs, String column) throws SQLException { var value = rs.getTimestamp(column); return value == null ? null : value.toInstant(); }
    private Timestamp timestamp(Instant value) { return value == null ? null : Timestamp.from(value); }
    private ApiException notFound(String code, String message) { return new ApiException(HttpStatus.NOT_FOUND, code, message); }

    public enum ChannelType { EMAIL, WEBHOOK, TELEGRAM }
    public enum DeliveryStatus { PENDING, RETRY, DELIVERED, SUPPRESSED, DEAD_LETTER }
    public enum DeliveryProvider { EMAIL, WEBHOOK, TELEGRAM, CALLMEBOT }
    public enum SourceType { HTTP_MONITOR, TCP_MONITOR, HEARTBEAT, ISSUE, POWER, LOGIN_FAILURE, GATEWAY_HEALTH, CVENGINE }
    public enum ResourceType { PLATFORM, SERVER, APPLICATION }
    public record ChannelInput(String name, ChannelType type, String destination, String secret, boolean enabled, boolean callMeBotEnabled, String callMeBotPhone, String callMeBotApiKey) {}
    public record ChannelView(UUID id, String name, ChannelType type, String destination, boolean secretConfigured, boolean callMeBotEnabled, boolean callMeBotConfigured, String callMeBotPhoneHint, boolean enabled, Instant createdAt, Instant updatedAt) {}
    public record TestDeliveryResult(List<NotificationView> deliveries) {}
    public record ResourceContext(String platformIdentifier, ResourceType resourceType, String resourceName) {}
    public record RuleInput(UUID channelId, String name, SourceType sourceType, int minimumOccurrences, int cooldownSeconds, boolean notifyRecovery, boolean enabled, Instant muteUntil) {}
    public record RuleView(UUID id, UUID channelId, String name, SourceType sourceType, int minimumOccurrences, int cooldownSeconds, boolean notifyRecovery, boolean enabled, Instant muteUntil, Instant createdAt, Instant updatedAt) {}
    public record MaintenanceInput(Instant startsAt, Instant endsAt, String reason) {}
    public record MaintenanceView(UUID id, Instant startsAt, Instant endsAt, String reason, Instant createdAt) {}
    public record NotificationView(UUID id, UUID incidentId, String kind, String title, String status, DeliveryProvider deliveryProvider, int attempts, Instant deliveredAt, String lastError, Instant createdAt, String channelName, String resourceName) {}
    public record NotificationPage(List<NotificationView> content, int number, int size, long totalElements, int totalPages) {}
}
