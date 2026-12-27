package com.monitorplatform.core.web;

import com.monitorplatform.core.inventory.ServerMetricHistoryService;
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
@RequestMapping("/api/v1/orgs/{slug}/servers/{serverId}/metrics")
public class ServerMetricController {
    private final TenantAccessService access;
    private final ServerMetricHistoryService history;

    public ServerMetricController(TenantAccessService access, ServerMetricHistoryService history) {
        this.access = access;
        this.history = history;
    }

    @GetMapping
    ServerMetricHistoryService.History history(@PathVariable String slug,
            @PathVariable UUID serverId,
            @RequestParam(defaultValue = "24h") String period,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = access.require(slug, principal(authentication), request.getSession(),
                MembershipRole.VIEWER).organization().getId();
        return history.history(organizationId, serverId, period);
    }

    private AuthenticatedUser principal(Authentication authentication) {
        if (authentication == null
                || !(authentication.getPrincipal() instanceof AuthenticatedUser user)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "authentication_required",
                    "Authentication required.");
        }
        return user;
    }
}
