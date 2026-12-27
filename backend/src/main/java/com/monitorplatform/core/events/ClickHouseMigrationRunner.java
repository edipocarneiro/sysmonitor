package com.monitorplatform.core.events;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ClickHouseMigrationRunner implements ApplicationRunner {
    private static final List<Migration> MIGRATIONS = List.of(
            new Migration(1, "events", "db/clickhouse/V1__events.sql"),
            new Migration(2, "http monitor executions", "db/clickhouse/V2__monitor_executions.sql"),
            new Migration(3, "tcp monitor executions", "db/clickhouse/V3__tcp_monitor_executions.sql"),
            new Migration(4, "heartbeat receipts", "db/clickhouse/V4__heartbeat_receipts.sql"),
            new Migration(5, "server metric samples", "db/clickhouse/V5__server_metric_samples.sql"));
    private final ClickHouseProperties properties;
    private final ClickHouseClient client;

    public ClickHouseMigrationRunner(ClickHouseProperties properties, ClickHouseClient client) {
        this.properties = properties;
        this.client = client;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!properties.isEnabled()) return;
        String database = identifier(properties.getDatabase());
        client.execute("CREATE DATABASE IF NOT EXISTS " + database, properties.getMigrationTimeout());
        client.execute("CREATE TABLE IF NOT EXISTS " + database + ".schema_migrations "
                + "(version UInt32, description String, installed_at DateTime64(3, 'UTC') DEFAULT now64(3)) "
                + "ENGINE = MergeTree ORDER BY version", properties.getMigrationTimeout());
        for (Migration migration : MIGRATIONS) {
            String count = client.query("SELECT count() FROM " + database
                    + ".schema_migrations WHERE version = " + migration.version(),
                    properties.getMigrationTimeout()).trim();
            if (!"0".equals(count)) continue;
            for (String statement : statements(read(migration.resource()))) {
                client.execute(statement.replace("monitor.", database + "."), properties.getMigrationTimeout());
            }
            client.execute("INSERT INTO " + database + ".schema_migrations (version, description) VALUES ("
                    + migration.version() + ", '" + migration.description() + "')",
                    properties.getMigrationTimeout());
        }
    }

    private String read(String resource) {
        try {
            return new ClassPathResource(resource).getContentAsString(StandardCharsets.UTF_8);
        } catch (IOException exception) {
            throw new IllegalStateException("ClickHouse migration resource unavailable", exception);
        }
    }

    private List<String> statements(String sql) {
        return sql.lines().filter(line -> !line.stripLeading().startsWith("--"))
                .reduce("", (left, right) -> left + right + "\n")
                .lines().reduce(new java.util.ArrayList<String>(), (parts, line) -> {
                    if (parts.isEmpty()) parts.add("");
                    int last = parts.size() - 1;
                    parts.set(last, parts.get(last) + line + "\n");
                    if (line.stripTrailing().endsWith(";")) parts.add("");
                    return parts;
                }, (left, right) -> left).stream()
                .map(String::trim).filter(value -> !value.isBlank())
                .map(value -> value.endsWith(";") ? value.substring(0, value.length() - 1) : value)
                .toList();
    }

    private static String identifier(String value) {
        if (value == null || !value.matches("[A-Za-z_][A-Za-z0-9_]*")) {
            throw new IllegalArgumentException("Invalid ClickHouse database name");
        }
        return value;
    }

    private record Migration(int version, String description, String resource) {}
}
