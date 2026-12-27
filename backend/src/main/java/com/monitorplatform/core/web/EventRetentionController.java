package com.monitorplatform.core.web;

import com.monitorplatform.core.events.EventRetentionPolicy;
import com.monitorplatform.core.events.EventRetentionService;
import com.monitorplatform.core.security.AuditService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.TenantAccessService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.Instant;
import java.util.UUID;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orgs/{slug}/event-retention")
public class EventRetentionController {
    private final TenantAccessService access;
    private final EventRetentionService retention;
    private final AuditService audit;

    public EventRetentionController(TenantAccessService access, EventRetentionService retention,
            AuditService audit) {
        this.access = access;
        this.retention = retention;
        this.audit = audit;
    }

    @GetMapping
    RetentionView get(@PathVariable String slug, Authentication authentication,
            HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.VIEWER);
        return RetentionView.from(retention.require(organizationId));
    }

    @PutMapping
    RetentionView update(@PathVariable String slug, @Valid @RequestBody UpdateRetention body,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser user = principal(authentication);
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.ADMIN);
        EventRetentionPolicy policy = retention.update(organizationId, body.infoDays(), body.warnDays(),
                body.errorDays(), body.criticalDays(), user.id());
        audit.record(user.id(), organizationId, "EVENT_RETENTION_UPDATED", "ORGANIZATION",
                organizationId.toString(), request);
        return RetentionView.from(policy);
    }

    private UUID tenant(String slug, Authentication authentication, HttpServletRequest request,
            MembershipRole role) {
        return access.require(slug, principal(authentication), request.getSession(false), role)
                .organization().getId();
    }
    private AuthenticatedUser principal(Authentication authentication) {
        return (AuthenticatedUser) authentication.getPrincipal();
    }

    public record UpdateRetention(@Min(1) @Max(3650) int infoDays,
            @Min(1) @Max(3650) int warnDays,
            @Min(1) @Max(3650) int errorDays,
            @Min(1) @Max(3650) int criticalDays) {}
    public record RetentionView(int infoDays, int warnDays, int errorDays,
            int criticalDays, UUID updatedBy, Instant updatedAt) {
        static RetentionView from(EventRetentionPolicy policy) {
            return new RetentionView(policy.getInfoDays(), policy.getWarnDays(),
                    policy.getErrorDays(), policy.getCriticalDays(), policy.getUpdatedBy(),
                    policy.getUpdatedAt());
        }
    }
}
