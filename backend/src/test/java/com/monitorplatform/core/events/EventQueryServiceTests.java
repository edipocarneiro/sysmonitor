package com.monitorplatform.core.events;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.inventory.*;
import com.monitorplatform.core.web.ApiException;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import tools.jackson.databind.ObjectMapper;

class EventQueryServiceTests {
    private final ClickHouseProperties properties = new ClickHouseProperties();
    private final ClickHouseClient clickHouse = mock(ClickHouseClient.class);
    private final MonitoredSystemRepository systems = mock(MonitoredSystemRepository.class);
    private final EnvironmentRepository environments = mock(EnvironmentRepository.class);
    private final UUID organizationId = UUID.randomUUID();
    private final UUID systemId = UUID.randomUUID();
    private final UUID environmentId = UUID.randomUUID();
    private EventQueryService service;

    @BeforeEach
    void setUp() {
        properties.setEnabled(true);
        properties.setDatabase("monitor");
        properties.setRequestTimeout(Duration.ofSeconds(2));
        service = new EventQueryService(properties, clickHouse, systems, environments,
                new ObjectMapper());
    }

    @Test
    void scopesQueryByTenantEnrichesRowsAndReturnsOpaqueCursor() {
        MonitoredSystem system = new MonitoredSystem(organizationId, "Catalog", "catalog",
                null, SystemCriticality.HIGH);
        Environment environment = new Environment(organizationId, system.getId(), "Production",
                EnvironmentType.PRODUCTION);
        when(systems.findByIdAndOrganizationId(system.getId(), organizationId)).thenReturn(Optional.of(system));
        when(environments.findByIdAndOrganizationId(environment.getId(), organizationId)).thenReturn(Optional.of(environment));
        when(systems.findAllByOrganizationIdAndIdIn(eq(organizationId), anyList())).thenReturn(List.of(system));
        when(environments.findAllByOrganizationIdAndIdIn(eq(organizationId), anyList())).thenReturn(List.of(environment));
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn(
                row(UUID.randomUUID(), system.getId(), environment.getId(), "2026-08-24T12:03:00.000Z")
                + row(UUID.randomUUID(), system.getId(), environment.getId(), "2026-08-24T12:02:00.000Z")
                + row(UUID.randomUUID(), system.getId(), environment.getId(), "2026-08-24T12:01:00.000Z"));

        EventQueryService.EventPage page = service.list(organizationId,
                new EventQueryService.EventFilter(system.getId(), environment.getId(), Set.of(EventLevel.ERROR),
                        Instant.parse("2026-08-24T11:00:00Z"), Instant.parse("2026-08-24T13:00:00Z"),
                        "catalog", "api", "failed", null, 2));

        assertThat(page.items()).hasSize(2);
        assertThat(page.hasMore()).isTrue();
        assertThat(page.nextCursor()).isNotBlank();
        assertThat(page.items().getFirst().system().name()).isEqualTo("Catalog");
        assertThat(page.items().getFirst().environment().name()).isEqualTo("Production");
        ArgumentCaptor<Map<String, String>> parameters = ArgumentCaptor.forClass(Map.class);
        verify(clickHouse).query(argThat(sql -> sql.contains("organization_id = {organizationId:UUID}")
                        && sql.contains("toString(id) AS event_uuid")
                        && sql.contains("ORDER BY timestamp DESC, id DESC") && sql.contains("LIMIT 3")),
                parameters.capture(), eq(Duration.ofSeconds(2)));
        assertThat(parameters.getValue()).containsEntry("organizationId", organizationId.toString())
                .containsEntry("systemId", system.getId().toString())
                .containsEntry("environmentId", environment.getId().toString())
                .containsEntry("from", "2026-08-24 11:00:00.000")
                .containsEntry("to", "2026-08-24 13:00:00.000");
    }

    @Test
    void rejectsCrossTenantInventoryFilterBeforeClickHouseQuery() {
        when(systems.findByIdAndOrganizationId(systemId, organizationId)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.list(organizationId,
                new EventQueryService.EventFilter(systemId, null, Set.of(),
                        Instant.now().minusSeconds(60), Instant.now(), null, null, null, null, 50)))
                .isInstanceOfSatisfying(ApiException.class,
                        exception -> assertThat(exception.getCode()).isEqualTo("event_system_invalid"));
        verifyNoInteractions(clickHouse);
    }

    @Test
    void rejectsMalformedCursor() {
        assertThatThrownBy(() -> service.list(organizationId,
                new EventQueryService.EventFilter(null, null, Set.of(),
                        Instant.now().minusSeconds(60), Instant.now(), null, null, null, "not-a-cursor", 50)))
                .isInstanceOfSatisfying(ApiException.class,
                        exception -> assertThat(exception.getCode()).isEqualTo("event_cursor_invalid"));
    }

    @Test
    void detailKeepsUuidColumnsDistinctFromTextAliases() {
        MonitoredSystem system = new MonitoredSystem(organizationId, "Catalog", "catalog",
                null, SystemCriticality.HIGH);
        Environment environment = new Environment(organizationId, system.getId(), "Production",
                EnvironmentType.PRODUCTION);
        UUID eventId = UUID.randomUUID();
        when(environments.findByIdAndOrganizationId(environment.getId(), organizationId))
                .thenReturn(Optional.of(environment));
        when(environments.findAllByOrganizationIdAndIdIn(eq(organizationId), anyList()))
                .thenReturn(List.of(environment));
        when(systems.findAllByOrganizationIdAndIdIn(eq(organizationId), anyList()))
                .thenReturn(List.of(system));
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn(
                detailRow(eventId, system.getId(), environment.getId()));

        EventQueryService.EventDetail detail = service.detail(organizationId, environment.getId(), eventId);

        assertThat(detail.id()).isEqualTo(eventId);
        assertThat(detail.metadata().get("synthetic").asBoolean()).isTrue();
        verify(clickHouse).query(argThat(sql -> sql.contains("toString(environment_id) AS environment_uuid")
                        && sql.contains("environment_id = {environmentId:UUID}")
                        && !sql.contains("AS environment_id")),
                argThat(parameters -> parameters.get("environmentId").equals(environment.getId().toString())),
                any());
    }

    private String row(UUID id, UUID rowSystemId, UUID rowEnvironmentId, String timestamp) {
        return "{\"event_uuid\":\"" + id + "\",\"system_uuid\":\"" + rowSystemId
                + "\",\"environment_uuid\":\"" + rowEnvironmentId
                + "\",\"client_event_uuid\":\"\",\"event_timestamp_ms\":" + Instant.parse(timestamp).toEpochMilli()
                + ",\"received_at_ms\":" + Instant.parse(timestamp).toEpochMilli()
                + ",\"level\":\"ERROR\",\"message\":\"Request failed\","
                + "\"source\":\"api\",\"host\":\"catalog\",\"exception_type\":\"IllegalStateException\"}\n";
    }

    private String detailRow(UUID id, UUID rowSystemId, UUID rowEnvironmentId) {
        long timestamp = Instant.parse("2026-08-24T12:03:00Z").toEpochMilli();
        long expires = Instant.parse("2026-11-22T12:03:00Z").toEpochMilli();
        return "{\"event_uuid\":\"" + id + "\",\"system_uuid\":\"" + rowSystemId
                + "\",\"environment_uuid\":\"" + rowEnvironmentId
                + "\",\"client_event_uuid\":\"\",\"event_timestamp_ms\":" + timestamp
                + ",\"received_at_ms\":" + timestamp + ",\"expires_at_ms\":" + expires
                + ",\"level\":\"ERROR\",\"message\":\"Request failed\","
                + "\"source\":\"api\",\"host\":\"catalog\",\"exception_type\":\"IllegalStateException\","
                + "\"stack_trace\":\"stack\",\"metadata\":\"{\\\"synthetic\\\":true}\"}\n";
    }
}
