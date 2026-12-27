package com.monitorplatform.core.inventory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;

import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.monitoring.HttpMonitorRepository;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class InventoryServiceTests {
    private MonitoredSystemRepository systems;
    private EnvironmentRepository environments;
    private IntegrationApiKeyRepository keys;
    private InventoryService service;
    private HttpMonitorRepository monitors;

    @BeforeEach
    void setUp() {
        systems = mock(MonitoredSystemRepository.class);
        environments = mock(EnvironmentRepository.class);
        keys = mock(IntegrationApiKeyRepository.class);
        monitors = mock(HttpMonitorRepository.class);
        when(systems.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(environments.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(keys.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        service = new InventoryService(systems, environments,
                mock(MonitoredServerRepository.class), mock(EnvironmentDeploymentRepository.class),
                keys, new SecureTokenService(), monitors);
    }

    @Test
    void archivingSystemRemovesActiveMonitorConfigurationButPreservesSystemRecord() {
        UUID organizationId = UUID.randomUUID();
        MonitoredSystem system = new MonitoredSystem(organizationId, "Orders", "orders", null,
                SystemCriticality.HIGH);
        when(systems.findByIdAndOrganizationId(system.getId(), organizationId)).thenReturn(Optional.of(system));

        service.archiveSystem(organizationId, system.getId());

        verify(monitors).deleteAllByOrganizationIdAndSystemId(organizationId, system.getId());
        assertThat(system.getStatus()).isEqualTo(SystemStatus.ARCHIVED);
    }

    @Test
    void creatingSystemAlsoCreatesEditableProductionEnvironment() {
        UUID organizationId = UUID.randomUUID();

        InventoryService.CreatedSystem created = service.createSystem(organizationId,
                new InventoryService.SystemInput("Orders API", "Orders-API", "Core orders",
                        SystemCriticality.HIGH, SystemKind.API, "Commerce", "https://git.example/orders",
                        "https://orders.example", "Java 21", Set.of("orders", "critical")),
                new InventoryService.EnvironmentInput("Production", EnvironmentType.PRODUCTION, true,
                        "https://orders.example", "sa-east-1", "America/Sao_Paulo",
                        new BigDecimal("99.90"), "Ambiente principal"));

        assertThat(created.system().getOrganizationId()).isEqualTo(organizationId);
        assertThat(created.system().getSlug()).isEqualTo("orders-api");
        assertThat(created.system().getKind()).isEqualTo(SystemKind.API);
        assertThat(created.system().getOwnerTeam()).isEqualTo("Commerce");
        assertThat(created.system().getTags()).containsExactlyInAnyOrder("orders", "critical");
        assertThat(created.production().getOrganizationId()).isEqualTo(organizationId);
        assertThat(created.production().getSystemId()).isEqualTo(created.system().getId());
        assertThat(created.production().getName()).isEqualTo("Production");
        assertThat(created.production().getType()).isEqualTo(EnvironmentType.PRODUCTION);
        assertThat(created.production().getBaseUrl()).isEqualTo("https://orders.example");
        assertThat(created.production().getExpectedAvailability()).isEqualByComparingTo("99.90");
        assertThat(created.production().isEnabled()).isTrue();
    }

    @Test
    void issuingKeyReturnsSecretOnceAndPersistsOnlyItsHash() {
        UUID organizationId = UUID.randomUUID();
        UUID environmentId = UUID.randomUUID();
        UUID actorId = UUID.randomUUID();
        Environment environment = new Environment(organizationId, UUID.randomUUID(),
                "Production", EnvironmentType.PRODUCTION);
        when(environments.findByIdAndOrganizationId(environmentId, organizationId))
                .thenReturn(Optional.of(environment));

        InventoryService.IssuedApiKey issued = service.issueKey(organizationId, environmentId,
                new InventoryService.ApiKeyInput("Production", "Enviar eventos de pedidos",
                        "Equipe Commerce", Set.of(ApiKeyScope.EVENTS_WRITE), null), actorId);

        assertThat(issued.secret()).startsWith("mon_");
        assertThat(issued.key().getTokenHash()).hasSize(64).isNotEqualTo(issued.secret());
        assertThat(issued.key().getKeyPrefix()).isEqualTo(issued.secret().substring(0, 16));
        assertThat(issued.key().getScopes()).containsExactly(ApiKeyScope.EVENTS_WRITE);
        assertThat(issued.key().getPurpose()).isEqualTo("Enviar eventos de pedidos");
        assertThat(issued.key().getResponsible()).isEqualTo("Equipe Commerce");
    }
}
