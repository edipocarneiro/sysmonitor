package com.monitorplatform.core.issues;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.events.EventLevel;
import com.monitorplatform.core.web.ApiException;
import com.monitorplatform.core.web.RetryableApiException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class IssueOccurrenceService {
    private static final int MAX_SIZE = 10;

    private final IssueRepository issues;
    private final ClickHouseProperties properties;
    private final ClickHouseClient clickHouse;
    private final ObjectMapper mapper;

    public IssueOccurrenceService(IssueRepository issues, ClickHouseProperties properties,
            ClickHouseClient clickHouse, ObjectMapper mapper) {
        this.issues = issues;
        this.properties = properties;
        this.clickHouse = clickHouse;
        this.mapper = mapper;
    }

    public Evidence recent(UUID organizationId, UUID issueId, int size) {
        if (size < 1 || size > MAX_SIZE) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "issue_occurrence_size_invalid",
                    "A quantidade de ocorrências deve estar entre 1 e 10.");
        }
        Issue issue = issues.findByIdAndOrganizationId(issueId, organizationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                        "issue_not_found", "Erro agrupado não encontrado."));
        ensureAvailable();

        String sql = """
                SELECT toString(id) AS event_uuid,
                       toUnixTimestamp64Milli(timestamp) AS event_timestamp_ms,
                       level, message, source, host, exception_type, stack_trace
                FROM %s.events FINAL
                WHERE organization_id = {organizationId:UUID}
                  AND system_id = {systemId:UUID}
                  AND environment_id = {environmentId:UUID}
                  AND fingerprint = {fingerprint:String}
                ORDER BY timestamp DESC, id DESC
                LIMIT %d
                FORMAT JSONEachRow
                """.formatted(database(), size);
        try {
            String body = clickHouse.query(sql, Map.of(
                    "organizationId", organizationId.toString(),
                    "systemId", issue.getSystemId().toString(),
                    "environmentId", issue.getEnvironmentId().toString(),
                    "fingerprint", issue.getFingerprint()), properties.getRequestTimeout());
            List<ParsedOccurrence> parsed = parse(body);
            List<Occurrence> occurrences = parsed.stream().map(value -> new Occurrence(
                    value.eventId(), value.timestamp(), value.level(), value.message(),
                    value.source(), value.host(), value.exceptionType())).toList();
            String latestStackTrace = parsed.isEmpty() ? null : parsed.getFirst().stackTrace();
            return new Evidence(Instant.now(), issue.getEnvironmentId(), latestStackTrace, occurrences);
        } catch (ClickHouseClient.ClickHouseUnavailableException exception) {
            throw unavailable("Ocorrências temporariamente indisponíveis.");
        } catch (RuntimeException exception) {
            if (exception instanceof ApiException apiException) throw apiException;
            throw unavailable("Resposta das ocorrências temporariamente inválida.");
        }
    }

    private List<ParsedOccurrence> parse(String body) {
        if (body == null || body.isBlank()) return List.of();
        List<ParsedOccurrence> result = new ArrayList<>();
        for (String line : body.lines().filter(value -> !value.isBlank()).toList()) {
            JsonNode node = mapper.readTree(line);
            result.add(new ParsedOccurrence(
                    UUID.fromString(node.get("event_uuid").asText()),
                    Instant.ofEpochMilli(node.get("event_timestamp_ms").asLong()),
                    EventLevel.valueOf(node.get("level").asText()),
                    node.get("message").asText(), text(node, "source"), text(node, "host"),
                    text(node, "exception_type"), text(node, "stack_trace")));
        }
        return result;
    }

    private void ensureAvailable() {
        if (!properties.isEnabled()) {
            throw unavailable("Ocorrências temporariamente indisponíveis.");
        }
    }

    private RetryableApiException unavailable(String message) {
        return new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "issue_evidence_unavailable", message, 5);
    }

    private String database() {
        String value = properties.getDatabase();
        if (value == null || !value.matches("[A-Za-z_][A-Za-z0-9_]*")) {
            throw new IllegalStateException("Invalid ClickHouse database name");
        }
        return value;
    }

    private String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() || value.asText().isBlank() ? null : value.asText();
    }

    public record Evidence(Instant generatedAt, UUID environmentId, String latestStackTrace,
            List<Occurrence> occurrences) {}
    public record Occurrence(UUID eventId, Instant timestamp, EventLevel level, String message,
            String source, String host, String exceptionType) {}
    private record ParsedOccurrence(UUID eventId, Instant timestamp, EventLevel level,
            String message, String source, String host, String exceptionType, String stackTrace) {}
}
