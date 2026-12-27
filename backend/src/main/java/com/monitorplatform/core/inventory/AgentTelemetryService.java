package com.monitorplatform.core.inventory;

import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.shared.UuidV7;
import com.monitorplatform.core.web.ApiException;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AgentTelemetryService {
    public static final Duration COLLECTION_INTERVAL = Duration.ofHours(6);
    private final MonitoredServerRepository servers;
    private final InventoryService inventory;
    private final SecureTokenService tokens;
    private final ServerMetricHistoryWriter metricHistory;

    public AgentTelemetryService(MonitoredServerRepository servers,
            InventoryService inventory, SecureTokenService tokens,
            ServerMetricHistoryWriter metricHistory) {
        this.servers = servers;
        this.inventory = inventory;
        this.tokens = tokens;
        this.metricHistory = metricHistory;
    }

    @Transactional
    public IssuedAgentCredential issueCredential(UUID organizationId, UUID serverId) {
        MonitoredServer server = inventory.requireServer(organizationId, serverId);
        if (server.getStatus() != ServerStatus.ACTIVE) {
            throw new ApiException(HttpStatus.CONFLICT, "server_unavailable",
                    "O servidor precisa estar ativo para receber um agente.");
        }
        UUID agentId = UuidV7.randomUuid();
        String random = tokens.generate();
        String secret = "mona." + organizationId + "." + agentId + "." + random;
        String prefix = "mona_" + random.substring(0, 8);
        server.enableAgent(agentId, prefix, tokens.hash(secret));
        servers.save(server);
        return new IssuedAgentCredential(agentId, prefix, secret, COLLECTION_INTERVAL.toSeconds());
    }

    @Transactional
    public MonitoredServer requestRefresh(UUID organizationId, UUID serverId) {
        MonitoredServer server = inventory.requireServer(organizationId, serverId);
        if (server.getAgentId() == null) {
            throw new ApiException(HttpStatus.CONFLICT, "agent_not_configured",
                    "O servidor ainda não possui um agente configurado.");
        }
        server.requestTelemetryRefresh();
        return servers.save(server);
    }

    @Transactional(readOnly = true)
    public AgentInstruction instructions(String bearerToken) {
        MonitoredServer server = authenticate(bearerToken);
        Instant now = Instant.now();
        Instant nextScheduledAt = server.getTelemetryCollectedAt() == null
                ? now : server.getTelemetryCollectedAt().plus(COLLECTION_INTERVAL);
        boolean requested = server.getTelemetryRefreshRequestedAt() != null
                && (server.getTelemetryCollectedAt() == null
                    || server.getTelemetryRefreshRequestedAt().isAfter(server.getTelemetryCollectedAt()));
        return new AgentInstruction(requested || !nextScheduledAt.isAfter(now), nextScheduledAt);
    }

    @Transactional
    public MonitoredServer record(String bearerToken, TelemetryInput input) {
        MonitoredServer server = authenticate(bearerToken);
        Instant now = Instant.now();
        if (input.collectedAt().isAfter(now.plus(Duration.ofMinutes(5)))
                || input.collectedAt().isBefore(now.minus(Duration.ofDays(1)))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "telemetry_timestamp_invalid",
                    "O horário da coleta está fora da janela aceita.");
        }
        if (input.memoryAvailableBytes() > input.memoryTotalBytes()
                || input.diskAvailableBytes() > input.diskTotalBytes()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "telemetry_values_invalid",
                    "Os valores disponíveis não podem superar os valores totais.");
        }
        metricHistory.write(server, input);
        if (server.getTelemetryCollectedAt() != null
                && input.collectedAt().isBefore(server.getTelemetryCollectedAt())) {
            return server;
        }
        server.recordTelemetry(input.hostname(), input.operatingSystem(),
                input.operatingSystemVersion(), input.agentVersion(), input.collectedAt(),
                input.cpuUsagePercent(), input.memoryTotalBytes(), input.memoryAvailableBytes(),
                input.diskTotalBytes(), input.diskAvailableBytes(), input.uptimeSeconds(),
                input.loadAverage1m(), input.loadAverage5m(), input.loadAverage15m(),
                input.disks(), input.services());
        return servers.save(server);
    }

    private MonitoredServer authenticate(String bearerToken) {
        String[] parts = bearerToken == null ? new String[0] : bearerToken.split("\\.", -1);
        if (parts.length != 4 || !"mona".equals(parts[0]) || bearerToken.length() > 256) {
            throw unauthorized();
        }
        try {
            UUID organizationId = UUID.fromString(parts[1]);
            UUID agentId = UUID.fromString(parts[2]);
            return servers.findByOrganizationIdAndAgentIdAndAgentTokenHashAndStatus(
                    organizationId, agentId, tokens.hash(bearerToken), ServerStatus.ACTIVE)
                    .orElseThrow(AgentTelemetryService::unauthorized);
        } catch (IllegalArgumentException exception) {
            throw unauthorized();
        }
    }

    private static ApiException unauthorized() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "agent_credential_invalid",
                "Credencial do agente inválida.");
    }

    public record IssuedAgentCredential(UUID agentId, String prefix, String secret,
            long collectionIntervalSeconds) {}
    public record AgentInstruction(boolean collectNow, Instant nextScheduledAt) {}
    public record TelemetryInput(String hostname, String operatingSystem,
            String operatingSystemVersion, String agentVersion, Instant collectedAt,
            BigDecimal cpuUsagePercent, long memoryTotalBytes, long memoryAvailableBytes,
            long diskTotalBytes, long diskAvailableBytes, long uptimeSeconds,
            BigDecimal loadAverage1m, BigDecimal loadAverage5m, BigDecimal loadAverage15m,
            List<ServerDiskSnapshot> disks, List<ServerServiceSnapshot> services) {}
}
