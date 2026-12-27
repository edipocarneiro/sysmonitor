package com.monitorplatform.core.web;

import com.monitorplatform.core.inventory.AgentTelemetryService;
import com.monitorplatform.core.inventory.ServerDiskSnapshot;
import com.monitorplatform.core.inventory.ServerServiceSnapshot;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/agent")
public class AgentTelemetryController {
    private final AgentTelemetryService telemetry;

    public AgentTelemetryController(AgentTelemetryService telemetry) {
        this.telemetry = telemetry;
    }

    @GetMapping("/instructions")
    AgentTelemetryService.AgentInstruction instructions(
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        return telemetry.instructions(bearer(authorization));
    }

    @PostMapping("/telemetry")
    @ResponseStatus(HttpStatus.ACCEPTED)
    void record(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
            @Valid @RequestBody TelemetryRequest body) {
        telemetry.record(bearer(authorization), body.toInput());
    }

    private static String bearer(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "agent_credential_invalid",
                    "Credencial do agente inválida.");
        }
        return authorization.substring(7).trim();
    }

    public record TelemetryRequest(
            @NotBlank @Size(max = 255) String hostname,
            @NotBlank @Size(max = 160) String operatingSystem,
            @Size(max = 80) String operatingSystemVersion,
            @NotBlank @Size(max = 80) String agentVersion,
            @NotNull Instant collectedAt,
            @NotNull @DecimalMin("0.00") @DecimalMax("100.00") BigDecimal cpuUsagePercent,
            @PositiveOrZero long memoryTotalBytes,
            @PositiveOrZero long memoryAvailableBytes,
            @PositiveOrZero long diskTotalBytes,
            @PositiveOrZero long diskAvailableBytes,
            @PositiveOrZero long uptimeSeconds,
            @NotNull @PositiveOrZero @DecimalMax("999999.99") BigDecimal loadAverage1m,
            @NotNull @PositiveOrZero @DecimalMax("999999.99") BigDecimal loadAverage5m,
            @NotNull @PositiveOrZero @DecimalMax("999999.99") BigDecimal loadAverage15m,
            @NotNull @Size(max = 64) List<@Valid DiskRequest> disks,
            @NotNull @Size(max = 64) List<@Valid ServiceRequest> services) {
        AgentTelemetryService.TelemetryInput toInput() {
            return new AgentTelemetryService.TelemetryInput(hostname, operatingSystem,
                    operatingSystemVersion, agentVersion, collectedAt, cpuUsagePercent,
                    memoryTotalBytes, memoryAvailableBytes, diskTotalBytes, diskAvailableBytes,
                    uptimeSeconds, loadAverage1m, loadAverage5m, loadAverage15m,
                    disks.stream().map(DiskRequest::toSnapshot).toList(),
                    services.stream().map(ServiceRequest::toSnapshot).toList());
        }
    }

    public record DiskRequest(@NotBlank @Size(max = 255) String mountPoint,
            @NotBlank @Size(max = 120) String filesystem,
            @PositiveOrZero long totalBytes, @PositiveOrZero long availableBytes,
            @Positive Long totalInodes, @PositiveOrZero Long freeInodes) {
        ServerDiskSnapshot toSnapshot() {
            if (availableBytes > totalBytes) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "telemetry_values_invalid",
                        "O espaço disponível não pode superar o espaço total.");
            }
            if ((totalInodes == null) != (freeInodes == null) || (freeInodes != null && freeInodes > totalInodes)) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "telemetry_values_invalid", "Contagem de inodes inválida.");
            }
            return new ServerDiskSnapshot(mountPoint, filesystem, totalBytes, availableBytes, totalInodes, freeInodes);
        }
    }

    public record ServiceRequest(@NotBlank @Size(max = 160)
            @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9@_.:-]*") String name,
            @NotBlank @Pattern(regexp = "active|inactive|failed|activating|deactivating|unknown|not-found")
            String status) {
        ServerServiceSnapshot toSnapshot() { return new ServerServiceSnapshot(name, status); }
    }
}
