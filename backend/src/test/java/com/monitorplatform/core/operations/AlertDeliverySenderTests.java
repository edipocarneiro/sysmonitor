package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.monitorplatform.core.monitoring.MonitorNetworkPolicy;
import com.monitorplatform.core.monitoring.PinnedHttpTransport;
import com.sun.net.httpserver.HttpServer;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import tools.jackson.databind.ObjectMapper;

class AlertDeliverySenderTests {
    @Test
    void highlightsOnlyTheTriggerOfALoginFailureIncident() throws Exception {
        AlertSecretCipher cipher = mock(AlertSecretCipher.class);
        when(cipher.decrypt("encrypted")).thenReturn("test-token");
        TelegramBotClient telegram = mock(TelegramBotClient.class);
        AlertDeliverySender sender = new AlertDeliverySender(cipher, mock(MonitorNetworkPolicy.class),
                Optional.empty(), new ObjectMapper(), telegram, mock(CallMeBotClient.class),
                mock(PinnedHttpTransport.class), "monitor@localhost");

        sender.send(new AlertDeliverySender.Message(AlertService.DeliveryProvider.TELEGRAM,
                "-100123", "encrypted", "Suspeita de força bruta no login",
                "Ambiente Producao · 10 falhas de autenticação em 5 minutos.", "TRIGGER", "XYZ",
                AlertService.ResourceType.APPLICATION, "webadmin", true));

        verify(telegram).sendWithBoldHeading("test-token", "-100123", "🚨 ALERTA DE SEGURANÇA 🚨\n"
                + "XYZ · webadmin\nSuspeita de força bruta no login\n"
                + "Ambiente Producao · 10 falhas de autenticação em 5 minutos.");
    }
    @Test
    void sendsEmailThroughConfiguredMailSender() throws Exception {
        JavaMailSender mail = mock(JavaMailSender.class);
        AlertDeliverySender sender = new AlertDeliverySender(mock(AlertSecretCipher.class),
                mock(MonitorNetworkPolicy.class), Optional.of(mail), new ObjectMapper(), mock(TelegramBotClient.class),
                mock(CallMeBotClient.class), mock(PinnedHttpTransport.class),
                "monitor@example.com");

        sender.send(new AlertDeliverySender.Message(AlertService.DeliveryProvider.EMAIL,
                "operator@example.com", null, "System down", "Check production", "TRIGGER",
                "DemoWorks", AlertService.ResourceType.APPLICATION, "Catálogo"));

        ArgumentCaptor<SimpleMailMessage> message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mail).send(message.capture());
        assertThat(message.getValue().getFrom()).isEqualTo("monitor@example.com");
        assertThat(message.getValue().getTo()).containsExactly("operator@example.com");
        assertThat(message.getValue().getSubject()).isEqualTo("System down");
        assertThat(message.getValue().getText()).isEqualTo("Check production");
    }

    @Test
    void sendsAuthenticatedWebhookAndRequiresSuccessStatus() throws Exception {
        AtomicReference<String> authorization = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/hook", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
        });
        server.start();
        try {
            URI local = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/hook");
            MonitorNetworkPolicy policy = mock(MonitorNetworkPolicy.class);
            when(policy.resolve("https://hooks.example.com/monitor")).thenReturn(
                    new MonitorNetworkPolicy.ResolvedTarget(local,
                            new InetAddress[] { InetAddress.getLoopbackAddress() }));
            AlertSecretCipher cipher = mock(AlertSecretCipher.class);
            when(cipher.decrypt("encrypted")).thenReturn("secret-token");
            AlertDeliverySender sender = new AlertDeliverySender(cipher, policy, Optional.empty(),
                    new ObjectMapper(), mock(TelegramBotClient.class), mock(CallMeBotClient.class), new PinnedHttpTransport(),
                    "monitor@example.com");

            sender.send(new AlertDeliverySender.Message(AlertService.DeliveryProvider.WEBHOOK,
                    "https://hooks.example.com/monitor", "encrypted", "System down",
                    "Check production", "TEST", "DemoWorks",
                    AlertService.ResourceType.APPLICATION, "Catálogo"));

            assertThat(authorization.get()).isEqualTo("Bearer secret-token");
            assertThat(body.get()).contains("\"kind\":\"TEST\"")
                    .contains("\"title\":\"System down\"");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsWebhookNonSuccessStatus() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/hook", exchange -> {
            exchange.sendResponseHeaders(503, -1);
            exchange.close();
        });
        server.start();
        try {
            URI local = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/hook");
            MonitorNetworkPolicy policy = mock(MonitorNetworkPolicy.class);
            when(policy.resolve("https://hooks.example.com/monitor")).thenReturn(
                    new MonitorNetworkPolicy.ResolvedTarget(local,
                            new InetAddress[] { InetAddress.getLoopbackAddress() }));
            AlertDeliverySender sender = new AlertDeliverySender(mock(AlertSecretCipher.class),
                    policy, Optional.empty(), new ObjectMapper(), mock(TelegramBotClient.class),
                    mock(CallMeBotClient.class), new PinnedHttpTransport(),
                    "monitor@example.com");

            assertThatThrownBy(() -> sender.send(new AlertDeliverySender.Message(
                    AlertService.DeliveryProvider.WEBHOOK, "https://hooks.example.com/monitor", null,
                    "System down", "Check production", "TEST", "DemoWorks",
                    AlertService.ResourceType.APPLICATION, "Catálogo")))
                    .isInstanceOf(IllegalStateException.class);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void formatsTelegramAlertWithPlatformApplicationAndError() throws Exception {
        AlertSecretCipher cipher = mock(AlertSecretCipher.class);
        when(cipher.decrypt("encrypted-token")).thenReturn("123456:abcdefghijklmnopqrstuvwxyzABCDE");
        TelegramBotClient telegram = mock(TelegramBotClient.class);
        AlertDeliverySender sender = new AlertDeliverySender(cipher, mock(MonitorNetworkPolicy.class),
                Optional.empty(), new ObjectMapper(), telegram, mock(CallMeBotClient.class),
                mock(PinnedHttpTransport.class),
                "monitor@example.com");

        sender.send(new AlertDeliverySender.Message(AlertService.DeliveryProvider.TELEGRAM,
                "-1000000000000", "encrypted-token", "Monitor HTTP indisponível: API",
                "O endpoint falhou após três leituras.", "TRIGGER", "DemoWorks",
                AlertService.ResourceType.APPLICATION, "Catálogo"));

        ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
        verify(telegram).send(org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.eq("-1000000000000"), text.capture());
        assertThat(text.getValue()).isEqualTo("🚨 DemoWorks · Catálogo\n"
                + "Monitor HTTP indisponível: API\nO endpoint falhou após três leituras.");
    }

    @Test
    void distinguishesManualClosureFromObservedRecovery() throws Exception {
        AlertSecretCipher cipher = mock(AlertSecretCipher.class);
        when(cipher.decrypt("test-reference")).thenReturn("test-token");
        TelegramBotClient telegram = mock(TelegramBotClient.class);
        AlertDeliverySender sender = new AlertDeliverySender(cipher, mock(MonitorNetworkPolicy.class),
                Optional.empty(), new ObjectMapper(), telegram, mock(CallMeBotClient.class),
                mock(PinnedHttpTransport.class), "monitor@example.test");
        sender.send(new AlertDeliverySender.Message(AlertService.DeliveryProvider.TELEGRAM,
                "test-chat", "test-reference", "Resolvido: webadmin indisponível",
                "Incidente resolvido manualmente.", "RECOVERY", "XYZ", AlertService.ResourceType.APPLICATION, "webadmin"));
        verify(telegram).send("test-token", "test-chat", "📝 XYZ · webadmin\nResolvido: webadmin indisponível\nIncidente resolvido manualmente.");
    }

    @Test
    void formatsTelegramRecoveryWithoutRepeatingResourceOrMessage() throws Exception {
        AlertSecretCipher cipher = mock(AlertSecretCipher.class);
        when(cipher.decrypt("encrypted-token")).thenReturn("123456:abcdefghijklmnopqrstuvwxyzABCDE");
        TelegramBotClient telegram = mock(TelegramBotClient.class);
        AlertDeliverySender sender = new AlertDeliverySender(cipher, mock(MonitorNetworkPolicy.class),
                Optional.empty(), new ObjectMapper(), telegram, mock(CallMeBotClient.class),
                mock(PinnedHttpTransport.class), "monitor@example.com");

        sender.send(new AlertDeliverySender.Message(AlertService.DeliveryProvider.TELEGRAM,
                "-1000000000000", "encrypted-token", "[Monitor] Serviço recuperado",
                "Serviço recuperado", "RECOVERY", "XYZ", AlertService.ResourceType.APPLICATION, "XYZ"));

        verify(telegram).send("123456:abcdefghijklmnopqrstuvwxyzABCDE",
                "-1000000000000", "✅ XYZ\nServiço recuperado");
    }

    @Test
    void sendsCallMeBotIndependentlyWithTheOperationalContext() throws Exception {
        AlertSecretCipher cipher = mock(AlertSecretCipher.class);
        when(cipher.decrypt("encrypted-callmebot")).thenReturn("+12025550123\napi-key-123");
        CallMeBotClient callMeBot = mock(CallMeBotClient.class);
        AlertDeliverySender sender = new AlertDeliverySender(cipher,
                mock(MonitorNetworkPolicy.class), Optional.empty(), new ObjectMapper(),
                mock(TelegramBotClient.class), callMeBot, mock(PinnedHttpTransport.class),
                "monitor@example.com");

        sender.send(new AlertDeliverySender.Message(AlertService.DeliveryProvider.CALLMEBOT,
                "-1000000000000", "encrypted-callmebot", "Heartbeat ausente: Backup",
                "O job não confirmou a execução.", "TRIGGER", "Northwind",
                AlertService.ResourceType.APPLICATION, "Backup diário"));

        ArgumentCaptor<String> text = ArgumentCaptor.forClass(String.class);
        verify(callMeBot).send(org.mockito.ArgumentMatchers.eq("+12025550123"),
                org.mockito.ArgumentMatchers.eq("api-key-123"), text.capture());
        assertThat(text.getValue()).contains("MONITOR | ALERTA")
                .contains("Plataforma: Northwind")
                .contains("Aplicação: Backup diário")
                .contains("Erro: Heartbeat ausente: Backup")
                .contains("Detalhes: O job não confirmou a execução.");
    }
}
