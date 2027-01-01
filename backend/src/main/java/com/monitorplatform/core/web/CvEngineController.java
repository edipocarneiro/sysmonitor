package com.monitorplatform.core.web;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.monitorplatform.core.operations.CvEngineClient;
import com.monitorplatform.core.operations.CvEngineConnections;
import com.monitorplatform.core.operations.CvEngineCollections;
import com.monitorplatform.core.operations.CvEngineCollections.Source;
import com.monitorplatform.core.operations.CvEngineBridge;
import com.monitorplatform.core.operations.CvEngineManagement;
import com.monitorplatform.core.security.AuditService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.TenantAccessService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orgs/{slug}/security/cvengine")
public class CvEngineController {
    private final TenantAccessService access;
    private final CvEngineConnections connections;
    private final AuditService audit;
    private final CvEngineBridge bridge;
    private final CvEngineManagement managed;
    private final CvEngineCollections collections;

    public CvEngineController(TenantAccessService access, CvEngineConnections connections, AuditService audit,
            CvEngineBridge bridge, CvEngineManagement managed, CvEngineCollections collections) {
        this.collections = collections;
        this.access = access;
        this.connections = connections;
        this.audit = audit;
        this.bridge = bridge;
        this.managed = managed;
    }

    @GetMapping
    ResponseEntity<Settings> settings(@PathVariable String slug, @AuthenticationPrincipal AuthenticatedUser user,
            HttpServletRequest request) {
        var tenant = access.require(slug, user, request.getSession(false), MembershipRole.VIEWER);
        var config = connections.settings(tenant.organization().getId());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new Settings(tenant.role() == MembershipRole.ADMIN, config, bridge.enabled()));
    }

    @GetMapping("/findings")
    ResponseEntity<CvEngineClient.Page> findings(@PathVariable String slug, @RequestParam UUID revision,
            @RequestParam(defaultValue = "1") @Min(1) @Max(1000000) int page,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        var tenant = access.require(slug, user, request.getSession(false), MembershipRole.VIEWER);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(connections.page(tenant.organization().getId(), revision, page));
    }

    @PutMapping
    ResponseEntity<Void> connect(@PathVariable String slug, @Valid @RequestBody Input body,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.ADMIN).organization().getId();
        connections.connect(org, body.origin(), body.project(), body.token(), body.revision());
        collections.retire(org, Source.EXTERNAL, body.revision());
        audit.record(user.id(), org, "CVENGINE_CONNECTED", "ORGANIZATION", org.toString(), request);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping
    ResponseEntity<Void> disconnect(@PathVariable String slug, @RequestParam UUID revision,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.ADMIN).organization().getId();
        connections.disconnect(org, revision);
        collections.retire(org, Source.EXTERNAL, revision);
        audit.record(user.id(), org, "CVENGINE_DISCONNECTED", "ORGANIZATION", org.toString(), request);
        return ResponseEntity.noContent().build();
    }

    public record Settings(boolean canManage, CvEngineConnections.Config connection, boolean managedAvailable) {}
    public record Change(@NotNull @Pattern(regexp = "activate|rotate|revoke") String action, UUID revision) {}
    public record Report(@NotNull UUID revision, @NotNull UUID environmentId, @NotNull java.time.Instant observedAt,
            @NotNull @Pattern(regexp = "json|csv") String format,
            @NotBlank @Size(max = 1398104) @JsonProperty(access = JsonProperty.Access.WRITE_ONLY) String file,
            @Pattern(regexp = "[0-9a-f]{64}") String proof) {
        @Override public String toString() { return "Report[redacted]"; }
    }

    @GetMapping("/managed")
    ResponseEntity<?> status(@PathVariable String slug, @AuthenticationPrincipal AuthenticatedUser user,
            HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.VIEWER).organization().getId();
        return noStore(managed.status(org));
    }

    @PostMapping("/managed")
    ResponseEntity<Void> change(@PathVariable String slug, @Valid @RequestBody Change body,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.ADMIN).organization().getId();
        collections.changeManaged(org, body.action(), body.revision());
        record(org, user, body.action().toUpperCase(java.util.Locale.ROOT), request);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/managed/findings")
    ResponseEntity<?> results(@PathVariable String slug, @RequestParam UUID revision,
            @RequestParam(defaultValue = "1") @Min(1) @Max(1000000) int page,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.VIEWER).organization().getId();
        var result = managed.page(org, revision, page);
        record(org, user, "READ", request);
        return noStore(result);
    }

    @PostMapping("/managed/reports")
    ResponseEntity<?> importReport(@PathVariable String slug, @Valid @RequestBody Report body,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.ADMIN).organization().getId();
        var result = managed.report(org, body.revision(), body.environmentId(), body.observedAt(),
                body.format(), body.file(), body.proof());
        if (body.proof() != null && !result.path("duplicate").asBoolean()) record(org, user, "IMPORT", request);
        return noStore(result);
    }

    @GetMapping("/managed/reports")
    ResponseEntity<?> history(@PathVariable String slug, @RequestParam(defaultValue = "1") @Min(1) @Max(1000000) int page,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.ADMIN).organization().getId();
        return noStore(managed.history(org, page));
    }

    public record Schedule(@NotNull UUID revision, @NotNull Integer minutes) {}

    @GetMapping("/collection/{source}")
    ResponseEntity<?> collection(@PathVariable String slug, @PathVariable Source source, @RequestParam UUID revision,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.VIEWER).organization().getId();
        return noStore(collections.status(org, source, revision));
    }

    @PutMapping("/collection/{source}")
    ResponseEntity<Void> schedule(@PathVariable String slug, @PathVariable Source source,
            @Valid @RequestBody Schedule body, @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.ADMIN).organization().getId();
        collections.configure(org, source, body.revision(), body.minutes());
        record(org, user, source.name() + (body.minutes() == 0 ? "_PAUSE" : "_SCHEDULE"), request);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/collection/{source}")
    ResponseEntity<Void> collect(@PathVariable String slug, @PathVariable Source source, @RequestParam UUID revision,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.ADMIN).organization().getId();
        collections.request(org, source, revision);
        record(org, user, source.name() + "_COLLECT", request);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/activity")
    ResponseEntity<?> activity(@PathVariable String slug, @RequestParam(defaultValue = "1") @Min(1) @Max(1000000) int page,
            @AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        UUID org = access.require(slug, user, request.getSession(false), MembershipRole.ADMIN).organization().getId();
        return noStore(managed.activity(org, page));
    }

    private ResponseEntity<?> noStore(Object body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }

    private void record(UUID org, AuthenticatedUser user, String action, HttpServletRequest request) {
        audit.record(user.id(), org, "CVENGINE_" + action, "ORGANIZATION", org.toString(), request);
    }
    public record Input(@NotBlank @Size(max = 255) String origin,
            @NotNull @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9_-]{0,99}") String project,
            @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
            @NotNull @Pattern(regexp = "cve_[A-Za-z0-9._-]{12,508}") String token, UUID revision) {
        @Override public String toString() { return "CvEngineInput[redacted]"; }
    }
}
