package com.monitorplatform.core.security;

import com.monitorplatform.core.monitoring.MonitorWorkerProperties;
import com.monitorplatform.core.operations.AlertSecretCipher;
import com.monitorplatform.core.operations.TelegramBotClient;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
public class LoginLockoutAlerts {
    private static final Logger LOG = LoggerFactory.getLogger(LoginLockoutAlerts.class);
    private static final DefaultRedisScript<String> CLAIM = new DefaultRedisScript<>("""
            local now = tonumber(redis.call('TIME')[1])
            local first = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', now, 'LIMIT', 0, 1)
            if #first == 0 then return nil end
            redis.call('ZADD', KEYS[1], now + 120, first[1])
            return first[1]
            """, String.class);
    private static final DefaultRedisScript<Long> ACK = new DefaultRedisScript<>("""
            redis.call('DEL', KEYS[2])
            return redis.call('ZREM', KEYS[1], ARGV[1])
            """, Long.class);

    private final MonitorWorkerProperties worker;
    private final StringRedisTemplate redis;
    private final TelegramBotClient telegram;
    private final AlertSecretCipher cipher;
    private final String encryptedBot;
    private final String chat;

    public LoginLockoutAlerts(MonitorWorkerProperties worker, StringRedisTemplate redis,
            TelegramBotClient telegram, AlertSecretCipher cipher,
            @Value("${app.security.login-alert-bot-encrypted:}") String encryptedBot,
            @Value("${app.security.login-alert-chat-id:}") String chat) {
        this.worker = worker;
        this.redis = redis;
        this.telegram = telegram;
        this.cipher = cipher;
        this.encryptedBot = encryptedBot;
        this.chat = chat;
        if (!chat.isEmpty() && !chat.matches("[1-9][0-9]{0,18}")) {
            throw new IllegalArgumentException("Login alerts require a private Telegram chat ID");
        }
    }

    @Scheduled(fixedDelayString = "${app.security.login-alert-poll-delay:10s}")
    public void deliver() {
        if (!worker.isEnabled()) return;
        for (int i = 0; i < 10; i++) {
            String event = redis.execute(CLAIM, List.of(LoginRateLimiter.ALERT_QUEUE));
            if (event == null) return;
            String payloadKey = LoginRateLimiter.ALERT_PAYLOAD + event;
            String account = redis.opsForValue().get(payloadKey);
            if (account != null) {
                if (encryptedBot.isBlank() || chat.isBlank()) {
                    LOG.warn("Private login alert pending: configure its Telegram destination");
                    return;
                }
                try {
                    telegram.send(cipher.decrypt(encryptedBot), chat, "Monitor · Segurança de acesso\n"
                            + "Bloqueio repetido para " + account + " em até 24 horas.\n"
                            + "Duas novas tentativas incorretas bloquearam o login por uma hora.");
                } catch (Exception e) {
                    if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                    LOG.warn("Private login alert delivery failed; queued for retry");
                    return;
                }
            }
            redis.execute(ACK, List.of(LoginRateLimiter.ALERT_QUEUE, payloadKey), event);
        }
    }
}
