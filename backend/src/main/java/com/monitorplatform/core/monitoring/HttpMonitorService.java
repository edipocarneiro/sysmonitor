package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.inventory.*;
import com.monitorplatform.core.web.ApiException;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class HttpMonitorService {
    private final HttpMonitorRepository monitors; private final MonitoredSystemRepository systems;
    private final EnvironmentRepository environments; private final MonitorNetworkPolicy networkPolicy;
    public HttpMonitorService(HttpMonitorRepository monitors, MonitoredSystemRepository systems,
            EnvironmentRepository environments, MonitorNetworkPolicy networkPolicy) {
        this.monitors = monitors; this.systems = systems; this.environments = environments;
        this.networkPolicy = networkPolicy;
    }
    @Transactional(readOnly = true)
    public Page<HttpMonitor> list(UUID organizationId, UUID systemId, MonitorState state,
            Pageable pageable) {
        if (systemId == null) {
            return state == null ? monitors.findAllByOrganizationId(organizationId, pageable)
                    : monitors.findAllByOrganizationIdAndState(organizationId, state, pageable);
        }
        systems.findByIdAndOrganizationId(systemId, organizationId).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "system_not_found", "Sistema não encontrado."));
        return state == null
                ? monitors.findAllByOrganizationIdAndSystemId(organizationId, systemId, pageable)
                : monitors.findAllByOrganizationIdAndSystemIdAndState(
                        organizationId, systemId, state, pageable);
    }
    @Transactional
    public HttpMonitor create(UUID organizationId, Input input) {
        validateOwnership(organizationId, input.systemId(), input.environmentId()); validate(input);
        return monitors.save(new HttpMonitor(organizationId, input.systemId(), input.environmentId(),
                input.name(), input.url(), input.method(), input.intervalSeconds(), input.timeoutMs(),
                input.expectedStatus(), input.enabled()));
    }
    @Transactional
    public HttpMonitor update(UUID organizationId, UUID id, Input input) {
        HttpMonitor monitor = require(organizationId, id);
        if (!monitor.getSystemId().equals(input.systemId()) || !monitor.getEnvironmentId().equals(input.environmentId()))
            throw new ApiException(HttpStatus.CONFLICT, "monitor_scope_immutable",
                    "Sistema e ambiente do monitor não podem ser alterados.");
        validate(input); monitor.update(input.name(), input.url(), input.method(), input.intervalSeconds(),
                input.timeoutMs(), input.expectedStatus(), input.enabled()); return monitors.save(monitor);
    }
    @Transactional public void delete(UUID organizationId, UUID id) { monitors.delete(require(organizationId, id)); }
    @Transactional public HttpMonitor requestRun(UUID organizationId, UUID id) {
        HttpMonitor monitor = require(organizationId, id); monitor.requestRun(); return monitors.save(monitor);
    }
    public HttpMonitor require(UUID organizationId, UUID id) {
        return monitors.findByIdAndOrganizationId(id, organizationId).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "monitor_not_found", "Monitor não encontrado."));
    }
    private void validate(Input input) {
        networkPolicy.validate(input.url());
        if (input.timeoutMs() >= input.intervalSeconds() * 1000) throw new ApiException(HttpStatus.BAD_REQUEST,
                "invalid_monitor_timeout", "O timeout deve ser menor que o intervalo.");
    }
    private void validateOwnership(UUID org, UUID systemId, UUID environmentId) {
        MonitoredSystem system = systems.findByIdAndOrganizationId(systemId, org).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "system_not_found", "Sistema não encontrado."));
        Environment environment = environments.findByIdAndOrganizationIdAndSystemId(environmentId, org, systemId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "environment_not_found", "Ambiente não encontrado."));
        if (system.getStatus() == SystemStatus.ARCHIVED || !environment.isEnabled()) throw new ApiException(
                HttpStatus.CONFLICT, "monitor_scope_inactive", "Use um sistema e ambiente ativos.");
    }
    public record Input(UUID systemId, UUID environmentId, String name, String url,
            MonitorHttpMethod method, int intervalSeconds, int timeoutMs, int expectedStatus, boolean enabled) {}
}
