package com.monitorplatform.core.web;

import com.monitorplatform.core.operations.SecuritySimulation;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.TenantAccessService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SecuritySimulationController {
    private final TenantAccessService access;
    private final SecuritySimulation simulation;

    public SecuritySimulationController(TenantAccessService access, SecuritySimulation simulation) {
        this.access = access;
        this.simulation = simulation;
    }

    @GetMapping("/api/v1/orgs/{slug}/security/simulation")
    ResponseEntity<SecuritySimulation.Snapshot> preview(@PathVariable String slug,
            Authentication authentication, HttpServletRequest request) {
        var tenant = access.require(slug, (AuthenticatedUser) authentication.getPrincipal(),
                request.getSession(false), MembershipRole.VIEWER);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(simulation.snapshot(tenant.organization().getId()));
    }
}
