package com.monitorplatform.core.issues;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.events.EventFingerprintService;
import com.monitorplatform.core.shared.UuidV7;
import java.sql.PreparedStatement;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
@ConditionalOnProperty(name = "monitor.issues.reconciliation-enabled", havingValue = "true", matchIfMissing = true)
public class IssueReconciliationService {
    private static final Logger log = LoggerFactory.getLogger(IssueReconciliationService.class);
    private static final String UPSERT = """
            INSERT INTO issues (id, organization_id, system_id, environment_id, fingerprint,
                fingerprint_version, title, main_frame, first_seen, last_seen, occurrences,
                retained_occurrences, status, reconciled_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)
            ON CONFLICT (organization_id, environment_id, fingerprint) DO UPDATE SET
                system_id = EXCLUDED.system_id,
                title = EXCLUDED.title,
                main_frame = EXCLUDED.main_frame,
                first_seen = LEAST(issues.first_seen, EXCLUDED.first_seen),
                last_seen = GREATEST(issues.last_seen, EXCLUDED.last_seen),
                occurrences = issues.occurrences
                    + GREATEST(EXCLUDED.retained_occurrences - issues.retained_occurrences, 0),
                retained_occurrences = EXCLUDED.retained_occurrences,
                status = CASE WHEN issues.status = 'RESOLVED'
                    AND EXCLUDED.last_seen > issues.last_seen THEN 'OPEN' ELSE issues.status END,
                reconciled_at = EXCLUDED.reconciled_at,
                updated_at = EXCLUDED.updated_at
            """;

    private final ClickHouseProperties properties;
    private final ClickHouseClient clickHouse;
    private final ObjectMapper mapper;
    private final JdbcTemplate jdbc;
    private final EventFingerprintService fingerprints;
    private final TransactionTemplate transactions;
    private final AtomicBoolean running = new AtomicBoolean();

    public IssueReconciliationService(ClickHouseProperties properties, ClickHouseClient clickHouse,
            ObjectMapper mapper, JdbcTemplate jdbc, EventFingerprintService fingerprints,
            TransactionTemplate transactions) {
        this.properties = properties;
        this.clickHouse = clickHouse;
        this.mapper = mapper;
        this.jdbc = jdbc;
        this.fingerprints = fingerprints;
        this.transactions = transactions;
    }

    @Scheduled(initialDelayString = "${monitor.issues.reconcile-initial-delay:PT15S}",
            fixedDelayString = "${monitor.issues.reconcile-delay:PT1M}")
    public void scheduledReconcile() {
        if (!properties.isEnabled() || !running.compareAndSet(false, true)) return;
        try {
            List<Aggregate> aggregates = readAggregates();
            Instant reconciledAt = Instant.now();
            transactions.executeWithoutResult(status -> persistSnapshot(aggregates, reconciledAt));
        } catch (RuntimeException exception) {
            log.warn("Issue reconciliation failed; Event ingestion remains available");
        } finally {
            running.set(false);
        }
    }

    List<Aggregate> readAggregates() {
        String sql = """
                SELECT toString(organization_id) AS organization_uuid,
                       toString(system_id) AS system_uuid,
                       toString(environment_id) AS environment_uuid,
                       fingerprint,
                       argMax(message, received_at) AS latest_message,
                       argMax(exception_type, received_at) AS latest_exception_type,
                       argMax(stack_trace, received_at) AS latest_stack_trace,
                       toUnixTimestamp64Milli(min(timestamp)) AS first_seen_ms,
                       toUnixTimestamp64Milli(max(timestamp)) AS last_seen_ms,
                       count() AS retained_occurrences
                FROM %s.events FINAL
                WHERE isNotNull(fingerprint) AND notEmpty(fingerprint)
                  AND level IN ('ERROR', 'CRITICAL')
                GROUP BY organization_id, system_id, environment_id, fingerprint
                FORMAT JSONEachRow
                """.formatted(database());
        String body = clickHouse.query(sql, Map.of(), properties.getRequestTimeout());
        if (body == null || body.isBlank()) return List.of();
        try {
            List<Aggregate> result = new ArrayList<>();
            for (String line : body.lines().filter(value -> !value.isBlank()).toList()) {
                JsonNode node = mapper.readTree(line);
                String stackTrace = text(node, "latest_stack_trace");
                String exceptionType = text(node, "latest_exception_type");
                String message = node.get("latest_message").asText();
                result.add(new Aggregate(UUID.fromString(node.get("organization_uuid").asText()),
                        UUID.fromString(node.get("system_uuid").asText()),
                        UUID.fromString(node.get("environment_uuid").asText()),
                        node.get("fingerprint").asText(), version(node.get("fingerprint").asText()),
                        title(exceptionType, message), fingerprints.principalFrame(stackTrace),
                        Instant.ofEpochMilli(node.get("first_seen_ms").asLong()),
                        Instant.ofEpochMilli(node.get("last_seen_ms").asLong()),
                        node.get("retained_occurrences").asLong()));
            }
            return result;
        } catch (RuntimeException exception) {
            throw new IllegalStateException("Invalid ClickHouse issue aggregate response", exception);
        }
    }

    public void persistSnapshot(List<Aggregate> aggregates, Instant reconciledAt) {
        jdbc.batchUpdate(UPSERT, aggregates, 500, (statement, aggregate) -> bind(statement, aggregate, reconciledAt));
        jdbc.update("""
                UPDATE issues SET retained_occurrences = 0, updated_at = ?
                WHERE reconciled_at < ? AND retained_occurrences <> 0
                """, Timestamp.from(reconciledAt), Timestamp.from(reconciledAt));
    }

    private void bind(PreparedStatement statement, Aggregate value, Instant reconciledAt)
            throws java.sql.SQLException {
        Instant now = Instant.now();
        statement.setObject(1, UuidV7.randomUuid());
        statement.setObject(2, value.organizationId());
        statement.setObject(3, value.systemId());
        statement.setObject(4, value.environmentId());
        statement.setString(5, value.fingerprint());
        statement.setString(6, value.version());
        statement.setString(7, value.title());
        statement.setString(8, value.mainFrame());
        statement.setTimestamp(9, Timestamp.from(value.firstSeen()));
        statement.setTimestamp(10, Timestamp.from(value.lastSeen()));
        statement.setLong(11, value.retainedOccurrences());
        statement.setLong(12, value.retainedOccurrences());
        statement.setTimestamp(13, Timestamp.from(reconciledAt));
        statement.setTimestamp(14, Timestamp.from(now));
        statement.setTimestamp(15, Timestamp.from(now));
    }

    private String database() {
        String value = properties.getDatabase();
        if (value == null || !value.matches("[A-Za-z_][A-Za-z0-9_]*")) {
            throw new IllegalStateException("Invalid ClickHouse database name");
        }
        return value;
    }

    private String version(String fingerprint) {
        int separator = fingerprint.indexOf(':');
        return separator > 0 ? fingerprint.substring(0, separator) : "unknown";
    }

    private String title(String exceptionType, String message) {
        String value = exceptionType == null ? message : exceptionType;
        if (value == null || value.isBlank()) return "Erro sem título";
        String compact = value.trim().replaceAll("\\s+", " ");
        return compact.length() <= 200 ? compact : compact.substring(0, 200);
    }

    private String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() || value.asText().isBlank() ? null : value.asText();
    }

    public record Aggregate(UUID organizationId, UUID systemId, UUID environmentId,
            String fingerprint, String version, String title, String mainFrame,
            Instant firstSeen, Instant lastSeen, long retainedOccurrences) {}
}
