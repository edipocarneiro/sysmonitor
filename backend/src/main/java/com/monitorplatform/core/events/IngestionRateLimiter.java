package com.monitorplatform.core.events;

import java.time.Clock;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class IngestionRateLimiter {
    private final ConcurrentHashMap<UUID, Bucket> buckets = new ConcurrentHashMap<>();
    private final double refillPerSecond;
    private final double capacity;
    private final Clock clock;
    private final AtomicLong calls = new AtomicLong();

    @Autowired
    public IngestionRateLimiter(
            @Value("${app.ingestion.rate-per-second:100}") double refillPerSecond,
            @Value("${app.ingestion.burst:500}") double capacity) {
        this(refillPerSecond, capacity, Clock.systemUTC());
    }

    IngestionRateLimiter(double refillPerSecond, double capacity, Clock clock) {
        if (refillPerSecond <= 0 || capacity <= 0) throw new IllegalArgumentException("Invalid rate limit");
        this.refillPerSecond = refillPerSecond;
        this.capacity = capacity;
        this.clock = clock;
    }

    public long acquire(UUID environmentId, int amount) {
        long now = clock.millis();
        Bucket bucket = buckets.computeIfAbsent(environmentId, ignored -> new Bucket(capacity, now));
        long retry = bucket.acquire(amount, now, refillPerSecond, capacity);
        if ((calls.incrementAndGet() & 1023) == 0) {
            long staleBefore = now - 3_600_000;
            buckets.entrySet().removeIf(entry -> entry.getValue().lastAccess() < staleBefore);
        }
        return retry;
    }

    private static final class Bucket {
        private double tokens;
        private long lastRefill;
        private long lastAccess;

        private Bucket(double tokens, long now) {
            this.tokens = tokens;
            this.lastRefill = now;
            this.lastAccess = now;
        }

        synchronized long acquire(int amount, long now, double rate, double capacity) {
            double elapsed = Math.max(0, now - lastRefill) / 1000.0;
            tokens = Math.min(capacity, tokens + elapsed * rate);
            lastRefill = now;
            lastAccess = now;
            if (tokens >= amount) {
                tokens -= amount;
                return 0;
            }
            return Math.max(1, (long) Math.ceil((amount - tokens) / rate));
        }

        synchronized long lastAccess() { return lastAccess; }
    }
}
