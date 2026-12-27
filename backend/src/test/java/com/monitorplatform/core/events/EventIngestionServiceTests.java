package com.monitorplatform.core.events;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.events.EventIngestionService.IncomingEvent;
import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.web.ApiException;
import com.monitorplatform.core.web.RetryableApiException;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class EventIngestionServiceTests {
    private final ClickHouseClient clickHouse = mock(ClickHouseClient.class);
    private final IngestionCredentialService credentials = mock(IngestionCredentialService.class);
    private final IngestionRateLimiter rateLimiter = mock(IngestionRateLimiter.class);
    private final EventRetentionService retention = mock(EventRetentionService.class);
    private final ClickHouseProperties properties = new ClickHouseProperties();
    private final UUID organizationId = UUID.randomUUID();
    private final UUID environmentId = UUID.randomUUID();
    private final UUID systemId = UUID.randomUUID();
    private EventIngestionService service;

    @BeforeEach
    void setUp() {
        properties.setEnabled(true);
        properties.setDatabase("monitor");
        when(credentials.authenticate("secret")).thenReturn(
                new IngestionCredentialService.AuthorizedEnvironment(
                        UUID.randomUUID(), organizationId, systemId, environmentId));
        when(retention.require(organizationId)).thenReturn(new EventRetentionPolicy(organizationId));
        service = new EventIngestionService(properties, clickHouse, credentials, rateLimiter,
                retention, new ObjectMapper(), new SecureTokenService(), new EventFingerprintService());
    }

    @Test
    void writesDurablyAndUsesClientIdAsLogicalEventId() {
        UUID clientId = UUID.randomUUID();
        EventIngestionService.IngestionResult result = service.ingest("secret", List.of(
                event(clientId, Map.of("orderId", "123"))));

        assertThat(result.accepted()).isEqualTo(1);
        assertThat(result.eventIds()).containsExactly(clientId);
        verify(clickHouse).insertJsonEachRow(eq("INSERT INTO monitor.events FORMAT JSONEachRow"),
                argThat(body -> body.contains(clientId.toString())
                        && body.contains("\\\"orderId\\\":\\\"123\\\"")
                        && body.contains("\"fingerprint\":\"v1:")),
                eq(true), anyString());
        verify(credentials).recordUse(any(), eq(result.receivedAt()));
    }

    @Test
    void rejectsSecretMetadataBeforeWriting() {
        assertThatThrownBy(() -> service.ingest("secret", List.of(
                event(null, Map.of("authorization", "Bearer hidden")))))
                .isInstanceOfSatisfying(ApiException.class,
                        exception -> assertThat(exception.getCode()).isEqualTo("metadata_secret_key_rejected"));
        verifyNoInteractions(clickHouse);
    }

    @Test
    void exposesRetryGuidanceForRateLimitAndStorageFailure() {
        when(rateLimiter.acquire(environmentId, 1)).thenReturn(4L);
        assertThatThrownBy(() -> service.ingest("secret", List.of(event(null, Map.of()))))
                .isInstanceOfSatisfying(RetryableApiException.class, exception -> {
                    assertThat(exception.getCode()).isEqualTo("ingestion_rate_limited");
                    assertThat(exception.getRetryAfterSeconds()).isEqualTo(4);
                });

        reset(rateLimiter);
        doThrow(new ClickHouseClient.ClickHouseUnavailableException("down"))
                .when(clickHouse).insertJsonEachRow(anyString(), anyString(), anyBoolean(), nullable(String.class));
        assertThatThrownBy(() -> service.ingest("secret", List.of(event(null, Map.of()))))
                .isInstanceOfSatisfying(RetryableApiException.class,
                        exception -> assertThat(exception.getCode()).isEqualTo("event_storage_unavailable"));
    }

    @Test
    void rejectsTimestampOutsideAcceptedWindow() {
        IncomingEvent stale = new IncomingEvent(EventLevel.INFO, "old",
                Instant.now().minusSeconds(31L * 86_400), null, null, null, null, Map.of(), null);
        assertThatThrownBy(() -> service.ingest("secret", List.of(stale)))
                .isInstanceOfSatisfying(ApiException.class,
                        exception -> assertThat(exception.getCode()).isEqualTo("event_timestamp_invalid"));
        verifyNoInteractions(clickHouse);
    }

    @Test
    void storesOnlyTheRecognizedAggregateForLoginFailures() {
        var id = UUID.randomUUID();
        var result = service.ingest("secret", List.of(loginSample(id,
                Map.of("failedAttempts", 14, "partial", false))));

        assertThat(result.eventIds()).containsExactly(id);
        verify(clickHouse).insertJsonEachRow(anyString(),
                argThat(body -> body.contains(LoginFailureObservation.SOURCE)
                        && body.contains("\\\"failedAttempts\\\":14")
                        && body.contains("\"fingerprint\":null")), eq(true), anyString());
    }

    @Test
    void acceptsBoundedLoginEvidenceAndRejectsInvalidAddresses() {
        var group = Map.of("account", "João+" + "x".repeat(115), "ip", "192.0.2.1", "attempts", 3);
        var audit = new java.util.HashMap<String, Object>(Map.of("auditedAttempts", 3, "distinctAccounts", 1,
                "distinctIps", 1, "attemptsWithoutIp", 0, "distinctPairs", 1, "groups", List.of(group)));
        var id = UUID.randomUUID();
        assertThat(service.ingest("secret", List.of(loginSample(id,
                Map.of("failedAttempts", 4, "partial", false, "audit", audit)))).eventIds()).containsExactly(id);
        for (String invalid : List.of("x".repeat(121), "bad\nname", " ", "a\u202Eb")) {
            audit.put("groups", List.of(Map.of("account", invalid, "ip", "192.0.2.1", "attempts", 3)));
            assertThat(LoginFailureObservation.valid(Map.of("failedAttempts", 4, "partial", false, "audit", audit)))
                    .isFalse();
        }
        audit.put("groups", List.of(Map.of("account", "fixture.01", "ip", "999.0.0.1", "attempts", 3)));
        assertThatThrownBy(() -> service.ingest("secret", List.of(loginSample(UUID.randomUUID(),
                Map.of("failedAttempts", 4, "partial", false, "audit", audit)))))
                .isInstanceOfSatisfying(ApiException.class,
                        exception -> assertThat(exception.getCode()).isEqualTo("login_failure_observation_invalid"));
    }

    @Test
    void rejectsMalformedLoginAggregatesBeforeStorage() {
        var id = UUID.randomUUID();
        List<Map<String, Object>> samples = List.of(
                Map.of("failedAttempts", -1, "partial", false),
                Map.of("failedAttempts", 1_000_001, "partial", false),
                Map.of("failedAttempts", "10", "partial", false),
                Map.of("failedAttempts", 10),
                Map.of("failedAttempts", 10, "partial", false, "username", "example"));
        for (var sample : samples) {
            assertThatThrownBy(() -> service.ingest("secret", List.of(loginSample(id, sample))))
                    .isInstanceOfSatisfying(ApiException.class, exception ->
                            assertThat(exception.getCode()).isEqualTo("login_failure_observation_invalid"));
        }
        verifyNoInteractions(clickHouse);
    }

    @Test
    void reservesGatewayObservationsForBoundedOperationalData() {
        var id = UUID.randomUUID();
        var malformed = new IncomingEvent(EventLevel.INFO, GatewayHealthObservation.MESSAGE, Instant.now(),
                GatewayHealthObservation.SOURCE, null, null, null,
                Map.of("status", "UNAVAILABLE", "consecutive", 3, "latencyMillis", 5000, "boleto", "fixture"), id);
        assertThatThrownBy(() -> service.ingest("secret", List.of(malformed)))
                .isInstanceOfSatisfying(ApiException.class, exception ->
                        assertThat(exception.getCode()).isEqualTo("gateway_health_observation_invalid"));
        verifyNoInteractions(clickHouse);

        var safe = new IncomingEvent(EventLevel.INFO, GatewayHealthObservation.MESSAGE, Instant.now(),
                GatewayHealthObservation.SOURCE, null, null, null,
                Map.of("status", "UNAVAILABLE", "consecutive", 3, "latencyMillis", 5000), id);
        assertThat(service.ingest("secret", List.of(safe)).eventIds()).containsExactly(id);
    }

    private IncomingEvent loginSample(UUID id, Map<String, Object> metadata) {
        return new IncomingEvent(EventLevel.INFO, LoginFailureObservation.MESSAGE, Instant.now(),
                LoginFailureObservation.SOURCE, null, null, null, metadata, id);
    }

    private IncomingEvent event(UUID clientId, Map<String, Object> metadata) {
        return new IncomingEvent(EventLevel.ERROR, "Order failed", Instant.now(),
                "OrderService", "srv-01", "IllegalStateException", "stack", metadata, clientId);
    }
}
