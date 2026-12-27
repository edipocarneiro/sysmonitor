package com.monitorplatform.core.web;

import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.security.UserSessionService;
import com.monitorplatform.core.tenant.*;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/me")
public class MeController {
    private final OrganizationMembershipRepository memberships;
    private final UserSessionService sessions;
    public MeController(OrganizationMembershipRepository memberships, UserSessionService sessions) {
        this.memberships = memberships;
        this.sessions = sessions;
    }

    @GetMapping
    MeView me(Authentication authentication) {
        AuthenticatedUser user = principal(authentication);
        return new MeView(user.id(), user.name(), user.email(), user.platformRole(),
                user.passwordChangeRequired());
    }

    @GetMapping("/organizations")
    List<OrganizationView> organizations(Authentication authentication) {
        AuthenticatedUser user = principal(authentication);
        return memberships.findAllByUserIdAndStatus(user.id(), MembershipStatus.ACTIVE).stream()
                .filter(value -> value.getOrganization().getStatus() == OrganizationStatus.ACTIVE)
                .map(value -> new OrganizationView(value.getOrganization().getId(),
                        value.getOrganization().getSlug(), value.getOrganization().getDisplayName(),
                        value.getRole())).toList();
    }

    @GetMapping("/sessions")
    List<UserSessionService.SessionView> sessions(Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser user = principal(authentication);
        return sessions.list(user.email(), request.getSession().getId());
    }

    @DeleteMapping("/sessions/{reference}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void revoke(@PathVariable String reference, Authentication authentication, HttpServletRequest request) {
        if (sessions.revoke(principal(authentication).email(), reference, request.getSession().getId())) {
            request.getSession().invalidate();
        }
    }

    private AuthenticatedUser principal(Authentication authentication) {
        if (authentication == null || !(authentication.getPrincipal() instanceof AuthenticatedUser user)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "authentication_required", "Authentication required.");
        }
        return user;
    }
    public record MeView(UUID id, String name, String email,
            com.monitorplatform.core.identity.PlatformRole platformRole, boolean passwordChangeRequired) {}
    public record OrganizationView(UUID id, String slug, String displayName, MembershipRole role) {}
}
