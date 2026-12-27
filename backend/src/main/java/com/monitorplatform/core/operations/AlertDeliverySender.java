package com.monitorplatform.core.operations;

import com.monitorplatform.core.monitoring.MonitorNetworkPolicy;
import com.monitorplatform.core.monitoring.PinnedHttpTransport;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
public class AlertDeliverySender {
    private final AlertSecretCipher cipher;
    private final MonitorNetworkPolicy networkPolicy;
    private final Optional<JavaMailSender> mail;
    private final ObjectMapper mapper;
    private final TelegramBotClient telegram;
    private final CallMeBotClient callMeBot;
    private final PinnedHttpTransport http;
    private final String emailFrom;

    public AlertDeliverySender(AlertSecretCipher cipher, MonitorNetworkPolicy networkPolicy,
            Optional<JavaMailSender> mail, ObjectMapper mapper, TelegramBotClient telegram,
            CallMeBotClient callMeBot, PinnedHttpTransport http,
            @Value("${app.alerts.email-from:monitor@localhost}") String emailFrom) {
        this.cipher = cipher;
        this.networkPolicy = networkPolicy;
        this.mail = mail;
        this.mapper = mapper;
        this.telegram = telegram;
        this.callMeBot = callMeBot;
        this.http = http;
        this.emailFrom = emailFrom;
    }

    void send(Message message) throws Exception {
        if (message.provider() == AlertService.DeliveryProvider.EMAIL) sendEmail(message);
        else if (message.provider() == AlertService.DeliveryProvider.WEBHOOK) sendWebhook(message);
        else if (message.provider() == AlertService.DeliveryProvider.TELEGRAM) sendTelegram(message);
        else sendCallMeBot(message);
    }

    private void sendEmail(Message delivery) {
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(emailFrom);
        message.setTo(delivery.destination());
        message.setSubject(delivery.title());
        message.setText(delivery.body());
        mail.orElseThrow(() -> new IllegalStateException("SMTP is not configured")).send(message);
    }

    private void sendWebhook(Message delivery) throws Exception {
        MonitorNetworkPolicy.ResolvedTarget target = networkPolicy.resolve(delivery.destination());
        Map<String, Object> payload = Map.of(
                "title", delivery.title(),
                "body", delivery.body(),
                "kind", delivery.kind(),
                "platform", delivery.platformIdentifier(),
                "resourceType", delivery.resourceType().name(),
                "resourceName", delivery.resourceName());
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Type", "application/json");
        String secret = cipher.decrypt(delivery.encryptedSecret());
        if (secret != null && !secret.isBlank()) headers.put("Authorization", "Bearer " + secret);
        PinnedHttpTransport.Response response = http.execute(target,
                new PinnedHttpTransport.Request("POST", 10_000, headers, mapper.writeValueAsString(payload)));
        if (response.status() < 200 || response.status() >= 300) {
            throw new IllegalStateException("Webhook delivery returned non-success status");
        }
    }

    private void sendTelegram(Message delivery) throws Exception {
        String token = cipher.decrypt(delivery.encryptedSecret());
        if (token == null || token.isBlank()) throw new IllegalStateException("Telegram token is not configured");
        if (delivery.loginFailureIncident() && "TRIGGER".equals(delivery.kind())) {
            telegram.sendWithBoldHeading(token, delivery.destination(),
                    "🚨 SECURITY ALERT 🚨\n" + telegramText(delivery, ""));
            return;
        }
        telegram.send(token, delivery.destination(), telegramText(delivery));
    }

    private void sendCallMeBot(Message delivery) throws Exception {
        String credentials = cipher.decrypt(delivery.encryptedSecret());
        String[] parts = credentials == null ? new String[0] : credentials.split("\\n", 2);
        if (parts.length != 2) throw new IllegalStateException("CallMeBot credentials are not configured");
        callMeBot.send(parts[0], parts[1], operationalText(delivery));
    }

    private String telegramText(Message delivery) {
        String icon = switch (delivery.kind()) {
            case "RECOVERY" -> manualClosure(delivery) ? "📝" : "✅";
            case "TEST" -> "🧪";
            default -> "🚨";
        };
        return telegramText(delivery, icon + " ");
    }

    private String telegramText(Message delivery, String prefix) {
        StringBuilder text = new StringBuilder(prefix).append(delivery.platformIdentifier());
        if (delivery.resourceType() != AlertService.ResourceType.PLATFORM
                && delivery.resourceName() != null && !delivery.resourceName().isBlank()
                && !delivery.resourceName().strip().equalsIgnoreCase(delivery.platformIdentifier())) {
            text.append(" · ").append(delivery.resourceName().strip());
        }
        String title = delivery.title().strip().replaceFirst("(?i)^\\[Monitor\\]\\s*", "");
        text.append('\n').append(title);
        if (delivery.body() != null && !delivery.body().isBlank()) {
            String body = delivery.body().strip();
            if (!body.equalsIgnoreCase(title) && !body.equalsIgnoreCase(delivery.title().strip())) {
                text.append('\n').append(body);
            }
        }
        return text.toString();
    }

    private boolean manualClosure(Message delivery) {
        return "RECOVERY".equals(delivery.kind()) && (delivery.title().startsWith("Resolved: ") || delivery.title().startsWith("Resolvido: "));
    }

    private String operationalText(Message delivery) {
        String heading = switch (delivery.kind()) {
            case "RECOVERY" -> manualClosure(delivery) ? "MONITOR • MANUAL CLOSURE" : "MONITOR • RECOVERY";
            case "TEST" -> "MONITOR • TEST";
            default -> "MONITOR • ALERT";
        };
        StringBuilder text = new StringBuilder(heading)
                .append("\nPlatform: ").append(delivery.platformIdentifier());
        if (delivery.resourceType() != AlertService.ResourceType.PLATFORM) {
            String label = delivery.resourceType() == AlertService.ResourceType.SERVER
                    ? "Server" : "Application";
            text.append('\n').append(label).append(": ").append(delivery.resourceName());
        }
        String messageLabel = switch (delivery.kind()) {
            case "RECOVERY" -> manualClosure(delivery) ? "Manual closure" : "Recovery";
            case "TEST" -> "Message";
            default -> "Error";
        };
        text.append('\n').append(messageLabel).append(": ").append(delivery.title());
        if (delivery.body() != null && !delivery.body().isBlank()) {
            text.append("\nDetails: ").append(delivery.body());
        }
        return text.toString();
    }

    record Message(AlertService.DeliveryProvider provider, String destination, String encryptedSecret,
            String title, String body, String kind, String platformIdentifier,
            AlertService.ResourceType resourceType, String resourceName, boolean loginFailureIncident) {
        Message(AlertService.DeliveryProvider provider, String destination, String encryptedSecret,
                String title, String body, String kind, String platformIdentifier,
                AlertService.ResourceType resourceType, String resourceName) {
            this(provider, destination, encryptedSecret, title, body, kind, platformIdentifier,
                    resourceType, resourceName, false);
        }
    }
}
