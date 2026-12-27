package com.monitorplatform.core.web;

import com.monitorplatform.core.inventory.*;
import com.monitorplatform.core.monitoring.HttpMonitorRepository;
import com.monitorplatform.core.security.AuditService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.TenantAccessService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.net.URI;
import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orgs/{slug}")
public class InventoryController {
    private static final String HTTP_URL_PATTERN = "^$|(?i:https?://\\S+)$";
    private final TenantAccessService access;
    private final HttpMonitorRepository monitors;
    private final InventoryService inventory;
    private final MonitoredSystemRepository systems;
    private final EnvironmentRepository environments;
    private final MonitoredServerRepository servers;
    private final EnvironmentDeploymentRepository deployments;
    private final IntegrationApiKeyRepository keys;
    private final AuditService audit;
    private final AgentTelemetryService telemetry;

    public InventoryController(TenantAccessService access, InventoryService inventory,
            MonitoredSystemRepository systems, EnvironmentRepository environments,
            MonitoredServerRepository servers, EnvironmentDeploymentRepository deployments,
            IntegrationApiKeyRepository keys, AuditService audit, AgentTelemetryService telemetry,
            HttpMonitorRepository monitors) {
        this.monitors = monitors;
        this.access = access;
        this.inventory = inventory;
        this.systems = systems;
        this.environments = environments;
        this.servers = servers;
        this.deployments = deployments;
        this.keys = keys;
        this.audit = audit;
        this.telemetry = telemetry;
    }

    @GetMapping("/inventory-summary")
    InventorySummary summary(@PathVariable String slug, Authentication authentication,
            HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.VIEWER);
        return new InventorySummary(
                systems.countByOrganizationIdAndStatus(organizationId, SystemStatus.ACTIVE),
                environments.countByOrganizationIdAndEnabled(organizationId, true),
                servers.countByOrganizationIdAndStatusNot(organizationId, ServerStatus.ARCHIVED));
    }

    @GetMapping("/systems")
    PageResponse<SystemView> systems(@PathVariable String slug,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(defaultValue = "") @Size(max = 160) String q,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.VIEWER);
        PageRequest pageable = PageRequest.of(page, size, Sort.by("name").ascending());
        Page<MonitoredSystem> result = q.isBlank()
                ? systems.findAllByOrganizationIdAndStatus(organizationId, SystemStatus.ACTIVE, pageable)
                : systems.search(organizationId, SystemStatus.ACTIVE, q.trim(), pageable);
        List<UUID> ids = result.getContent().stream().map(MonitoredSystem::getId).toList();
        List<Environment> pageEnvironments = ids.isEmpty() ? List.of()
                : environments.findAllByOrganizationIdAndSystemIdInOrderByCreatedAtAsc(organizationId, ids);
        Map<UUID, List<Environment>> bySystem = pageEnvironments.stream()
                .collect(Collectors.groupingBy(Environment::getSystemId));
        Map<UUID, UUID> systemByEnvironment = pageEnvironments.stream()
                .collect(Collectors.toMap(Environment::getId, Environment::getSystemId));
        Map<UUID, List<Integer>> portsBySystem = pageEnvironments.isEmpty() ? Map.of()
                : deployments.findAllByOrganizationIdAndEnvironmentIdIn(organizationId,
                                pageEnvironments.stream().map(Environment::getId).toList()).stream()
                        .filter(deployment -> deployment.getPort() != null)
                        .collect(Collectors.groupingBy(
                                deployment -> systemByEnvironment.get(deployment.getEnvironmentId()),
                                Collectors.collectingAndThen(
                                        Collectors.mapping(EnvironmentDeployment::getPort, Collectors.toSet()),
                                        ports -> ports.stream().sorted().toList())));
        Map<UUID, HttpReading> readings = ids.isEmpty() ? Map.of() : monitors.readingsForSystems(organizationId, ids)
                .stream().collect(Collectors.toMap(HttpMonitorRepository.SystemReading::getSystemId, HttpReading::from));
        Map<UUID, SourceCounts> sources = ids.isEmpty() ? Map.of() : monitors.additionalSources(organizationId, ids)
                .stream().collect(Collectors.toMap(HttpMonitorRepository.AdditionalSources::getSystemId,
                        row -> new SourceCounts(row.getTcp(), row.getHeartbeats())));
        return PageResponse.from(result.map(system -> SystemView.from(system,
                bySystem.getOrDefault(system.getId(), List.of()),
                portsBySystem.getOrDefault(system.getId(), List.of()), readings.get(system.getId()),
                sources.getOrDefault(system.getId(), new SourceCounts(0, 0)))));
    }

    @PostMapping("/systems")
    @ResponseStatus(HttpStatus.CREATED)
    SystemView createSystem(@PathVariable String slug, @Valid @RequestBody CreateSystemRequest body,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        InventoryService.CreatedSystem created = inventory.createSystem(
                organizationId, body.toInput(), body.productionInput());
        audit.record(principal.id(), organizationId, "SYSTEM_CREATED", "SYSTEM",
                created.system().getId().toString(), request);
        return SystemView.from(created.system(), List.of(created.production()), List.of());
    }

    @GetMapping("/systems/{systemId}")
    SystemView system(@PathVariable String slug, @PathVariable UUID systemId,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.VIEWER);
        MonitoredSystem system = inventory.requireSystem(organizationId, systemId);
        return systemView(organizationId, system,
                environments.findAllByOrganizationIdAndSystemIdOrderByCreatedAtAsc(organizationId, systemId));
    }

    @PutMapping("/systems/{systemId}")
    SystemView updateSystem(@PathVariable String slug, @PathVariable UUID systemId,
            @Valid @RequestBody UpdateSystemRequest body, Authentication authentication,
            HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        MonitoredSystem system = inventory.updateSystem(organizationId, systemId, body.toInput());
        audit.record(principal.id(), organizationId, "SYSTEM_UPDATED", "SYSTEM", systemId.toString(), request);
        return systemView(organizationId, system,
                environments.findAllByOrganizationIdAndSystemIdOrderByCreatedAtAsc(organizationId, systemId));
    }

    private SystemView systemView(UUID organizationId, MonitoredSystem system,
            List<Environment> systemEnvironments) {
        List<UUID> environmentIds = systemEnvironments.stream().map(Environment::getId).toList();
        List<Integer> servicePorts = environmentIds.isEmpty() ? List.of()
                : deployments.findAllByOrganizationIdAndEnvironmentIdIn(organizationId, environmentIds).stream()
                        .map(EnvironmentDeployment::getPort)
                        .filter(Objects::nonNull)
                        .distinct()
                        .sorted()
                        .toList();
        return SystemView.from(system, systemEnvironments, servicePorts);
    }

    @DeleteMapping("/systems/{systemId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archiveSystem(@PathVariable String slug, @PathVariable UUID systemId,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.ADMIN);
        inventory.archiveSystem(organizationId, systemId);
        audit.record(principal.id(), organizationId, "SYSTEM_ARCHIVED", "SYSTEM", systemId.toString(), request);
    }

    @PostMapping("/systems/{systemId}/environments")
    @ResponseStatus(HttpStatus.CREATED)
    EnvironmentView createEnvironment(@PathVariable String slug, @PathVariable UUID systemId,
            @Valid @RequestBody CreateEnvironmentRequest body, Authentication authentication,
            HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        Environment environment = inventory.createEnvironment(organizationId, systemId, body.toInput());
        audit.record(principal.id(), organizationId, "ENVIRONMENT_CREATED", "ENVIRONMENT",
                environment.getId().toString(), request);
        return EnvironmentView.from(environment);
    }

    @PutMapping("/systems/{systemId}/environments/{environmentId}")
    EnvironmentView updateEnvironment(@PathVariable String slug, @PathVariable UUID systemId,
            @PathVariable UUID environmentId, @Valid @RequestBody EnvironmentRequest body,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        Environment environment = inventory.updateEnvironment(organizationId, systemId, environmentId,
                body.toInput());
        audit.record(principal.id(), organizationId, "ENVIRONMENT_UPDATED", "ENVIRONMENT",
                environmentId.toString(), request);
        return EnvironmentView.from(environment);
    }

    public enum CollectionState { ALL, CURRENT, STALE, MISSING, DISABLED, MANUAL }
    public enum ResourceOrder { NAME, CPU, MEMORY, DISK }

    @GetMapping("/servers")
    PageResponse<ServerView> servers(@PathVariable String slug,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(defaultValue = "") @Size(max = 160) String q,
            @RequestParam(defaultValue = "ALL") CollectionState collection,
            @RequestParam(defaultValue = "NAME") ResourceOrder order,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.VIEWER);
        var result = servers.search(organizationId, q.trim(), collection.name(), order.name(),
                PageRequest.of(page, size));
        return PageResponse.from(result.map(ServerView::from));
    }

    @PostMapping("/servers")
    @ResponseStatus(HttpStatus.CREATED)
    ServerView createServer(@PathVariable String slug, @Valid @RequestBody ServerRequest body,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        MonitoredServer server = inventory.createServer(organizationId, body.toInput());
        audit.record(principal.id(), organizationId, "SERVER_CREATED", "SERVER",
                server.getId().toString(), request);
        return ServerView.from(server);
    }

    @PutMapping("/servers/{serverId}")
    ServerView updateServer(@PathVariable String slug, @PathVariable UUID serverId,
            @Valid @RequestBody ServerRequest body, Authentication authentication,
            HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        MonitoredServer server = inventory.updateServer(organizationId, serverId, body.toInput());
        audit.record(principal.id(), organizationId, "SERVER_UPDATED", "SERVER", serverId.toString(), request);
        return ServerView.from(server);
    }

    @GetMapping("/servers/{serverId}")
    ServerView server(@PathVariable String slug, @PathVariable UUID serverId,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.VIEWER);
        return ServerView.from(inventory.requireServer(organizationId, serverId));
    }

    @PostMapping("/servers/{serverId}/agent/credential")
    @ResponseStatus(HttpStatus.CREATED)
    IssuedAgentCredentialView issueAgentCredential(@PathVariable String slug,
            @PathVariable UUID serverId, Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.ADMIN);
        AgentTelemetryService.IssuedAgentCredential issued = telemetry.issueCredential(organizationId, serverId);
        audit.record(principal.id(), organizationId, "SERVER_AGENT_CREDENTIAL_ISSUED", "SERVER",
                serverId.toString(), request);
        return IssuedAgentCredentialView.from(issued);
    }

    @PostMapping("/servers/{serverId}/telemetry/refresh")
    ServerView requestTelemetryRefresh(@PathVariable String slug, @PathVariable UUID serverId,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        MonitoredServer server = telemetry.requestRefresh(organizationId, serverId);
        audit.record(principal.id(), organizationId, "SERVER_TELEMETRY_REFRESH_REQUESTED", "SERVER",
                serverId.toString(), request);
        return ServerView.from(server);
    }

    @DeleteMapping("/servers/{serverId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archiveServer(@PathVariable String slug, @PathVariable UUID serverId,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.ADMIN);
        inventory.archiveServer(organizationId, serverId);
        audit.record(principal.id(), organizationId, "SERVER_ARCHIVED", "SERVER", serverId.toString(), request);
    }

    @GetMapping("/environments/{environmentId}/deployments")
    List<DeploymentView> deployments(@PathVariable String slug, @PathVariable UUID environmentId,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.VIEWER);
        environments.findByIdAndOrganizationId(environmentId, organizationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "environment_not_found",
                        "Environment not found."));
        List<EnvironmentDeployment> values = deployments
                .findAllByOrganizationIdAndEnvironmentId(organizationId, environmentId);
        Map<UUID, MonitoredServer> byId = servers.findAllByOrganizationIdAndIdIn(organizationId,
                values.stream().map(EnvironmentDeployment::getServerId).toList()).stream()
                .collect(Collectors.toMap(MonitoredServer::getId, Function.identity()));
        return values.stream().map(value -> DeploymentView.from(value, byId.get(value.getServerId()))).toList();
    }

    @PostMapping("/environments/{environmentId}/deployments")
    @ResponseStatus(HttpStatus.CREATED)
    DeploymentView deploy(@PathVariable String slug, @PathVariable UUID environmentId,
            @Valid @RequestBody DeploymentRequest body, Authentication authentication,
            HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        EnvironmentDeployment deployment = inventory.deploy(organizationId, environmentId, body.toInput());
        MonitoredServer server = inventory.requireServer(organizationId, body.serverId());
        audit.record(principal.id(), organizationId, "ENVIRONMENT_DEPLOYED", "DEPLOYMENT",
                deployment.getId().toString(), request);
        return DeploymentView.from(deployment, server);
    }

    @DeleteMapping("/deployments/{deploymentId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void removeDeployment(@PathVariable String slug, @PathVariable UUID deploymentId,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        inventory.removeDeployment(organizationId, deploymentId);
        audit.record(principal.id(), organizationId, "DEPLOYMENT_REMOVED", "DEPLOYMENT",
                deploymentId.toString(), request);
    }

    @GetMapping("/environments/{environmentId}/keys")
    PageResponse<ApiKeyView> keys(@PathVariable String slug, @PathVariable UUID environmentId,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.ADMIN);
        environments.findByIdAndOrganizationId(environmentId, organizationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "environment_not_found",
                        "Environment not found."));
        return PageResponse.from(keys.findAllByOrganizationIdAndEnvironmentId(organizationId, environmentId,
                PageRequest.of(page, size, Sort.by("createdAt").descending())).map(ApiKeyView::from));
    }

    @PostMapping("/environments/{environmentId}/keys")
    @ResponseStatus(HttpStatus.CREATED)
    IssuedApiKeyView issueKey(@PathVariable String slug, @PathVariable UUID environmentId,
            @Valid @RequestBody ApiKeyRequest body, Authentication authentication,
            HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.ADMIN);
        InventoryService.IssuedApiKey issued = inventory.issueKey(organizationId, environmentId,
                body.toInput(), principal.id());
        audit.record(principal.id(), organizationId, "API_KEY_CREATED", "API_KEY",
                issued.key().getId().toString(), request);
        return IssuedApiKeyView.from(issued);
    }

    @PostMapping("/environments/{environmentId}/keys/{keyId}/regenerate")
    IssuedApiKeyView regenerateKey(@PathVariable String slug, @PathVariable UUID environmentId,
            @PathVariable UUID keyId, Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.ADMIN);
        InventoryService.IssuedApiKey issued = inventory.regenerateKey(organizationId, environmentId, keyId);
        audit.record(principal.id(), organizationId, "API_KEY_REGENERATED", "API_KEY", keyId.toString(), request);
        return IssuedApiKeyView.from(issued);
    }

    @DeleteMapping("/environments/{environmentId}/keys/{keyId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revokeKey(@PathVariable String slug, @PathVariable UUID environmentId, @PathVariable UUID keyId,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.ADMIN);
        inventory.revokeKey(organizationId, environmentId, keyId);
        audit.record(principal.id(), organizationId, "API_KEY_REVOKED", "API_KEY", keyId.toString(), request);
    }

    private UUID tenant(String slug, Authentication authentication, HttpServletRequest request,
            MembershipRole role) {
        return access.require(slug, principal(authentication), request.getSession(), role).organization().getId();
    }
    private AuthenticatedUser principal(Authentication authentication) {
        return (AuthenticatedUser) authentication.getPrincipal();
    }

    public record InventorySummary(long systems, long environments, long servers) {}
    public record CreateSystemRequest(
            @NotBlank @Size(max = 160) String name,
            @NotBlank @Size(max = 80) @Pattern(regexp = "[a-z0-9]+(?:-[a-z0-9]+)*") String slug,
            @Size(max = 1000) String description,
            @NotNull SystemCriticality criticality,
            SystemKind kind,
            @Size(max = 160) String ownerTeam,
            @Size(max = 500) @Pattern(regexp = HTTP_URL_PATTERN,
                    message = "should use http:// or https://www.") String repositoryUrl,
            @Size(max = 500) @Pattern(regexp = HTTP_URL_PATTERN,
                    message = "should use http:// or https://www.") String serviceUrl,
            @Size(max = 160) String runtime,
            @Size(max = 20) Set<@NotBlank @Size(max = 40) String> tags,
            @Valid ProductionEnvironmentRequest productionEnvironment) {
        public CreateSystemRequest {
            if (kind == null) kind = SystemKind.SERVICE;
            if (tags == null) tags = Set.of();
        }
        InventoryService.SystemInput toInput() {
            return new InventoryService.SystemInput(name, slug, description, criticality, kind,
                    ownerTeam, repositoryUrl, serviceUrl, runtime, tags);
        }
        InventoryService.EnvironmentInput productionInput() {
            return productionEnvironment == null ? null : productionEnvironment.toInput();
        }
    }
    public record UpdateSystemRequest(@NotBlank @Size(max = 160) String name,
            @Size(max = 1000) String description, @NotNull SystemCriticality criticality,
            SystemKind kind, @Size(max = 160) String ownerTeam,
            @Size(max = 500) @Pattern(regexp = HTTP_URL_PATTERN,
                    message = "should use http:// or https://www.") String repositoryUrl,
            @Size(max = 500) @Pattern(regexp = HTTP_URL_PATTERN,
                    message = "should use http:// or https://www.") String serviceUrl,
            @Size(max = 160) String runtime,
            @Size(max = 20) Set<@NotBlank @Size(max = 40) String> tags) {
        public UpdateSystemRequest {
            if (kind == null) kind = SystemKind.SERVICE;
            if (tags == null) tags = Set.of();
        }
        InventoryService.SystemInput toInput() {
            return new InventoryService.SystemInput(name, null, description, criticality, kind,
                    ownerTeam, repositoryUrl, serviceUrl, runtime, tags);
        }
    }
    public record CreateEnvironmentRequest(@NotBlank @Size(max = 120) String name,
            @NotNull EnvironmentType type,
            @Size(max = 500) @Pattern(regexp = HTTP_URL_PATTERN,
                    message = "should use http:// or https://www.") String baseUrl,
            @Size(max = 120) String region, @Size(max = 80) String timezone,
            @DecimalMin("0.00") @DecimalMax("100.00") java.math.BigDecimal expectedAvailability,
            @Size(max = 1000) String notes) {
        InventoryService.EnvironmentInput toInput() {
            return new InventoryService.EnvironmentInput(name, type, true, baseUrl, region,
                    timezone, expectedAvailability, notes);
        }
    }
    public record EnvironmentRequest(@NotBlank @Size(max = 120) String name,
            @NotNull EnvironmentType type, @NotNull Boolean enabled,
            @Size(max = 500) @Pattern(regexp = HTTP_URL_PATTERN,
                    message = "should use http:// or https://www.") String baseUrl,
            @Size(max = 120) String region,
            @Size(max = 80) String timezone,
            @DecimalMin("0.00") @DecimalMax("100.00") java.math.BigDecimal expectedAvailability,
            @Size(max = 1000) String notes) {
        InventoryService.EnvironmentInput toInput() {
            return new InventoryService.EnvironmentInput(name, type, enabled, baseUrl, region,
                    timezone, expectedAvailability, notes);
        }
    }
    public record ProductionEnvironmentRequest(@Size(max = 120) String name,
            @Size(max = 500) @Pattern(regexp = HTTP_URL_PATTERN,
                    message = "should use http:// or https://www.") String baseUrl,
            @Size(max = 120) String region,
            @Size(max = 80) String timezone,
            @DecimalMin("0.00") @DecimalMax("100.00") java.math.BigDecimal expectedAvailability,
            @Size(max = 1000) String notes) {
        InventoryService.EnvironmentInput toInput() {
            return new InventoryService.EnvironmentInput(
                    name == null || name.isBlank() ? "Production" : name,
                    EnvironmentType.PRODUCTION, true, baseUrl, region, timezone,
                    expectedAvailability, notes);
        }
    }
    public record ServerRequest(@NotBlank @Size(max = 160) String name,
            @Size(max = 255) @Pattern(regexp = "^$|[A-Za-z0-9][A-Za-z0-9._-]*") String hostname,
            @Size(max = 160) String operatingSystem,
            @Size(max = 80) String operatingSystemVersion,
            @Size(max = 64) @Pattern(regexp = "^$|[0-9A-Fa-f:.]{2,64}") String ipAddress,
            ServerType serverType, @Size(max = 120) String provider,
            @Size(max = 120) String region, @Size(max = 80) String timezone,
            @Size(max = 500) String purpose,
            @Size(max = 20) Set<@NotBlank @Size(max = 40) String> tags,
            ServerMonitoringMethod monitoringMethod, ServerStatus status) {
        public ServerRequest {
            if (serverType == null) serverType = ServerType.OTHER;
            if (tags == null) tags = Set.of();
            if (monitoringMethod == null) monitoringMethod = ServerMonitoringMethod.MANUAL;
            if (status == null) status = ServerStatus.ACTIVE;
        }
        InventoryService.ServerInput toInput() {
            return new InventoryService.ServerInput(name, hostname, operatingSystem,
                    operatingSystemVersion, ipAddress, serverType, provider, region, timezone,
                    purpose, tags, monitoringMethod, status);
        }
    }
    public record DeploymentRequest(@NotNull UUID serverId, boolean primary,
            @Min(1) @Max(65535) Integer port, DeploymentProtocol protocol,
            @Size(max = 160) String processName, @Size(max = 255) String contextPath,
            @Size(max = 500) String healthPath, @Size(max = 1000) String notes) {
        InventoryService.DeploymentInput toInput() {
            return new InventoryService.DeploymentInput(serverId, primary, port, protocol,
                    processName, contextPath, healthPath, notes);
        }
    }
    public record ApiKeyRequest(@NotBlank @Size(max = 120) String name,
            @Size(max = 500) String purpose, @Size(max = 160) String responsible,
            @NotEmpty Set<@NotNull ApiKeyScope> scopes, @Future Instant expiresAt) {
        InventoryService.ApiKeyInput toInput() {
            return new InventoryService.ApiKeyInput(name, purpose, responsible, scopes, expiresAt);
        }
    }

    public record SourceCounts(long tcp, long heartbeats) {}
    public record HttpReading(long count, String state, Instant checkedAt, Integer latencyMs) {
        static HttpReading from(HttpMonitorRepository.SystemReading row) {
            return new HttpReading(row.getMonitorCount(), row.getState(), row.getCheckedAt(), row.getLatencyMs());
        }
    }

    public record SystemView(UUID id, String name, String slug, String description,
            SystemCriticality criticality, SystemKind kind, String ownerTeam,
            String repositoryUrl, String serviceUrl, List<Integer> servicePorts,
            String runtime, Set<String> tags,
            SystemStatus status, Instant createdAt,
            Instant updatedAt, List<EnvironmentView> environments, HttpReading httpReading, SourceCounts additionalSources) {
        static SystemView from(MonitoredSystem value, List<Environment> environments,
                List<Integer> deploymentPorts) {
            return from(value, environments, deploymentPorts, null, null);
        }

        static SystemView from(MonitoredSystem value, List<Environment> environments,
                List<Integer> deploymentPorts, HttpReading httpReading, SourceCounts additionalSources) {
            return new SystemView(value.getId(), value.getName(), value.getSlug(), value.getDescription(),
                    value.getCriticality(), value.getKind(), value.getOwnerTeam(), value.getRepositoryUrl(),
                    value.getServiceUrl(), configuredPorts(value, environments, deploymentPorts),
                    value.getRuntime(), value.getTags(), value.getStatus(),
                    value.getCreatedAt(), value.getUpdatedAt(),
                    environments.stream().map(EnvironmentView::from).toList(), httpReading, additionalSources);
        }

        private static List<Integer> configuredPorts(MonitoredSystem system,
                List<Environment> environments, List<Integer> deploymentPorts) {
            return java.util.stream.Stream.concat(
                            java.util.stream.Stream.concat(
                                    java.util.stream.Stream.of(system.getServiceUrl()),
                                    environments.stream().map(Environment::getBaseUrl))
                                    .map(SystemView::urlPort),
                            deploymentPorts.stream())
                    .filter(Objects::nonNull)
                    .distinct()
                    .sorted()
                    .toList();
        }

        private static Integer urlPort(String value) {
            if (value == null || value.isBlank()) return null;
            try {
                URI uri = URI.create(value);
                if (uri.getPort() > 0) return uri.getPort();
                if ("http".equalsIgnoreCase(uri.getScheme())) return 80;
                if ("https".equalsIgnoreCase(uri.getScheme())) return 443;
            } catch (IllegalArgumentException ignored) {
                // Existing invalid legacy values remain displayable without breaking inventory reads.
            }
            return null;
        }
    }
    public record EnvironmentView(UUID id, UUID systemId, String name, EnvironmentType type,
            boolean enabled, String baseUrl, String region, String timezone,
            java.math.BigDecimal expectedAvailability, String notes,
            Instant createdAt, Instant updatedAt) {
        static EnvironmentView from(Environment value) {
            return new EnvironmentView(value.getId(), value.getSystemId(), value.getName(), value.getType(),
                    value.isEnabled(), value.getBaseUrl(), value.getRegion(), value.getTimezone(),
                    value.getExpectedAvailability(), value.getNotes(), value.getCreatedAt(), value.getUpdatedAt());
        }
    }
    public record ServerView(UUID id, UUID agentId, String agentCredentialPrefix,
            String name, String hostname,
            String operatingSystem, String operatingSystemVersion, ServerType serverType,
            String provider, String region, String timezone, String purpose, Set<String> tags,
            ServerMonitoringMethod monitoringMethod, String agentVersion, String ipAddress, Instant lastSeenAt,
            Instant telemetryRefreshRequestedAt, Instant telemetryCollectedAt, Instant telemetryReceivedAt,
            java.math.BigDecimal cpuUsagePercent, Long memoryTotalBytes, Long memoryAvailableBytes,
            Long diskTotalBytes, Long diskAvailableBytes, Long uptimeSeconds,
            java.math.BigDecimal loadAverage1m, java.math.BigDecimal loadAverage5m,
            java.math.BigDecimal loadAverage15m, List<ServerDiskSnapshot> disks,
            List<ServerServiceSnapshot> services, ServerStatus status, Instant createdAt, Instant updatedAt) {
        static ServerView from(MonitoredServer value) {
            return new ServerView(value.getId(), value.getAgentId(), value.getAgentTokenPrefix(),
                    value.getName(), value.getHostname(),
                    value.getOperatingSystem(), value.getOperatingSystemVersion(), value.getServerType(),
                    value.getProvider(), value.getRegion(), value.getTimezone(), value.getPurpose(),
                    value.getTags(), value.getMonitoringMethod(), value.getAgentVersion(), value.getIpAddress(),
                    value.getLastSeenAt(), value.getTelemetryRefreshRequestedAt(),
                    value.getTelemetryCollectedAt(), value.getTelemetryReceivedAt(),
                    value.getCpuUsagePercent(), value.getMemoryTotalBytes(), value.getMemoryAvailableBytes(),
                    value.getDiskTotalBytes(), value.getDiskAvailableBytes(), value.getUptimeSeconds(),
                    value.getLoadAverage1m(), value.getLoadAverage5m(), value.getLoadAverage15m(),
                    value.getTelemetryDisks(), value.getTelemetryServices(), value.getStatus(),
                    value.getCreatedAt(), value.getUpdatedAt());
        }
    }
    public record IssuedAgentCredentialView(UUID agentId, String prefix, String secret,
            long collectionIntervalSeconds) {
        static IssuedAgentCredentialView from(AgentTelemetryService.IssuedAgentCredential value) {
            return new IssuedAgentCredentialView(value.agentId(), value.prefix(), value.secret(),
                    value.collectionIntervalSeconds());
        }
    }
    public record DeploymentView(UUID id, UUID environmentId, UUID serverId,
            String serverName, boolean primary, Integer port, DeploymentProtocol protocol,
            String processName, String contextPath, String healthPath, String notes,
            Instant createdAt, Instant updatedAt) {
        static DeploymentView from(EnvironmentDeployment value, MonitoredServer server) {
            return new DeploymentView(value.getId(), value.getEnvironmentId(), value.getServerId(),
                    server == null ? "Unavailable server" : server.getName(), value.isPrimary(),
                    value.getPort(), value.getProtocol(), value.getProcessName(), value.getContextPath(),
                    value.getHealthPath(), value.getNotes(), value.getCreatedAt(), value.getUpdatedAt());
        }
    }
    public record ApiKeyView(UUID id, String name, String prefix, Set<ApiKeyScope> scopes,
            String purpose, String responsible, Instant expiresAt, Instant lastUsedAt,
            Instant revokedAt, Instant createdAt) {
        static ApiKeyView from(IntegrationApiKey value) {
            return new ApiKeyView(value.getId(), value.getName(), value.getKeyPrefix(), value.getScopes(),
                    value.getPurpose(), value.getResponsible(), value.getExpiresAt(), value.getLastUsedAt(),
                    value.getRevokedAt(), value.getCreatedAt());
        }
    }
    public record IssuedApiKeyView(ApiKeyView key, String secret) {
        static IssuedApiKeyView from(InventoryService.IssuedApiKey value) {
            return new IssuedApiKeyView(ApiKeyView.from(value.key()), value.secret());
        }
    }
}
