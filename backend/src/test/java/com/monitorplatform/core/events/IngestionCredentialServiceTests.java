package com.monitorplatform.core.events;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.inventory.*;
import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.web.ApiException;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class IngestionCredentialServiceTests {
    private final IntegrationApiKeyRepository keys = mock(IntegrationApiKeyRepository.class);
    private final EnvironmentRepository environments = mock(EnvironmentRepository.class);
    private final MonitoredSystemRepository systems = mock(MonitoredSystemRepository.class);
    private final SecureTokenService tokens = new SecureTokenService();
    private final IngestionCredentialService service = new IngestionCredentialService(
            keys, environments, systems, tokens);

    @Test
    void extractsOrganizationBeforeTenantScopedHashLookup() {
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        String secret = "mon_" + organizationId + ".abcdefghijklmnopqrstuvwxyz123456";
        Environment environment = new Environment(organizationId, systemId, "Production", EnvironmentType.PRODUCTION);
        IntegrationApiKey key = new IntegrationApiKey(organizationId, environment.getId(), "Events",
                "mon_prefix", tokens.hash(secret), Set.of(ApiKeyScope.EVENTS_WRITE), null, UUID.randomUUID());
        MonitoredSystem system = new MonitoredSystem(organizationId, "Orders", "orders", null,
                SystemCriticality.HIGH);

        when(keys.findByOrganizationIdAndTokenHash(organizationId, tokens.hash(secret)))
                .thenReturn(Optional.of(key));
        when(environments.findByIdAndOrganizationId(environment.getId(), organizationId))
                .thenReturn(Optional.of(environment));
        when(systems.findByIdAndOrganizationId(systemId, organizationId)).thenReturn(Optional.of(system));

        assertThat(service.authenticate(secret).organizationId()).isEqualTo(organizationId);
        verify(keys).findByOrganizationIdAndTokenHash(organizationId, tokens.hash(secret));
    }

    @Test
    void rejectsLegacyUnscopedTokenWithoutRepositoryLookup() {
        assertThatThrownBy(() -> service.authenticate("mon_legacy-secret"))
                .isInstanceOfSatisfying(ApiException.class,
                        exception -> assertThat(exception.getCode()).isEqualTo("ingestion_credential_invalid"));
        verifyNoInteractions(keys, environments, systems);
    }
}
