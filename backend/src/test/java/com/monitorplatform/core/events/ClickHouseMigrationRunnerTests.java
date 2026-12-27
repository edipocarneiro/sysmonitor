package com.monitorplatform.core.events;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.DefaultApplicationArguments;

class ClickHouseMigrationRunnerTests {
    @Test
    void appliesVersionedMigrationAndRecordsIt() {
        ClickHouseProperties properties = new ClickHouseProperties();
        properties.setEnabled(true);
        ClickHouseClient client = mock(ClickHouseClient.class);
        when(client.query(contains("schema_migrations WHERE version = 1"), any())).thenReturn("0\n");
        when(client.query(contains("schema_migrations WHERE version = 2"), any())).thenReturn("0\n");
        when(client.query(contains("schema_migrations WHERE version = 3"), any())).thenReturn("0\n");
        when(client.query(contains("schema_migrations WHERE version = 4"), any())).thenReturn("0\n");
        when(client.query(contains("schema_migrations WHERE version = 5"), any())).thenReturn("0\n");

        new ClickHouseMigrationRunner(properties, client)
                .run(new DefaultApplicationArguments(new String[0]));

        verify(client).execute(eq("CREATE DATABASE IF NOT EXISTS monitor"), any());
        verify(client).execute(startsWith("CREATE TABLE IF NOT EXISTS monitor.events"), any());
        verify(client).execute(startsWith("CREATE TABLE IF NOT EXISTS monitor.http_monitor_executions"), any());
        verify(client).execute(startsWith("CREATE TABLE IF NOT EXISTS monitor.tcp_monitor_executions"), any());
        verify(client).execute(startsWith("CREATE TABLE IF NOT EXISTS monitor.heartbeat_receipts"), any());
        verify(client).execute(startsWith("CREATE TABLE IF NOT EXISTS monitor.server_metric_samples"), any());
        verify(client).execute(contains("schema_migrations (version, description) VALUES (1, 'events')"), any());
        verify(client).execute(contains("schema_migrations (version, description) VALUES (2, 'http monitor executions')"), any());
    }
}
