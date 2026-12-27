package com.monitorplatform.core.web;

import com.monitorplatform.core.monitoring.SystemOperationalService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.TenantAccessService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/orgs/{slug}/systems/{systemId}/operational-summary")
public class SystemOperationalController {
    private final TenantAccessService access;
    private final SystemOperationalService operations;

    public SystemOperationalController(TenantAccessService access,
            SystemOperationalService operations) {
        this.access = access;
        this.operations = operations;
    }

    @GetMapping
    SystemOperationalService.Summary summary(@PathVariable String slug,
            @PathVariable UUID systemId, @RequestParam(defaultValue = "24h") String period,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = access.require(slug, principal(authentication), request.getSession(),
                MembershipRole.VIEWER).organization().getId();
        return operations.summary(organizationId, systemId, period);
    }

    private AuthenticatedUser principal(Authentication authentication) {
        if (authentication == null
                || !(authentication.getPrincipal() instanceof AuthenticatedUser user)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "authentication_required",
                    "Autenticação necessária.");
        }
        return user;
    }
}
