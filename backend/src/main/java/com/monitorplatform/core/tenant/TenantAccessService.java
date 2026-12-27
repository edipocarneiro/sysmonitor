package com.monitorplatform.core.tenant;

import com.monitorplatform.core.identity.PlatformRole;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.web.ApiException;
import jakarta.servlet.http.HttpSession;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TenantAccessService {
    private static final String PLATFORM_TENANTS = "monitor.platformTenantIds";
    private final OrganizationRepository organizations;
    private final OrganizationMembershipRepository memberships;

    public TenantAccessService(OrganizationRepository organizations,
            OrganizationMembershipRepository memberships) {
        this.organizations = organizations;
        this.memberships = memberships;
    }

    @Transactional(readOnly = true)
    public TenantAccess require(String slug, AuthenticatedUser user, HttpSession session,
            MembershipRole minimumRole) {
        Organization organization = organizations.findBySlug(Organization.normalizeSlug(slug))
                .orElseThrow(() -> denied());
        if (organization.getStatus() != OrganizationStatus.ACTIVE) throw denied();

        if (user.platformRole() == PlatformRole.PLATFORM_ADMIN && platformTenants(session).contains(organization.getId())) {
            return new TenantAccess(organization, MembershipRole.ADMIN, true);
        }

        OrganizationMembership membership = memberships
                .findByOrganizationIdAndUserId(organization.getId(), user.id())
                .filter(value -> value.getStatus() == MembershipStatus.ACTIVE)
                .orElseThrow(() -> denied());
        if (!hasAtLeast(membership.getRole(), minimumRole)) throw denied();
        return new TenantAccess(organization, membership.getRole(), false);
    }

    public void enterAsPlatformAdmin(UUID organizationId, AuthenticatedUser user, HttpSession session) {
        if (user.platformRole() != PlatformRole.PLATFORM_ADMIN) throw denied();
        Organization organization = organizations.findById(organizationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "organization_not_found",
                        "Organization not found."));
        if (organization.getStatus() != OrganizationStatus.ACTIVE) {
            throw new ApiException(HttpStatus.CONFLICT, "organization_suspended", "The organization is suspended.");
        }
        Set<UUID> ids = platformTenants(session);
        ids.add(organizationId);
        session.setAttribute(PLATFORM_TENANTS, ids);
    }

    @SuppressWarnings("unchecked")
    private Set<UUID> platformTenants(HttpSession session) {
        Object value = session.getAttribute(PLATFORM_TENANTS);
        return value instanceof Set<?> ? new HashSet<>((Set<UUID>) value) : new HashSet<>();
    }
    private boolean hasAtLeast(MembershipRole actual, MembershipRole required) {
        return rank(actual) >= rank(required);
    }
    private int rank(MembershipRole role) {
        return switch (role) { case VIEWER -> 1; case OPERATOR -> 2; case ADMIN -> 3; };
    }
    private ApiException denied() {
        return new ApiException(HttpStatus.FORBIDDEN, "tenant_access_denied", "Access to the organization denied.");
    }
    public record TenantAccess(Organization organization, MembershipRole role, boolean platformEntry) {}
}
