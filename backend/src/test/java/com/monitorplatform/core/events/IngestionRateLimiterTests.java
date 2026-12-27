package com.monitorplatform.core.events;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;

class IngestionRateLimiterTests {
    @Test
    void canBeCreatedByTheSpringContainer() {
        new ApplicationContextRunner()
                .withUserConfiguration(RateLimiterConfiguration.class)
                .withPropertyValues("app.ingestion.rate-per-second=25", "app.ingestion.burst=50")
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context).hasSingleBean(IngestionRateLimiter.class);
                });
    }

    @Test
    void isolatesBucketsByEnvironmentAndReturnsRetrySeconds() {
        Clock clock = Clock.fixed(Instant.parse("2026-08-24T12:00:00Z"), ZoneId.of("UTC"));
        IngestionRateLimiter limiter = new IngestionRateLimiter(2, 3, clock);
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();

        assertThat(limiter.acquire(first, 3)).isZero();
        assertThat(limiter.acquire(first, 1)).isEqualTo(1);
        assertThat(limiter.acquire(second, 3)).isZero();
    }

    @Configuration(proxyBeanMethods = false)
    @Import(IngestionRateLimiter.class)
    static class RateLimiterConfiguration {}
}
