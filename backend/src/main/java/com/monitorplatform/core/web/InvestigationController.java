package com.monitorplatform.core.web;

import com.monitorplatform.core.monitoring.InvestigationService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.TenantAccessService;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class InvestigationController {
    private final TenantAccessService access;
    private final InvestigationService investigation;

    public InvestigationController(TenantAccessService access, InvestigationService investigation) {
        this.access = access;
        this.investigation = investigation;
    }

    @GetMapping("/api/v1/orgs/{slug}/investigation")
    InvestigationService.Result read(@PathVariable String slug, @RequestParam(defaultValue = "1h") String period,
            @RequestParam(required = false) Instant end, @RequestParam(defaultValue = "0") int page,
            @RequestParam(required = false) UUID systemId, @RequestParam(required = false) UUID serverId,
            @RequestParam(required = false) UUID focus, Authentication authentication, HttpServletRequest request) {
        if (authentication == null || !(authentication.getPrincipal() instanceof AuthenticatedUser user)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "authentication_required", "Authentication required.");
        }
        UUID org = access.require(slug, user, request.getSession(), MembershipRole.VIEWER).organization().getId();
        return investigation.load(org, period, end, page, systemId, serverId, focus);
    }
}
