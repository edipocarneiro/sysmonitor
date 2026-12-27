package com.monitorplatform.core.events;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import com.monitorplatform.core.events.ClickHouseClient.ClickHouseUnavailableException;
import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.shared.UuidV7;
import com.monitorplatform.core.web.ApiException;
import com.monitorplatform.core.web.RetryableApiException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class EventIngestionService {
    private static final int MESSAGE_BYTES = 16 * 1024;
    private static final int STACK_TRACE_BYTES = 256 * 1024;
    private static final int METADATA_BYTES = 64 * 1024;
    private static final int METADATA_MAX_DEPTH = 8;
    private static final int METADATA_MAX_ENTRIES = 100;
    private static final Set<String> SECRET_KEYS = Set.of(
            "password", "passwd", "secret", "token", "api_key", "apikey",
            "authorization", "cookie", "private_key", "access_key", "session");
    private static final DateTimeFormatter CLICKHOUSE_TIME = DateTimeFormatter
            .ofPattern("yyyy-MM-dd HH:mm:ss.SSS").withZone(ZoneOffset.UTC);

    private final ClickHouseProperties properties;
    private final ClickHouseClient clickHouse;
    private final IngestionCredentialService credentials;
    private final IngestionRateLimiter rateLimiter;
    private final EventRetentionService retention;
    private final ObjectMapper mapper;
    private final SecureTokenService tokens;
    private final EventFingerprintService fingerprints;

    public EventIngestionService(ClickHouseProperties properties, ClickHouseClient clickHouse,
            IngestionCredentialService credentials, IngestionRateLimiter rateLimiter,
            EventRetentionService retention, ObjectMapper mapper, SecureTokenService tokens,
            EventFingerprintService fingerprints) {
        this.properties = properties;
        this.clickHouse = clickHouse;
        this.credentials = credentials;
        this.rateLimiter = rateLimiter;
        this.retention = retention;
        this.mapper = mapper;
        this.tokens = tokens;
        this.fingerprints = fingerprints;
    }

    public IngestionResult ingest(String bearerToken, List<IncomingEvent> events) {
        if (events == null || events.isEmpty() || events.size() > 100) {
            throw badRequest("batch_size_invalid", "O lote deve conter entre 1 e 100 eventos.");
        }
        IngestionCredentialService.AuthorizedEnvironment authorized = credentials.authenticate(bearerToken);
        long retryAfter = rateLimiter.acquire(authorized.environmentId(), events.size());
        if (retryAfter > 0) {
            throw new RetryableApiException(HttpStatus.TOO_MANY_REQUESTS, "ingestion_rate_limited",
                    "Limite de ingestão atingido; tente novamente após o período indicado.", retryAfter);
        }
        if (!properties.isEnabled()) {
            throw unavailable();
        }

        Instant receivedAt = Instant.now();
        EventRetentionPolicy policy = retention.require(authorized.organizationId());
        List<PreparedEvent> prepared = events.stream()
                .map(event -> prepare(authorized, event, policy, receivedAt)).toList();
        String jsonLines = prepared.stream().map(PreparedEvent::json)
                .reduce((left, right) -> left + "\n" + right).orElseThrow();
        boolean individual = prepared.size() == 1;
        String deduplicationToken = deduplicationToken(authorized.environmentId(), prepared);
        try {
            String table = databaseIdentifier(properties.getDatabase()) + ".events";
            clickHouse.insertJsonEachRow("INSERT INTO " + table + " FORMAT JSONEachRow",
                    jsonLines, individual, deduplicationToken);
        } catch (ClickHouseUnavailableException exception) {
            throw unavailable();
        }
        credentials.recordUse(authorized, receivedAt);
        return new IngestionResult(prepared.size(), prepared.stream().map(PreparedEvent::id).toList(), receivedAt);
    }

    private PreparedEvent prepare(IngestionCredentialService.AuthorizedEnvironment authorized,
            IncomingEvent event, EventRetentionPolicy policy, Instant receivedAt) {
        validateTime(event.timestamp(), receivedAt);
        validateBytes(event.message(), MESSAGE_BYTES, "message_too_large", "A mensagem excede 16 KiB.");
        validateBytes(event.stackTrace(), STACK_TRACE_BYTES, "stack_trace_too_large",
                "O stack trace excede 256 KiB.");
        Map<String, Object> metadata = event.metadata() == null ? Map.of() : event.metadata();
        if (LoginFailureObservation.SOURCE.equals(optional(event.source()))
                && (event.level() != EventLevel.INFO || event.clientEventId() == null
                    || !LoginFailureObservation.MESSAGE.equals(event.message())
                    || optional(event.host()) != null || optional(event.exceptionType()) != null
                    || optional(event.stackTrace()) != null || !LoginFailureObservation.valid(metadata))) {
            throw badRequest("login_failure_observation_invalid", "A amostra de falhas de autenticação é inválida.");
        }
        if (GatewayHealthObservation.SOURCE.equals(optional(event.source()))
                && (event.level() != EventLevel.INFO || event.clientEventId() == null
                    || !GatewayHealthObservation.MESSAGE.equals(event.message())
                    || optional(event.host()) != null || optional(event.exceptionType()) != null
                    || optional(event.stackTrace()) != null || !GatewayHealthObservation.valid(metadata))) {
            throw badRequest("gateway_health_observation_invalid", "A amostra de saúde do Gateway é inválida.");
        }
        MetadataCounter counter = new MetadataCounter();
        validateMetadata(metadata, 0, counter);
        String metadataJson = json(metadata);
        if (utf8Size(metadataJson) > METADATA_BYTES) {
            throw badRequest("metadata_too_large", "Os metadados excedem 64 KiB.");
        }

        UUID eventId = event.clientEventId() == null ? UuidV7.randomUuid() : event.clientEventId();
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", eventId.toString());
        row.put("organization_id", authorized.organizationId().toString());
        row.put("system_id", authorized.systemId().toString());
        row.put("environment_id", authorized.environmentId().toString());
        row.put("client_event_id", event.clientEventId() == null ? null : event.clientEventId().toString());
        row.put("timestamp", CLICKHOUSE_TIME.format(event.timestamp()));
        row.put("received_at", CLICKHOUSE_TIME.format(receivedAt));
        row.put("level", event.level().name());
        row.put("message", event.message());
        row.put("source", optional(event.source()));
        row.put("host", optional(event.host()));
        row.put("exception_type", optional(event.exceptionType()));
        row.put("stack_trace", optional(event.stackTrace()));
        row.put("metadata", metadataJson);
        EventFingerprintService.Fingerprint fingerprint = fingerprints.fingerprint(event.level(),
                event.message(), event.source(), event.exceptionType(), event.stackTrace());
        row.put("fingerprint", fingerprint == null ? null : fingerprint.value());
        row.put("expires_at", CLICKHOUSE_TIME.format(receivedAt.plusSeconds(
                policy.daysFor(event.level()) * 86_400L)));
        return new PreparedEvent(eventId, event.clientEventId(), json(row));
    }

    private void validateTime(Instant timestamp, Instant receivedAt) {
        if (timestamp.isBefore(receivedAt.minusSeconds(30L * 86_400))
                || timestamp.isAfter(receivedAt.plusSeconds(5 * 60L))) {
            throw badRequest("event_timestamp_invalid",
                    "O timestamp deve estar entre 30 dias no passado e 5 minutos no futuro.");
        }
    }

    private void validateMetadata(Object value, int depth, MetadataCounter counter) {
        if (depth > METADATA_MAX_DEPTH) {
            throw badRequest("metadata_too_deep", "Os metadados excedem a profundidade permitida.");
        }
        if (value instanceof Map<?, ?> map) {
            counter.add(map.size());
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                String key = String.valueOf(entry.getKey());
                String normalized = key.toLowerCase(Locale.ROOT).replace('-', '_');
                if (SECRET_KEYS.contains(normalized)) {
                    throw badRequest("metadata_secret_key_rejected",
                            "Os metadados não podem conter chaves de segredo ou credenciais.");
                }
                if (key.isBlank() || key.length() > 120) {
                    throw badRequest("metadata_key_invalid", "Uma chave de metadado é inválida.");
                }
                validateMetadata(entry.getValue(), depth + 1, counter);
            }
        } else if (value instanceof Collection<?> collection) {
            counter.add(collection.size());
            collection.forEach(item -> validateMetadata(item, depth + 1, counter));
        } else if (value instanceof String text && utf8Size(text) > MESSAGE_BYTES) {
            throw badRequest("metadata_value_too_large", "Um valor textual de metadado excede 16 KiB.");
        }
    }

    private String deduplicationToken(UUID environmentId, List<PreparedEvent> events) {
        if (events.stream().anyMatch(event -> event.clientEventId() == null)) return null;
        String ids = events.stream().map(event -> event.clientEventId().toString()).sorted()
                .reduce((left, right) -> left + "," + right).orElseThrow();
        return tokens.hash(environmentId + ":" + ids);
    }

    private String json(Object value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (JacksonException exception) {
            throw badRequest("metadata_invalid", "Os metadados não são um JSON válido.");
        }
    }

    private static void validateBytes(String value, int limit, String code, String message) {
        if (value != null && utf8Size(value) > limit) throw badRequest(code, message);
    }
    private static int utf8Size(String value) { return value.getBytes(StandardCharsets.UTF_8).length; }
    private static String optional(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
    private static String databaseIdentifier(String value) {
        if (value == null || !value.matches("[A-Za-z_][A-Za-z0-9_]*")) {
            throw new IllegalStateException("Invalid ClickHouse database name");
        }
        return value;
    }
    private static ApiException badRequest(String code, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message);
    }
    private static RetryableApiException unavailable() {
        return new RetryableApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "event_storage_unavailable", "O armazenamento de eventos está temporariamente indisponível.", 1);
    }

    private static final class MetadataCounter {
        private int entries;
        void add(int count) {
            entries += count;
            if (entries > METADATA_MAX_ENTRIES) {
                throw badRequest("metadata_too_many_entries", "Os metadados excedem 100 itens.");
            }
        }
    }

    private record PreparedEvent(UUID id, UUID clientEventId, String json) {}
    public record IncomingEvent(EventLevel level, String message, Instant timestamp,
            String source, String host, String exceptionType, String stackTrace,
            Map<String, Object> metadata, UUID clientEventId) {}
    public record IngestionResult(int accepted, List<UUID> eventIds, Instant receivedAt) {}
}
