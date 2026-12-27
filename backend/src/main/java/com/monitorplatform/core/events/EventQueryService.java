package com.monitorplatform.core.events;

import com.monitorplatform.core.inventory.Environment;
import com.monitorplatform.core.inventory.EnvironmentRepository;
import com.monitorplatform.core.inventory.MonitoredSystem;
import com.monitorplatform.core.inventory.MonitoredSystemRepository;
import com.monitorplatform.core.web.ApiException;
import com.monitorplatform.core.web.RetryableApiException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class EventQueryService {
    private static final int MAX_PAGE_SIZE = 100;
    private static final Duration DEFAULT_WINDOW = Duration.ofHours(24);
    private static final Duration MAX_WINDOW = Duration.ofDays(366);
    private static final DateTimeFormatter CLICKHOUSE_TIMESTAMP =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss.SSS").withZone(ZoneOffset.UTC);
    private final ClickHouseProperties properties;
    private final ClickHouseClient clickHouse;
    private final MonitoredSystemRepository systems;
    private final EnvironmentRepository environments;
    private final ObjectMapper objectMapper;

    public EventQueryService(ClickHouseProperties properties, ClickHouseClient clickHouse,
            MonitoredSystemRepository systems, EnvironmentRepository environments,
            ObjectMapper objectMapper) {
        this.properties = properties;
        this.clickHouse = clickHouse;
        this.systems = systems;
        this.environments = environments;
        this.objectMapper = objectMapper;
    }

    @Transactional(readOnly = true)
    public EventPage list(UUID organizationId, EventFilter requested) {
        ensureAvailable();
        EventFilter filter = normalize(requested);
        validateInventoryScope(organizationId, filter.systemId(), filter.environmentId());
        Cursor cursor = decodeCursor(filter.cursor());

        LinkedHashMap<String, String> parameters = baseParameters(organizationId, filter);
        StringBuilder where = new StringBuilder("organization_id = {organizationId:UUID}")
                .append(" AND timestamp >= {from:DateTime64(3, 'UTC')}")
                .append(" AND timestamp <= {to:DateTime64(3, 'UTC')}");
        appendFilters(where, parameters, filter, cursor);

        String sql = """
                SELECT toString(id) AS event_uuid,
                       toString(system_id) AS system_uuid,
                       toString(environment_id) AS environment_uuid,
                       ifNull(toString(client_event_id), '') AS client_event_uuid,
                       toUnixTimestamp64Milli(timestamp) AS event_timestamp_ms,
                       toUnixTimestamp64Milli(received_at) AS received_at_ms,
                       level, message, source, host, exception_type
                FROM %s.events FINAL
                WHERE %s
                ORDER BY timestamp DESC, id DESC
                LIMIT %d
                FORMAT JSONEachRow
                """.formatted(database(), where, filter.size() + 1);

        List<EventRow> rows = parseRows(query(sql, parameters));
        boolean hasMore = rows.size() > filter.size();
        if (hasMore) rows = new ArrayList<>(rows.subList(0, filter.size()));
        Names names = names(organizationId, rows);
        List<EventListItem> items = rows.stream().map(row -> listItem(row, names)).toList();
        String nextCursor = hasMore && !rows.isEmpty() ? encodeCursor(rows.getLast()) : null;
        return new EventPage(items, nextCursor, hasMore, filter.from(), filter.to());
    }

    @Transactional(readOnly = true)
    public EventDetail detail(UUID organizationId, UUID environmentId, UUID eventId) {
        ensureAvailable();
        validateInventoryScope(organizationId, null, environmentId);
        String sql = """
                SELECT toString(id) AS event_uuid,
                       toString(system_id) AS system_uuid,
                       toString(environment_id) AS environment_uuid,
                       ifNull(toString(client_event_id), '') AS client_event_uuid,
                       toUnixTimestamp64Milli(timestamp) AS event_timestamp_ms,
                       toUnixTimestamp64Milli(received_at) AS received_at_ms,
                       toUnixTimestamp64Milli(expires_at) AS expires_at_ms,
                       level, message, source, host, exception_type, stack_trace, metadata
                FROM %s.events FINAL
                WHERE organization_id = {organizationId:UUID}
                  AND environment_id = {environmentId:UUID}
                  AND id = {eventId:UUID}
                ORDER BY received_at DESC
                LIMIT 1
                FORMAT JSONEachRow
                """.formatted(database());
        List<EventRow> rows = parseRows(query(sql, Map.of(
                "organizationId", organizationId.toString(),
                "environmentId", environmentId.toString(), "eventId", eventId.toString())));
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "event_not_found", "Evento não encontrado.");
        }
        EventRow row = rows.getFirst();
        Names names = names(organizationId, List.of(row));
        return new EventDetail(row.id(), row.timestamp(), row.receivedAt(), row.expiresAt(), row.level(),
                row.message(), row.source(), row.host(), row.exceptionType(), row.stackTrace(),
                parseMetadata(row.metadata()), optionalUuid(row.clientEventId()),
                reference(row.systemId(), names.systems()), reference(row.environmentId(), names.environments()));
    }

    private EventFilter normalize(EventFilter requested) {
        Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
        Instant to = requested.to() == null ? now : requested.to();
        Instant from = requested.from() == null ? to.minus(DEFAULT_WINDOW) : requested.from();
        if (!from.isBefore(to) || Duration.between(from, to).compareTo(MAX_WINDOW) > 0) {
            throw badRequest("event_period_invalid", "O período deve ser positivo e ter no máximo 366 dias.");
        }
        if (to.isAfter(now.plus(Duration.ofMinutes(5)))) {
            throw badRequest("event_period_invalid", "O fim do período não pode estar no futuro.");
        }
        int size = requested.size() == null ? 50 : requested.size();
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw badRequest("event_page_size_invalid", "O tamanho da página deve estar entre 1 e 100.");
        }
        return new EventFilter(requested.systemId(), requested.environmentId(),
                requested.levels() == null ? Set.of() : Set.copyOf(requested.levels()), from, to,
                bounded(requested.host(), 255, "event_host_invalid"),
                bounded(requested.source(), 255, "event_source_invalid"),
                bounded(requested.search(), 200, "event_search_invalid"), requested.cursor(), size);
    }

    private void validateInventoryScope(UUID organizationId, UUID systemId, UUID environmentId) {
        if (systemId != null && systems.findByIdAndOrganizationId(systemId, organizationId).isEmpty()) {
            throw badRequest("event_system_invalid", "Sistema inválido para esta organização.");
        }
        if (environmentId != null) {
            Environment environment = environments.findByIdAndOrganizationId(environmentId, organizationId)
                    .orElseThrow(() -> badRequest("event_environment_invalid",
                            "Ambiente inválido para esta organização."));
            if (systemId != null && !systemId.equals(environment.getSystemId())) {
                throw badRequest("event_environment_invalid", "O ambiente não pertence ao sistema informado.");
            }
        }
    }

    private LinkedHashMap<String, String> baseParameters(UUID organizationId, EventFilter filter) {
        LinkedHashMap<String, String> parameters = new LinkedHashMap<>();
        parameters.put("organizationId", organizationId.toString());
        parameters.put("from", clickHouseTimestamp(filter.from()));
        parameters.put("to", clickHouseTimestamp(filter.to()));
        return parameters;
    }

    private void appendFilters(StringBuilder where, Map<String, String> parameters,
            EventFilter filter, Cursor cursor) {
        if (filter.systemId() != null) add(where, parameters, "system_id", "systemId", "UUID", filter.systemId());
        if (filter.environmentId() != null) add(where, parameters, "environment_id", "environmentId", "UUID", filter.environmentId());
        List<EventLevel> levels = filter.levels().stream().sorted().toList();
        for (int i = 0; i < levels.size(); i++) parameters.put("level" + i, levels.get(i).name());
        if (levels.size() == 1) {
            where.append(" AND level = {level0:String}");
        } else if (levels.size() > 1) {
            where.append(" AND level IN (");
            for (int i = 0; i < levels.size(); i++) {
                if (i > 0) where.append(',');
                where.append("{level").append(i).append(":String}");
            }
            where.append(')');
        }
        addText(where, parameters, "host", "host", filter.host(), false);
        addText(where, parameters, "source", "source", filter.source(), false);
        addText(where, parameters, "message", "search", filter.search(), true);
        if (cursor != null) {
            where.append(" AND (timestamp < {cursorTimestamp:DateTime64(3, 'UTC')} OR ")
                    .append("(timestamp = {cursorTimestamp:DateTime64(3, 'UTC')} AND id < {cursorId:UUID}))");
            parameters.put("cursorTimestamp", clickHouseTimestamp(cursor.timestamp()));
            parameters.put("cursorId", cursor.id().toString());
        }
    }

    private void add(StringBuilder where, Map<String, String> parameters, String column,
            String name, String type, Object value) {
        where.append(" AND ").append(column).append(" = {").append(name).append(':').append(type).append('}');
        parameters.put(name, value.toString());
    }

    private void addText(StringBuilder where, Map<String, String> parameters, String column,
            String name, String value, boolean contains) {
        if (value == null) return;
        if (contains) where.append(" AND positionCaseInsensitiveUTF8(").append(column)
                .append(", {").append(name).append(":String}) > 0");
        else where.append(" AND ").append(column).append(" = {").append(name).append(":String}");
        parameters.put(name, value);
    }

    private String query(String sql, Map<String, String> parameters) {
        try {
            return clickHouse.query(sql, parameters, properties.getRequestTimeout());
        } catch (ClickHouseClient.ClickHouseUnavailableException exception) {
            throw new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "event_storage_unavailable", "Eventos temporariamente indisponíveis.", 5);
        }
    }

    private List<EventRow> parseRows(String body) {
        if (body == null || body.isBlank()) return List.of();
        try {
            List<EventRow> rows = new ArrayList<>();
            for (String line : body.lines().filter(value -> !value.isBlank()).toList()) {
                JsonNode node = objectMapper.readTree(line);
                rows.add(new EventRow(UUID.fromString(node.get("event_uuid").asText()),
                        UUID.fromString(node.get("system_uuid").asText()),
                        UUID.fromString(node.get("environment_uuid").asText()),
                        text(node, "client_event_uuid"), Instant.ofEpochMilli(node.get("event_timestamp_ms").asLong()),
                        Instant.ofEpochMilli(node.get("received_at_ms").asLong()), instantMillis(node, "expires_at_ms"),
                        EventLevel.valueOf(node.get("level").asText()), node.get("message").asText(),
                        text(node, "source"), text(node, "host"), text(node, "exception_type"),
                        text(node, "stack_trace"), text(node, "metadata")));
            }
            return rows;
        } catch (RuntimeException exception) {
            throw new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "event_storage_response_invalid", "Resposta de eventos temporariamente inválida.", 5);
        }
    }

    private Names names(UUID organizationId, List<EventRow> rows) {
        List<UUID> systemIds = rows.stream().map(EventRow::systemId).distinct().toList();
        List<UUID> environmentIds = rows.stream().map(EventRow::environmentId).distinct().toList();
        Map<UUID, String> systemNames = systemIds.isEmpty() ? Map.of() : systems
                .findAllByOrganizationIdAndIdIn(organizationId, systemIds).stream()
                .collect(Collectors.toMap(MonitoredSystem::getId, MonitoredSystem::getName));
        Map<UUID, String> environmentNames = environmentIds.isEmpty() ? Map.of() : environments
                .findAllByOrganizationIdAndIdIn(organizationId, environmentIds).stream()
                .collect(Collectors.toMap(Environment::getId, Environment::getName));
        return new Names(systemNames, environmentNames);
    }

    private EventListItem listItem(EventRow row, Names names) {
        return new EventListItem(row.id(), row.timestamp(), row.level(), row.message(), row.source(), row.host(),
                row.exceptionType(), reference(row.systemId(), names.systems()),
                reference(row.environmentId(), names.environments()));
    }

    private ResourceReference reference(UUID id, Map<UUID, String> names) {
        return new ResourceReference(id, names.get(id));
    }

    private JsonNode parseMetadata(String metadata) {
        try { return metadata == null ? objectMapper.createObjectNode() : objectMapper.readTree(metadata); }
        catch (RuntimeException exception) { return objectMapper.createObjectNode(); }
    }

    private Cursor decodeCursor(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            String decoded = new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8);
            int separator = decoded.indexOf('|');
            return new Cursor(Instant.parse(decoded.substring(0, separator)),
                    UUID.fromString(decoded.substring(separator + 1)));
        } catch (RuntimeException exception) {
            throw badRequest("event_cursor_invalid", "Cursor de paginação inválido.");
        }
    }

    private String encodeCursor(EventRow row) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(
                (row.timestamp() + "|" + row.id()).getBytes(StandardCharsets.UTF_8));
    }

    private String bounded(String value, int max, String code) {
        if (value == null || value.isBlank()) return null;
        String normalized = value.trim();
        if (normalized.length() > max) throw badRequest(code, "Filtro excede o limite permitido.");
        return normalized;
    }

    private void ensureAvailable() {
        if (!properties.isEnabled()) throw new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "event_storage_unavailable", "Eventos temporariamente indisponíveis.", 5);
    }
    private String database() { return properties.getDatabase().replaceAll("[^A-Za-z0-9_]", ""); }
    private ApiException badRequest(String code, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message);
    }
    private String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() || value.asText().isBlank() ? null : value.asText();
    }
    private Instant instantMillis(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? null : Instant.ofEpochMilli(value.asLong());
    }
    private UUID optionalUuid(String value) { return value == null ? null : UUID.fromString(value); }
    private String clickHouseTimestamp(Instant value) { return CLICKHOUSE_TIMESTAMP.format(value); }

    public record EventFilter(UUID systemId, UUID environmentId, Set<EventLevel> levels,
            Instant from, Instant to, String host, String source, String search, String cursor, Integer size) {}
    public record EventPage(List<EventListItem> items, String nextCursor, boolean hasMore,
            Instant from, Instant to) {}
    public record EventListItem(UUID id, Instant timestamp, EventLevel level, String message,
            String source, String host, String exceptionType, ResourceReference system,
            ResourceReference environment) {}
    public record EventDetail(UUID id, Instant timestamp, Instant receivedAt, Instant expiresAt,
            EventLevel level, String message, String source, String host, String exceptionType,
            String stackTrace, JsonNode metadata, UUID clientEventId, ResourceReference system,
            ResourceReference environment) {}
    public record ResourceReference(UUID id, String name) {}
    private record Cursor(Instant timestamp, UUID id) {}
    private record Names(Map<UUID, String> systems, Map<UUID, String> environments) {}
    private record EventRow(UUID id, UUID systemId, UUID environmentId, String clientEventId,
            Instant timestamp, Instant receivedAt, Instant expiresAt, EventLevel level,
            String message, String source, String host, String exceptionType, String stackTrace,
            String metadata) {}
}
