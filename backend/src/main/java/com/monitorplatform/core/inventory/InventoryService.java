package com.monitorplatform.core.inventory;

import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.monitoring.HttpMonitorRepository;
import com.monitorplatform.core.web.ApiException;
import java.time.Instant;
import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class InventoryService {
    private final MonitoredSystemRepository systems;
    private final EnvironmentRepository environments;
    private final MonitoredServerRepository servers;
    private final EnvironmentDeploymentRepository deployments;
    private final IntegrationApiKeyRepository keys;
    private final SecureTokenService tokens;
    private final HttpMonitorRepository monitors;

    public InventoryService(MonitoredSystemRepository systems, EnvironmentRepository environments,
            MonitoredServerRepository servers, EnvironmentDeploymentRepository deployments,
            IntegrationApiKeyRepository keys, SecureTokenService tokens, HttpMonitorRepository monitors) {
        this.systems = systems;
        this.environments = environments;
        this.servers = servers;
        this.deployments = deployments;
        this.keys = keys;
        this.tokens = tokens;
        this.monitors = monitors;
    }

    @Transactional
    public CreatedSystem createSystem(UUID organizationId, String name, String slug,
            String description, SystemCriticality criticality) {
        return createSystem(organizationId,
                new SystemInput(name, slug, description, criticality, SystemKind.SERVICE,
                        null, null, null, null, Set.of()),
                new EnvironmentInput("Production", EnvironmentType.PRODUCTION, true,
                        null, null, null, null, null));
    }

    @Transactional
    public CreatedSystem createSystem(UUID organizationId, SystemInput input,
            EnvironmentInput productionInput) {
        String normalizedSlug = MonitoredSystem.normalizeSlug(input.slug());
        if (systems.existsByOrganizationIdAndSlug(organizationId, normalizedSlug)) {
            throw conflict("system_slug_exists", "Já existe um sistema com este slug.");
        }
        MonitoredSystem system = systems.save(new MonitoredSystem(organizationId, input.name(),
                normalizedSlug, input.description(), input.criticality(), input.kind(),
                input.ownerTeam(), input.repositoryUrl(), input.serviceUrl(), input.runtime(), input.tags()));
        EnvironmentInput productionSpec = productionInput == null
                ? new EnvironmentInput("Production", EnvironmentType.PRODUCTION, true,
                        null, null, null, null, null)
                : productionInput;
        Environment production = environments.save(new Environment(organizationId, system.getId(),
                productionSpec.name(), EnvironmentType.PRODUCTION, productionSpec.baseUrl(), productionSpec.region(),
                productionSpec.timezone(), productionSpec.expectedAvailability(), productionSpec.notes()));
        return new CreatedSystem(system, production);
    }

    @Transactional
    public MonitoredSystem updateSystem(UUID organizationId, UUID systemId, String name,
            String description, SystemCriticality criticality) {
        MonitoredSystem current = requireSystem(organizationId, systemId);
        return updateSystem(organizationId, systemId,
                new SystemInput(name, current.getSlug(), description, criticality, current.getKind(),
                        current.getOwnerTeam(), current.getRepositoryUrl(), current.getServiceUrl(),
                        current.getRuntime(), current.getTags()));
    }

    @Transactional
    public MonitoredSystem updateSystem(UUID organizationId, UUID systemId, SystemInput input) {
        MonitoredSystem system = requireSystem(organizationId, systemId);
        if (system.getStatus() == SystemStatus.ARCHIVED) {
            throw conflict("system_archived", "O sistema arquivado não pode ser alterado.");
        }
        system.update(input.name(), input.description(), input.criticality(), input.kind(),
                input.ownerTeam(), input.repositoryUrl(), input.serviceUrl(), input.runtime(), input.tags());
        return systems.save(system);
    }

    @Transactional
    public MonitoredSystem archiveSystem(UUID organizationId, UUID systemId) {
        MonitoredSystem system = requireSystem(organizationId, systemId);
        monitors.deleteAllByOrganizationIdAndSystemId(organizationId, systemId);
        system.archive();
        return systems.save(system);
    }

    @Transactional
    public Environment createEnvironment(UUID organizationId, UUID systemId, String name, EnvironmentType type) {
        return createEnvironment(organizationId, systemId,
                new EnvironmentInput(name, type, true, null, null, null, null, null));
    }

    @Transactional
    public Environment createEnvironment(UUID organizationId, UUID systemId, EnvironmentInput input) {
        MonitoredSystem system = requireSystem(organizationId, systemId);
        if (system.getStatus() == SystemStatus.ARCHIVED) {
            throw conflict("system_archived", "O sistema arquivado não aceita novos ambientes.");
        }
        return environments.save(new Environment(organizationId, systemId, input.name(), input.type(),
                input.baseUrl(), input.region(), input.timezone(), input.expectedAvailability(), input.notes()));
    }

    @Transactional
    public Environment updateEnvironment(UUID organizationId, UUID systemId, UUID environmentId,
            String name, EnvironmentType type, boolean enabled) {
        return updateEnvironment(organizationId, systemId, environmentId,
                new EnvironmentInput(name, type, enabled, null, null, null, null, null));
    }

    @Transactional
    public Environment updateEnvironment(UUID organizationId, UUID systemId, UUID environmentId,
            EnvironmentInput input) {
        requireSystem(organizationId, systemId);
        Environment environment = environments.findByIdAndOrganizationIdAndSystemId(
                environmentId, organizationId, systemId).orElseThrow(this::environmentNotFound);
        environment.update(input.name(), input.type(), input.enabled(), input.baseUrl(), input.region(),
                input.timezone(), input.expectedAvailability(), input.notes());
        return environments.save(environment);
    }

    @Transactional
    public MonitoredServer createServer(UUID organizationId, String name, String hostname,
            String operatingSystem, String ipAddress) {
        return createServer(organizationId, new ServerInput(name, hostname, operatingSystem, null,
                ipAddress, ServerType.OTHER, null, null, null, null, Set.of(),
                ServerMonitoringMethod.MANUAL, ServerStatus.ACTIVE));
    }

    @Transactional
    public MonitoredServer createServer(UUID organizationId, ServerInput input) {
        return servers.save(new MonitoredServer(organizationId, input.name(), input.hostname(),
                input.operatingSystem(), input.operatingSystemVersion(), input.ipAddress(),
                input.serverType(), input.provider(), input.region(), input.timezone(), input.purpose(),
                input.tags(), input.monitoringMethod()));
    }

    @Transactional
    public MonitoredServer updateServer(UUID organizationId, UUID serverId, String name,
            String hostname, String operatingSystem, String ipAddress, ServerStatus status) {
        MonitoredServer current = requireServer(organizationId, serverId);
        return updateServer(organizationId, serverId, new ServerInput(name, hostname, operatingSystem,
                current.getOperatingSystemVersion(), ipAddress, current.getServerType(), current.getProvider(),
                current.getRegion(), current.getTimezone(), current.getPurpose(), current.getTags(),
                current.getMonitoringMethod(), status));
    }

    @Transactional
    public MonitoredServer updateServer(UUID organizationId, UUID serverId, ServerInput input) {
        MonitoredServer server = requireServer(organizationId, serverId);
        server.update(input.name(), input.hostname(), input.operatingSystem(), input.operatingSystemVersion(),
                input.ipAddress(), input.serverType(), input.provider(), input.region(), input.timezone(),
                input.purpose(), input.tags(), input.monitoringMethod(), input.status());
        return servers.save(server);
    }

    @Transactional
    public MonitoredServer archiveServer(UUID organizationId, UUID serverId) {
        MonitoredServer server = requireServer(organizationId, serverId);
        if (deployments.existsByOrganizationIdAndServerId(organizationId, serverId)) {
            throw conflict("server_has_deployments", "Remova os vínculos de ambientes antes de arquivar o servidor.");
        }
        server.archive();
        return servers.save(server);
    }

    @Transactional
    public EnvironmentDeployment deploy(UUID organizationId, UUID environmentId,
            UUID serverId, boolean primary) {
        return deploy(organizationId, environmentId,
                new DeploymentInput(serverId, primary, null, null, null, null, null, null));
    }

    @Transactional
    public EnvironmentDeployment deploy(UUID organizationId, UUID environmentId, DeploymentInput input) {
        Environment environment = environments.findByIdAndOrganizationId(environmentId, organizationId)
                .orElseThrow(this::environmentNotFound);
        if (!environment.isEnabled()) {
            throw conflict("environment_disabled", "O ambiente desabilitado não aceita deployments.");
        }
        MonitoredServer server = requireServer(organizationId, input.serverId());
        if (server.getStatus() != ServerStatus.ACTIVE) {
            throw conflict("server_unavailable", "O servidor precisa estar ativo.");
        }
        EnvironmentDeployment deployment = deployments
                .findByOrganizationIdAndEnvironmentIdAndServerId(organizationId, environmentId, input.serverId())
                .orElseGet(() -> new EnvironmentDeployment(organizationId, environmentId, input.serverId(),
                        input.primary(), input.port(), input.protocol(), input.processName(), input.contextPath(),
                        input.healthPath(), input.notes()));
        if (input.primary()) {
            deployments.findAllByOrganizationIdAndEnvironmentId(organizationId, environmentId).stream()
                    .filter(existing -> !existing.getId().equals(deployment.getId()))
                    .forEach(existing -> existing.setPrimary(false));
        }
        deployment.update(input.primary(), input.port(), input.protocol(), input.processName(),
                input.contextPath(), input.healthPath(), input.notes());
        return deployments.save(deployment);
    }

    @Transactional
    public void removeDeployment(UUID organizationId, UUID deploymentId) {
        EnvironmentDeployment deployment = deployments.findByIdAndOrganizationId(deploymentId, organizationId)
                .orElseThrow(() -> notFound("deployment_not_found", "Deployment não encontrado."));
        deployments.delete(deployment);
    }

    @Transactional
    public IssuedApiKey issueKey(UUID organizationId, UUID environmentId, String name,
            Set<ApiKeyScope> scopes, Instant expiresAt, UUID createdBy) {
        return issueKey(organizationId, environmentId,
                new ApiKeyInput(name, null, null, scopes, expiresAt), createdBy);
    }

    @Transactional
    public IssuedApiKey issueKey(UUID organizationId, UUID environmentId, ApiKeyInput input,
            UUID createdBy) {
        requireEnabledEnvironment(organizationId, environmentId);
        String secret = generateSecret(organizationId);
        IntegrationApiKey key = keys.save(new IntegrationApiKey(organizationId, environmentId,
                input.name(), input.purpose(), input.responsible(), prefix(secret), tokens.hash(secret),
                input.scopes(), input.expiresAt(), createdBy));
        return new IssuedApiKey(key, secret);
    }

    @Transactional
    public IssuedApiKey regenerateKey(UUID organizationId, UUID environmentId, UUID keyId) {
        requireEnabledEnvironment(organizationId, environmentId);
        IntegrationApiKey key = requireKey(organizationId, environmentId, keyId);
        if (key.getRevokedAt() != null) {
            throw conflict("api_key_revoked", "A chave revogada não pode ser regenerada.");
        }
        String secret = generateSecret(organizationId);
        key.rotate(prefix(secret), tokens.hash(secret));
        return new IssuedApiKey(keys.save(key), secret);
    }

    @Transactional
    public IntegrationApiKey revokeKey(UUID organizationId, UUID environmentId, UUID keyId) {
        IntegrationApiKey key = requireKey(organizationId, environmentId, keyId);
        key.revoke();
        return keys.save(key);
    }

    @Transactional(readOnly = true)
    public MonitoredSystem requireSystem(UUID organizationId, UUID systemId) {
        return systems.findByIdAndOrganizationId(systemId, organizationId)
                .orElseThrow(() -> notFound("system_not_found", "Sistema não encontrado."));
    }
    @Transactional(readOnly = true)
    public MonitoredServer requireServer(UUID organizationId, UUID serverId) {
        return servers.findByIdAndOrganizationId(serverId, organizationId)
                .orElseThrow(() -> notFound("server_not_found", "Servidor não encontrado."));
    }
    private Environment requireEnabledEnvironment(UUID organizationId, UUID environmentId) {
        Environment environment = environments.findByIdAndOrganizationId(environmentId, organizationId)
                .orElseThrow(this::environmentNotFound);
        if (!environment.isEnabled()) {
            throw conflict("environment_disabled", "O ambiente está desabilitado.");
        }
        return environment;
    }
    private IntegrationApiKey requireKey(UUID organizationId, UUID environmentId, UUID keyId) {
        return keys.findByIdAndOrganizationIdAndEnvironmentId(keyId, organizationId, environmentId)
                .orElseThrow(() -> notFound("api_key_not_found", "Chave não encontrada."));
    }
    private String generateSecret(UUID organizationId) {
        return "mon_" + organizationId + "." + tokens.generate();
    }
    private String prefix(String secret) { return secret.substring(0, Math.min(16, secret.length())); }
    private ApiException environmentNotFound() {
        return notFound("environment_not_found", "Ambiente não encontrado.");
    }
    private ApiException notFound(String code, String message) {
        return new ApiException(HttpStatus.NOT_FOUND, code, message);
    }
    private ApiException conflict(String code, String message) {
        return new ApiException(HttpStatus.CONFLICT, code, message);
    }
    public record CreatedSystem(MonitoredSystem system, Environment production) {}
    public record IssuedApiKey(IntegrationApiKey key, String secret) {}
    public record SystemInput(String name, String slug, String description,
            SystemCriticality criticality, SystemKind kind, String ownerTeam,
            String repositoryUrl, String serviceUrl, String runtime, Set<String> tags) {}
    public record EnvironmentInput(String name, EnvironmentType type, boolean enabled,
            String baseUrl, String region, String timezone, BigDecimal expectedAvailability,
            String notes) {}
    public record ServerInput(String name, String hostname, String operatingSystem,
            String operatingSystemVersion, String ipAddress, ServerType serverType,
            String provider, String region, String timezone, String purpose, Set<String> tags,
            ServerMonitoringMethod monitoringMethod, ServerStatus status) {}
    public record DeploymentInput(UUID serverId, boolean primary, Integer port,
            DeploymentProtocol protocol, String processName, String contextPath,
            String healthPath, String notes) {}
    public record ApiKeyInput(String name, String purpose, String responsible,
            Set<ApiKeyScope> scopes, Instant expiresAt) {}
}
