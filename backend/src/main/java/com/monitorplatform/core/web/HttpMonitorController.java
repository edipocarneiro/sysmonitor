package com.monitorplatform.core.web;

import com.monitorplatform.core.monitoring.*;
import com.monitorplatform.core.security.*;
import com.monitorplatform.core.tenant.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.domain.*;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orgs/{slug}/monitors/http")
public class HttpMonitorController {
    private final TenantAccessService access; private final HttpMonitorService service;
    private final MonitorHistoryService history; private final AuditService audit;
    public HttpMonitorController(TenantAccessService access, HttpMonitorService service,
            MonitorHistoryService history, AuditService audit) {
        this.access = access; this.service = service; this.history = history; this.audit = audit;
    }
    @GetMapping PageResponse<View> list(@PathVariable String slug,
            @RequestParam(defaultValue="0") @Min(0) int page,
            @RequestParam(defaultValue="50") @Min(1) @Max(100) int size,
            @RequestParam(required=false) UUID systemId,
            @RequestParam(required=false) MonitorState state,
            Authentication authentication, HttpServletRequest request) {
        UUID org = tenant(slug, authentication, request, MembershipRole.VIEWER);
        return PageResponse.from(service.list(org, systemId, state,
                        PageRequest.of(page, size, Sort.by("name").ascending()))
                .map(View::from));
    }
    @GetMapping("/{id}") View detail(@PathVariable String slug, @PathVariable UUID id,
            Authentication authentication, HttpServletRequest request) {
        UUID org = tenant(slug, authentication, request, MembershipRole.VIEWER);
        return View.from(service.require(org, id));
    }
    @GetMapping("/{id}/history") MonitorHistoryService.History history(
            @PathVariable String slug, @PathVariable UUID id,
            @RequestParam(defaultValue="10") @Min(1) @Max(20) int size,
            Authentication authentication, HttpServletRequest request) {
        UUID org = tenant(slug, authentication, request, MembershipRole.VIEWER);
        return history.recent(org, id, size);
    }
    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    View create(@PathVariable String slug, @Valid @RequestBody Request body,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser user = principal(authentication); UUID org = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        HttpMonitor monitor = service.create(org, body.input()); audit.record(user.id(), org, "HTTP_MONITOR_CREATED", "HTTP_MONITOR", monitor.getId().toString(), request);
        return View.from(monitor);
    }
    @PutMapping("/{id}") View update(@PathVariable String slug, @PathVariable UUID id,
            @Valid @RequestBody Request body, Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser user = principal(authentication); UUID org = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        HttpMonitor monitor = service.update(org, id, body.input()); audit.record(user.id(), org, "HTTP_MONITOR_UPDATED", "HTTP_MONITOR", id.toString(), request);
        return View.from(monitor);
    }
    @PostMapping("/{id}/run") View run(@PathVariable String slug, @PathVariable UUID id,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser user = principal(authentication); UUID org = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        HttpMonitor monitor = service.requestRun(org, id); audit.record(user.id(), org, "HTTP_MONITOR_RUN_REQUESTED", "HTTP_MONITOR", id.toString(), request);
        return View.from(monitor);
    }
    @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable String slug, @PathVariable UUID id, Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser user = principal(authentication); UUID org = tenant(slug, authentication, request, MembershipRole.ADMIN);
        service.delete(org, id); audit.record(user.id(), org, "HTTP_MONITOR_DELETED", "HTTP_MONITOR", id.toString(), request);
    }
    private UUID tenant(String slug, Authentication auth, HttpServletRequest request, MembershipRole role) {
        return access.require(slug, principal(auth), request.getSession(), role).organization().getId();
    }
    private AuthenticatedUser principal(Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof AuthenticatedUser user)) throw new ApiException(HttpStatus.UNAUTHORIZED, "authentication_required", "Authentication required.");
        return user;
    }
    public record Request(@NotNull UUID systemId, @NotNull UUID environmentId,
            @NotBlank @Size(max=160) String name, @NotBlank @Size(max=2000) String url,
            @NotNull MonitorHttpMethod method, @Min(30) @Max(86400) int intervalSeconds,
            @Min(100) @Max(10000) int timeoutMs, @Min(100) @Max(599) int expectedStatus,
            boolean enabled) {
        HttpMonitorService.Input input() { return new HttpMonitorService.Input(systemId, environmentId, name, url, method, intervalSeconds, timeoutMs, expectedStatus, enabled); }
    }
    public record View(UUID id, UUID systemId, UUID environmentId, String name, String url,
            MonitorHttpMethod method, int intervalSeconds, int timeoutMs, int expectedStatus,
            boolean enabled, MonitorState state, int consecutiveFailures, int consecutiveSuccesses,
            Instant lastCheckedAt, Integer lastResponseTimeMs, Integer lastHttpStatus, String lastError,
            Instant nextRunAt, Instant createdAt, Instant updatedAt) {
        static View from(HttpMonitor value) { return new View(value.getId(), value.getSystemId(), value.getEnvironmentId(), value.getName(), value.getUrl(), value.getMethod(), value.getIntervalSeconds(), value.getTimeoutMs(), value.getExpectedStatus(), value.isEnabled(), value.getState(), value.getConsecutiveFailures(), value.getConsecutiveSuccesses(), value.getLastCheckedAt(), value.getLastResponseTimeMs(), value.getLastHttpStatus(), value.getLastError(), value.getNextRunAt(), value.getCreatedAt(), value.getUpdatedAt()); }
    }
}
