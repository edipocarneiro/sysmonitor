package com.monitorplatform.core.security;

import com.monitorplatform.core.identity.UserRepository;
import com.monitorplatform.core.web.ApiException;
import com.monitorplatform.core.web.RetryableApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class LoginRateLimiter {
    static final String PREFIX = "monitor:login:v2:";
    static final String ALERT_QUEUE = PREFIX + "alerts";
    static final String ALERT_PAYLOAD = PREFIX + "alert:";
    private static final DefaultRedisScript<Long> CHECK = new DefaultRedisScript<>("""
            local locked = redis.call('TTL', KEYS[1])
            if locked >= 0 then return math.max(locked, 1) end
            if tonumber(redis.call('GET', KEYS[2]) or '0') >= 20 then
                return math.max(redis.call('TTL', KEYS[2]), 1)
            end
            return 0
            """, Long.class);
    private static final DefaultRedisScript<Long> FAIL = new DefaultRedisScript<>("""
            local remaining = redis.call('TTL', KEYS[1])
            if remaining >= 0 then return math.max(remaining, 1) end
            if redis.call('INCR', KEYS[4]) == 1 then redis.call('EXPIRE', KEYS[4], 900) end
            if not redis.call('GET', KEYS[2]) then
                redis.call('SET', KEYS[2], '1')
                if ARGV[1] == 'unknown' then redis.call('EXPIRE', KEYS[2], 86400) end
                return 0
            end
            redis.call('DEL', KEYS[2])
            redis.call('SET', KEYS[1], '1', 'EX', 3600)
            local previous = redis.call('SET', KEYS[3], '1', 'EX', 86400, 'GET')
            if previous then
                redis.call('SET', KEYS[6], ARGV[2], 'EX', 604800)
                redis.call('ZADD', KEYS[5], redis.call('TIME')[1], ARGV[3])
            end
            return 3600
            """, Long.class);
    private static final DefaultRedisScript<Long> SUCCESS = new DefaultRedisScript<>("""
            local remaining = redis.call('TTL', KEYS[1])
            if remaining >= 0 then return math.max(remaining, 1) end
            redis.call('DEL', KEYS[2], KEYS[3])
            return 0
            """, Long.class);

    private final StringRedisTemplate redis;
    private final UserRepository users;

    public LoginRateLimiter(StringRedisTemplate redis, UserRepository users) {
        this.redis = redis;
        this.users = users;
    }

    public void check(String identity, String ip) {
        enforce(CHECK, List.of(account(identity) + ":locked", ipKey(ip)));
    }

    public void failure(String identity, String ip) {
        String account = account(identity);
        String event = UUID.randomUUID().toString();
        enforce(FAIL, List.of(account + ":locked", account + ":failed", account + ":previous",
                ipKey(ip), ALERT_QUEUE, ALERT_PAYLOAD + event),
                users.existsByEmailIgnoreCase(identity) ? "known" : "unknown", mask(identity), event);
    }

    public void success(String identity) {
        String account = account(identity);
        enforce(SUCCESS, List.of(account + ":locked", account + ":failed", account + ":previous"));
    }

    private void enforce(DefaultRedisScript<Long> script, List<String> keys, Object... args) {
        try {
            Long seconds = redis.execute(script, keys, args);
            if (seconds == null) throw unavailable();
            if (seconds > 0) {
                throw new RetryableApiException(HttpStatus.TOO_MANY_REQUESTS, "login_rate_limited",
                        "Muitas tentativas. Tente novamente em " + Math.max(1, (seconds + 59) / 60) + " min.", seconds);
            }
        } catch (DataAccessException e) { throw unavailable(); }
    }

    private ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "session_store_unavailable",
                "O serviço de autenticação está temporariamente indisponível.");
    }

    private String account(String identity) { return PREFIX + digest(identity); }
    private String ipKey(String ip) { return "monitor:login:ip:" + digest(ip); }

    private String mask(String identity) {
        int at = identity.lastIndexOf('@');
        return at > 0 ? identity.substring(0, 1) + "***" + identity.substring(at) : "***";
    }

    private String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
}
