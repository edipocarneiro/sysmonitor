package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.monitorplatform.core.web.ApiException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

class AlertServiceTests {

    @Test
    void rejectsAnInvertedDeliveryRangeBeforeQuerying() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        var service = new AlertService(jdbc, mock(AlertSecretCipher.class), mock(TelegramBotClient.class));
        Instant end = Instant.parse("2026-12-10T00:00:00Z");
        assertThatThrownBy(() -> service.notifications(UUID.randomUUID(), 0, 50, null, null, end, end))
                .isInstanceOf(ApiException.class);
        verifyNoInteractions(jdbc);
    }

    @Test
    void deliveryCountAndRowsUseTheSameTenantFilters() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID orgId = UUID.randomUUID();
        Instant start = Instant.parse("2026-12-01T00:00:00Z"), end = start.plusSeconds(3600);
        String clause = "AND n.status=? AND lower(c.name)=lower(?) AND n.created_at>=? AND n.created_at<?";
        when(jdbc.queryForObject(org.mockito.ArgumentMatchers.contains(clause), eq(Long.class),
                eq(orgId), eq("DEAD_LETTER"), eq("Plantão"), eq(Timestamp.from(start)), eq(Timestamp.from(end)))).thenReturn(51L);
        var page = new AlertService(jdbc, mock(AlertSecretCipher.class), mock(TelegramBotClient.class))
                .notifications(orgId, 1, 50, AlertService.DeliveryStatus.DEAD_LETTER, " Plantão ", start, end);
        assertThat(page.totalPages()).isEqualTo(2);
        verify(jdbc).query(org.mockito.ArgumentMatchers.contains("WHERE n.organization_id=?"),
                any(RowMapper.class), eq(orgId), eq("DEAD_LETTER"), eq("Plantão"), eq(Timestamp.from(start)),
                eq(Timestamp.from(end)), eq(50), eq(50L));
    }

    @SuppressWarnings("unchecked")
    @Test
    void queuesBoundedTestDeliveryInsideTenantScope() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID organizationId = UUID.randomUUID();
        UUID channelId = UUID.randomUUID();
        AlertService.ChannelView channel = new AlertService.ChannelView(channelId, "Plantão",
                AlertService.ChannelType.EMAIL, "operator@example.com", false,
                false, false, null, true,
                Instant.now(), Instant.now());
        when(jdbc.query(anyString(), any(RowMapper.class), eq(organizationId), eq(channelId)))
                .thenReturn(List.of(channel));
        when(jdbc.queryForObject(anyString(), eq(Long.class), eq(organizationId), eq(channelId)))
                .thenReturn(0L);
        when(jdbc.query(anyString(), any(RowMapper.class), eq(organizationId)))
                .thenReturn((List) List.of(new AlertService.ResourceContext("DemoWorks",
                        AlertService.ResourceType.PLATFORM,"DemoWorks")));
        AlertService service = new AlertService(jdbc, mock(AlertSecretCipher.class),
                mock(TelegramBotClient.class));

        AlertService.NotificationView result = service.testChannel(organizationId, channelId)
                .deliveries().getFirst();

        assertThat(result.kind()).isEqualTo("TEST");
        assertThat(result.status()).isEqualTo("PENDING");
        assertThat(result.title()).contains("Plantão");
        verify(jdbc).update(org.mockito.ArgumentMatchers.contains("INSERT INTO alert_notifications"),
                any(), eq(organizationId), eq(channelId), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), any(Timestamp.class),
                any(Timestamp.class));
        verify(jdbc).update(org.mockito.ArgumentMatchers.contains("INSERT INTO alert_outbox"),
                any(), eq(result.id()));
    }

    @SuppressWarnings("unchecked")
    @Test
    void rateLimitsRepeatedChannelTests() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID organizationId = UUID.randomUUID();
        UUID channelId = UUID.randomUUID();
        AlertService.ChannelView channel = new AlertService.ChannelView(channelId, "Webhook",
                AlertService.ChannelType.WEBHOOK, "https://example.com/hook", true,
                false, false, null, true,
                Instant.now(), Instant.now());
        when(jdbc.query(anyString(), any(RowMapper.class), eq(organizationId), eq(channelId)))
                .thenReturn(List.of(channel));
        when(jdbc.queryForObject(anyString(), eq(Long.class), eq(organizationId), eq(channelId)))
                .thenReturn(1L);
        AlertService service = new AlertService(jdbc, mock(AlertSecretCipher.class),
                mock(TelegramBotClient.class));

        assertThatThrownBy(() -> service.testChannel(organizationId, channelId))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("Aguarde um minuto");
    }

    @Test
    void requiresBotFatherTokenForNewTelegramChannel() {
        AlertService service = new AlertService(mock(JdbcTemplate.class),
                mock(AlertSecretCipher.class), mock(TelegramBotClient.class));

        assertThatThrownBy(() -> service.createChannel(UUID.randomUUID(),
                new AlertService.ChannelInput("Alertas Monitor", AlertService.ChannelType.TELEGRAM,
                        "-1000000000000", null, true, false, null, null)))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("BotFather");
    }

    @SuppressWarnings("unchecked")
    @Test
    void encryptsTelegramTokenAndReturnsOnlyConfiguredState() {
        UUID organizationId = UUID.randomUUID();
        UUID channelId = UUID.randomUUID();
        String token = "123456:abcdefghijklmnopqrstuvwxyzABCDE";
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        AlertSecretCipher cipher = mock(AlertSecretCipher.class);
        when(cipher.encrypt(token)).thenReturn("encrypted-token");
        AlertService.ChannelView stored = new AlertService.ChannelView(channelId, "Alertas Monitor",
                AlertService.ChannelType.TELEGRAM, "-1000000000000", true,
                false, false, null, true,
                Instant.now(), Instant.now());
        when(jdbc.query(org.mockito.ArgumentMatchers.contains("SELECT * FROM alert_channels"),
                any(RowMapper.class), eq(organizationId), any(UUID.class))).thenReturn(List.of(stored));
        AlertService service = new AlertService(jdbc, cipher, mock(TelegramBotClient.class));

        AlertService.ChannelView result = service.createChannel(organizationId,
                new AlertService.ChannelInput("Alertas Monitor", AlertService.ChannelType.TELEGRAM,
                        "-1000000000000", token, true, false, null, null));

        verify(cipher).encrypt(token);
        verify(jdbc).update(org.mockito.ArgumentMatchers.contains("INSERT INTO alert_channels"),
                any(UUID.class), eq(organizationId), eq("Alertas Monitor"), eq("TELEGRAM"),
                eq("-1000000000000"), eq("encrypted-token"), eq(true), eq(false),
                eq(null), eq(null));
        assertThat(result.secretConfigured()).isTrue();
        assertThat(result.toString()).doesNotContain(token).doesNotContain("encrypted-token");
    }

    @Test
    void discoversTelegramChatsWithoutPersistingToken() throws Exception {
        TelegramBotClient telegram = mock(TelegramBotClient.class);
        TelegramBotClient.Discovery discovery = new TelegramBotClient.Discovery(
                "demoworks_monitor_bot", "DemoWorks Monitor",
                List.of(new TelegramBotClient.Chat("-1000000000000", "Alertas Monitor", "supergroup")));
        when(telegram.discover("123456:abcdefghijklmnopqrstuvwxyzABCDE")).thenReturn(discovery);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        AlertService service = new AlertService(jdbc, mock(AlertSecretCipher.class), telegram);

        assertThat(service.discoverTelegramChats("123456:abcdefghijklmnopqrstuvwxyzABCDE"))
                .isEqualTo(discovery);
        verify(telegram).discover("123456:abcdefghijklmnopqrstuvwxyzABCDE");
        verifyNoInteractions(jdbc);
    }

    @SuppressWarnings("unchecked")
    @Test
    void encryptsCallMeBotCredentialsWithoutReturningThem() {
        UUID organizationId = UUID.randomUUID();
        UUID channelId = UUID.randomUUID();
        String token = "123456:abcdefghijklmnopqrstuvwxyzABCDE";
        String phone = "+12025550123";
        String apiKey = "api-key-123";
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        AlertSecretCipher cipher = mock(AlertSecretCipher.class);
        when(cipher.encrypt(token)).thenReturn("encrypted-token");
        when(cipher.encrypt(phone + "\n" + apiKey)).thenReturn("encrypted-callmebot");
        AlertService.ChannelView stored = new AlertService.ChannelView(channelId, "Alertas Monitor",
                AlertService.ChannelType.TELEGRAM, "-1000000000000", true,
                true, true, "••••0123", true, Instant.now(), Instant.now());
        when(jdbc.query(org.mockito.ArgumentMatchers.contains("SELECT * FROM alert_channels"),
                any(RowMapper.class), eq(organizationId), any(UUID.class))).thenReturn(List.of(stored));
        AlertService service = new AlertService(jdbc, cipher, mock(TelegramBotClient.class));

        AlertService.ChannelView result = service.createChannel(organizationId,
                new AlertService.ChannelInput("Alertas Monitor", AlertService.ChannelType.TELEGRAM,
                        "-1000000000000", token, true, true, phone, apiKey));

        verify(jdbc).update(org.mockito.ArgumentMatchers.contains("INSERT INTO alert_channels"),
                any(UUID.class), eq(organizationId), eq("Alertas Monitor"), eq("TELEGRAM"),
                eq("-1000000000000"), eq("encrypted-token"), eq(true), eq(true),
                eq("encrypted-callmebot"), eq("••••0123"));
        assertThat(result.callMeBotEnabled()).isTrue();
        assertThat(result.callMeBotConfigured()).isTrue();
        assertThat(result.toString()).doesNotContain(phone).doesNotContain(apiKey)
                .doesNotContain("encrypted-callmebot");
    }

    @Test
    void rejectsCallMeBotOutsideTelegramChannels() {
        AlertService service = new AlertService(mock(JdbcTemplate.class),
                mock(AlertSecretCipher.class), mock(TelegramBotClient.class));

        assertThatThrownBy(() -> service.createChannel(UUID.randomUUID(),
                new AlertService.ChannelInput("Plantão", AlertService.ChannelType.EMAIL,
                        "operator@example.com", null, true, true,
                        "+12025550123", "api-key-123")))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("somente junto de um canal Telegram");
    }

    @Test
    void archivesChannelAndClearsItsCredentials() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID organizationId = UUID.randomUUID();
        UUID channelId = UUID.randomUUID();
        when(jdbc.queryForObject(org.mockito.ArgumentMatchers.contains("FROM alert_rules"),
                eq(Long.class), eq(organizationId), eq(channelId))).thenReturn(0L);
        when(jdbc.queryForObject(org.mockito.ArgumentMatchers.contains("FROM alert_notifications"),
                eq(Long.class), eq(organizationId), eq(channelId))).thenReturn(0L);
        when(jdbc.update(org.mockito.ArgumentMatchers.contains("UPDATE alert_channels SET enabled=FALSE"),
                eq(organizationId), eq(channelId))).thenReturn(1);
        AlertService service = new AlertService(jdbc, mock(AlertSecretCipher.class),
                mock(TelegramBotClient.class));

        service.deleteChannel(organizationId, channelId);

        verify(jdbc).update(org.mockito.ArgumentMatchers.contains("encrypted_callmebot_credentials=NULL"),
                eq(organizationId), eq(channelId));
    }

    @Test
    void archivesRuleWhilePreservingItsHistory() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID organizationId = UUID.randomUUID();
        UUID ruleId = UUID.randomUUID();
        when(jdbc.update(org.mockito.ArgumentMatchers.contains("UPDATE alert_rules SET enabled=FALSE"),
                eq(organizationId), eq(ruleId))).thenReturn(1);
        AlertService service = new AlertService(jdbc, mock(AlertSecretCipher.class),
                mock(TelegramBotClient.class));

        service.deleteRule(organizationId, ruleId);

        verify(jdbc).update(org.mockito.ArgumentMatchers.contains("archived_at=CURRENT_TIMESTAMP"),
                eq(organizationId), eq(ruleId));
    }

    @SuppressWarnings("unchecked")
    @Test
    void evaluatesMaintenanceWindowWithPostgresTimestamps() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID organizationId = UUID.randomUUID();
        UUID incidentId = UUID.randomUUID();
        UUID channelId = UUID.randomUUID();
        AlertService.RuleView rule = new AlertService.RuleView(UUID.randomUUID(), channelId,
                "Heartbeat urgente", AlertService.SourceType.HEARTBEAT, 2, 300,
                true, true, null, Instant.now(), Instant.now());
        when(jdbc.query(org.mockito.ArgumentMatchers.contains("FROM alert_rules"),
                any(RowMapper.class), eq(organizationId), eq("HEARTBEAT")))
                .thenReturn((List) List.of(rule));
        when(jdbc.query(org.mockito.ArgumentMatchers.contains("JOIN incidents"),
                any(RowMapper.class), eq(incidentId), eq(organizationId)))
                .thenReturn((List) List.of(new AlertService.ResourceContext("Northwind",
                        AlertService.ResourceType.APPLICATION, "Northwind API Geral")));
        when(jdbc.queryForObject(org.mockito.ArgumentMatchers.contains("maintenance_windows"),
                eq(Boolean.class), eq(organizationId), any(Timestamp.class),
                any(Timestamp.class))).thenReturn(false);
        AlertService service = new AlertService(jdbc, mock(AlertSecretCipher.class),
                mock(TelegramBotClient.class));

        service.evaluate(organizationId, incidentId, "HEARTBEAT:test",
                AlertService.SourceType.HEARTBEAT, false, "Ausente", "Sem sinal", 1);

        verify(jdbc).queryForObject(
                org.mockito.ArgumentMatchers.contains("maintenance_windows"),
                eq(Boolean.class), eq(organizationId), any(Timestamp.class),
                any(Timestamp.class));
    }
}
