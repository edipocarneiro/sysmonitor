package com.monitorplatform.core.events;

import java.time.Duration;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

@Component("clickHouse")
public class ClickHouseHealthIndicator implements HealthIndicator {
    private final ClickHouseProperties properties;
    private final ClickHouseClient client;

    public ClickHouseHealthIndicator(ClickHouseProperties properties, ClickHouseClient client) {
        this.properties = properties;
        this.client = client;
    }

    @Override
    public Health health() {
        if (!properties.isEnabled()) return Health.unknown().withDetail("enabled", false).build();
        try {
            return "1".equals(client.query("SELECT 1", Duration.ofSeconds(2)).trim())
                    ? Health.up().build() : Health.down().build();
        } catch (RuntimeException exception) {
            return Health.down().build();
        }
    }
}
