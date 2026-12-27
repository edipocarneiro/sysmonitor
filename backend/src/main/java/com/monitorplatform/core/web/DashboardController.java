package com.monitorplatform.core.web;

import com.monitorplatform.core.monitoring.DashboardService;
import com.monitorplatform.core.monitoring.IncidentReview;
import java.time.Instant;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.*;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class DashboardController {
    private final DashboardService dashboards; private final TenantAccessService access;
    private final OrganizationMembershipRepository memberships;
    public DashboardController(DashboardService dashboards, TenantAccessService access,
            OrganizationMembershipRepository memberships) {
        this.dashboards = dashboards; this.access = access; this.memberships = memberships;
    }
    @GetMapping("/me/dashboard-summary")
    DashboardService.Summary general(Authentication authentication,
            @RequestParam(defaultValue = "24h") String period,
            @RequestParam(defaultValue = "all") String incidentFilter,
            @RequestParam(defaultValue = "0") int incidentPage) {
        var ids = memberships.findActiveOrganizationIdsForUser(principal(authentication).id());
        return dashboards.summarize(ids, new IncidentReview.Selection(period, incidentFilter, incidentPage));
    }

    @GetMapping("/orgs/{slug}/dashboard-summary")
    DashboardService.TenantSummary tenant(@PathVariable String slug, Authentication authentication,
            HttpServletRequest request,
            @RequestParam(defaultValue = "24h") String period,
            @RequestParam(defaultValue = "all") String incidentFilter,
            @RequestParam(defaultValue = "0") int incidentPage) {
        return dashboards.summarizeTenant(organization(slug, authentication, request),
                new IncidentReview.Selection(period, incidentFilter, incidentPage));
    }

    @GetMapping("/orgs/{slug}/dashboard-summary/incidents/{incident}")
    IncidentReview.History history(@PathVariable String slug, @PathVariable UUID incident,
            Authentication authentication, HttpServletRequest request, @RequestParam Instant to,
            @RequestParam(defaultValue = "24h") String period,
            @RequestParam(defaultValue = "all") String incidentFilter,
            @RequestParam(defaultValue = "0") int incidentPage) {
        return dashboards.history(organization(slug, authentication, request), incident,
                new IncidentReview.Selection(period, incidentFilter, incidentPage), to);
    }

    private UUID organization(String slug, Authentication authentication, HttpServletRequest request) {
        return access.require(slug, principal(authentication), request.getSession(), MembershipRole.VIEWER)
                .organization().getId();
    }

    private AuthenticatedUser principal(Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof AuthenticatedUser user)) throw new ApiException(HttpStatus.UNAUTHORIZED, "authentication_required", "Autenticação necessária.");
        return user;
    }
}
