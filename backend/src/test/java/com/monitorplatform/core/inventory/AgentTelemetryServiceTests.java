package com.monitorplatform.core.inventory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.web.ApiException;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class AgentTelemetryServiceTests {
    private MonitoredServerRepository servers;
    private InventoryService inventory;
    private SecureTokenService tokens;
    private ServerMetricHistoryWriter metricHistory;
    private AgentTelemetryService service;
    private UUID organizationId;
    private MonitoredServer server;

    @BeforeEach
    void setUp() {
        servers = mock(MonitoredServerRepository.class);
        inventory = mock(InventoryService.class);
        tokens = mock(SecureTokenService.class);
        metricHistory = mock(ServerMetricHistoryWriter.class);
        service = new AgentTelemetryService(servers, inventory, tokens, metricHistory);
        organizationId = UUID.randomUUID();
        server = new MonitoredServer(organizationId, "Catálogo", "srv01", "Linux", "10.0.0.1");
        when(inventory.requireServer(organizationId, server.getId())).thenReturn(server);
        when(servers.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    void issuesOneTimeCredentialAndEnablesAgentMonitoring() {
        when(tokens.generate()).thenReturn("abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG");
        when(tokens.hash(anyString())).thenReturn("a".repeat(64));

        AgentTelemetryService.IssuedAgentCredential issued =
                service.issueCredential(organizationId, server.getId());

        assertThat(issued.secret()).startsWith("mona." + organizationId + "." + issued.agentId() + ".");
        assertThat(issued.prefix()).isEqualTo("mona_abcdefgh");
        assertThat(issued.collectionIntervalSeconds()).isEqualTo(21_600);
        assertThat(server.getAgentId()).isEqualTo(issued.agentId());
        assertThat(server.getMonitoringMethod()).isEqualTo(ServerMonitoringMethod.AGENT);
        verify(servers).save(server);
    }

    @Test
    void acceptsCurrentSnapshotAndKeepsOnlyOperationalState() {
        String token = enableCredential();
        Instant collectedAt = Instant.now().minusSeconds(2);
        AgentTelemetryService.TelemetryInput input = new AgentTelemetryService.TelemetryInput(
                "srv1545454", "Ubuntu", "24.04", "0.1.0", collectedAt,
                new BigDecimal("18.25"), 16_000, 9_000, 100_000, 42_000, 12_345,
                new BigDecimal("0.50"), new BigDecimal("0.40"), new BigDecimal("0.30"),
                List.of(new ServerDiskSnapshot("/", "ext4", 100_000, 42_000, null, null)),
                List.of(new ServerServiceSnapshot("catalog.service", "active")));

        MonitoredServer saved = service.record(token, input);

        assertThat(saved.getTelemetryCollectedAt()).isEqualTo(collectedAt);
        assertThat(saved.getCpuUsagePercent()).isEqualByComparingTo("18.25");
        assertThat(saved.getMemoryAvailableBytes()).isEqualTo(9_000);
        assertThat(saved.getDiskAvailableBytes()).isEqualTo(42_000);
        assertThat(saved.getTelemetryServices()).extracting(ServerServiceSnapshot::name)
                .containsExactly("catalog.service");
        assertThat(saved.getLastSeenAt()).isNotNull();
        verify(metricHistory).write(server, input);
    }

    @Test
    void rejectsInvalidCredentialAndImpossibleAvailabilityValues() {
        assertThatThrownBy(() -> service.instructions("invalid"))
                .isInstanceOf(ApiException.class);

        String token = enableCredential();
        AgentTelemetryService.TelemetryInput invalid = new AgentTelemetryService.TelemetryInput(
                "srv", "Linux", null, "0.1.0", Instant.now(), BigDecimal.ONE,
                100, 101, 100, 20, 10, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                List.of(), List.of());
        assertThatThrownBy(() -> service.record(token, invalid))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void preservesLatestCurrentSnapshotWhenAnOlderSampleArrives() {
        String token = enableCredential();
        Instant latest = Instant.now().minusSeconds(5);
        AgentTelemetryService.TelemetryInput current = inputAt(latest, "25.00");
        AgentTelemetryService.TelemetryInput older = inputAt(latest.minusSeconds(60), "10.00");

        service.record(token, current);
        service.record(token, older);

        assertThat(server.getTelemetryCollectedAt()).isEqualTo(latest);
        assertThat(server.getCpuUsagePercent()).isEqualByComparingTo("25.00");
        verify(metricHistory).write(server, older);
    }

    @Test
    void manualRequestMakesNextInstructionCollectImmediately() {
        String token = enableCredential();
        service.requestRefresh(organizationId, server.getId());

        assertThat(service.instructions(token).collectNow()).isTrue();
    }

    private String enableCredential() {
        when(tokens.generate()).thenReturn("abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG");
        when(tokens.hash(anyString())).thenReturn("a".repeat(64));
        AgentTelemetryService.IssuedAgentCredential issued =
                service.issueCredential(organizationId, server.getId());
        when(servers.findByOrganizationIdAndAgentIdAndAgentTokenHashAndStatus(
                eq(organizationId), eq(issued.agentId()), eq("a".repeat(64)), eq(ServerStatus.ACTIVE)))
                .thenReturn(Optional.of(server));
        return issued.secret();
    }

    private AgentTelemetryService.TelemetryInput inputAt(Instant timestamp, String cpu) {
        return new AgentTelemetryService.TelemetryInput(
                "srv1545454", "Ubuntu", "24.04", "0.1.0", timestamp,
                new BigDecimal(cpu), 16_000, 9_000, 100_000, 42_000, 12_345,
                new BigDecimal("0.50"), new BigDecimal("0.40"), new BigDecimal("0.30"),
                List.of(), List.of());
    }
}
