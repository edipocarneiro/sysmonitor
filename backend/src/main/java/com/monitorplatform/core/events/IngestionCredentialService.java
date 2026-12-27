package com.monitorplatform.core.events;

import com.monitorplatform.core.inventory.*;
import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.web.ApiException;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class IngestionCredentialService {
    private final IntegrationApiKeyRepository keys;
    private final EnvironmentRepository environments;
    private final MonitoredSystemRepository systems;
    private final SecureTokenService tokens;

    public IngestionCredentialService(IntegrationApiKeyRepository keys,
            EnvironmentRepository environments, MonitoredSystemRepository systems,
            SecureTokenService tokens) {
        this.keys = keys;
        this.environments = environments;
        this.systems = systems;
        this.tokens = tokens;
    }

    @Transactional(readOnly = true)
    public AuthorizedEnvironment authenticate(String bearerToken) {
        UUID organizationId = organizationId(bearerToken);
        IntegrationApiKey key = keys.findByOrganizationIdAndTokenHash(
                organizationId, tokens.hash(bearerToken)).orElseThrow(this::unauthorized);
        Instant now = Instant.now();
        if (key.getRevokedAt() != null || (key.getExpiresAt() != null && !key.getExpiresAt().isAfter(now))
                || !key.getScopes().contains(ApiKeyScope.EVENTS_WRITE)) {
            throw unauthorized();
        }
        Environment environment = environments.findByIdAndOrganizationId(
                key.getEnvironmentId(), organizationId).filter(Environment::isEnabled)
                .orElseThrow(this::unauthorized);
        MonitoredSystem system = systems.findByIdAndOrganizationId(environment.getSystemId(), organizationId)
                .filter(value -> value.getStatus() == SystemStatus.ACTIVE)
                .orElseThrow(this::unauthorized);
        return new AuthorizedEnvironment(key.getId(), organizationId, system.getId(), environment.getId());
    }

    @Transactional
    public void recordUse(AuthorizedEnvironment authorized, Instant usedAt) {
        keys.touchLastUsed(authorized.organizationId(), authorized.keyId(), usedAt,
                usedAt.minus(Duration.ofMinutes(5)));
    }

    private UUID organizationId(String token) {
        if (token == null || token.length() > 256 || !token.startsWith("mon_")) throw unauthorized();
        String[] parts = token.substring(4).split("\\.", -1);
        if (parts.length != 2 || parts[1].length() < 32) throw unauthorized();
        try {
            return UUID.fromString(parts[0]);
        } catch (IllegalArgumentException exception) {
            throw unauthorized();
        }
    }

    private ApiException unauthorized() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "ingestion_credential_invalid",
                "Credencial de ingestão inválida.");
    }

    public record AuthorizedEnvironment(UUID keyId, UUID organizationId,
            UUID systemId, UUID environmentId) {}
}
