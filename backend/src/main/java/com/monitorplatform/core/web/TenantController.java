package com.monitorplatform.core.web;

import com.monitorplatform.core.identity.AccountTokenService;
import com.monitorplatform.core.identity.User;
import com.monitorplatform.core.identity.UserRepository;
import com.monitorplatform.core.security.AuditService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orgs/{slug}")
public class TenantController {
    private final TenantAccessService access;
    private final OrganizationMembershipRepository memberships;
    private final OrganizationRepository organizations;
    private final UserRepository users;
    private final AccountTokenService accountTokens;
    private final AuditService audit;

    public TenantController(TenantAccessService access, OrganizationMembershipRepository memberships,
            OrganizationRepository organizations, UserRepository users,
            AccountTokenService accountTokens, AuditService audit) {
        this.access = access;
        this.memberships = memberships;
        this.organizations = organizations;
        this.users = users;
        this.accountTokens = accountTokens;
        this.audit = audit;
    }

    @GetMapping
    TenantView get(@PathVariable String slug, Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser user = principal(authentication);
        TenantAccessService.TenantAccess tenant = access.require(slug, user, request.getSession(),
                MembershipRole.VIEWER);
        return new TenantView(tenant.organization().getId(), tenant.organization().getSlug(),
                tenant.organization().getDisplayName(), tenant.role(), tenant.platformEntry());
    }

    @PatchMapping
    TenantView update(@PathVariable String slug, @Valid @RequestBody UpdateOrganization body,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        TenantAccessService.TenantAccess tenant = access.require(slug, principal,
                request.getSession(), MembershipRole.ADMIN);
        tenant.organization().setDisplayName(body.displayName());
        organizations.save(tenant.organization());
        audit.record(principal.id(), tenant.organization().getId(), "ORGANIZATION_UPDATED",
                "ORGANIZATION", tenant.organization().getId().toString(), request);
        return new TenantView(tenant.organization().getId(), tenant.organization().getSlug(),
                tenant.organization().getDisplayName(), tenant.role(), tenant.platformEntry());
    }

    @GetMapping("/memberships")
    PageResponse<MembershipView> memberships(@PathVariable String slug,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size,
            Authentication authentication, HttpServletRequest request) {
        TenantAccessService.TenantAccess tenant = access.require(slug, principal(authentication),
                request.getSession(), MembershipRole.ADMIN);
        return PageResponse.from(memberships.findPageByOrganizationId(tenant.organization().getId(),
                PageRequest.of(Math.max(0, page), Math.min(100, Math.max(1, size))))
                .map(MembershipView::from));
    }

    @PostMapping("/invitations")
    @ResponseStatus(HttpStatus.CREATED)
    InvitationView invite(@PathVariable String slug, @Valid @RequestBody InviteRequest body,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        TenantAccessService.TenantAccess tenant = access.require(slug, principal, request.getSession(),
                MembershipRole.ADMIN);
        User actor = users.findById(principal.id()).orElseThrow();
        AccountTokenService.IssuedToken token = accountTokens.invite(tenant.organization(), body.email(),
                body.role(), actor);
        audit.record(principal.id(), tenant.organization().getId(), "INVITATION_CREATED", "INVITATION",
                token.id().toString(), request);
        return new InvitationView(token.id(), token.token(), token.expiresAt());
    }

    @PatchMapping("/memberships/{membershipId}")
    MembershipView updateMembership(@PathVariable String slug, @PathVariable UUID membershipId,
            @Valid @RequestBody UpdateMembership body, Authentication authentication,
            HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        TenantAccessService.TenantAccess tenant = access.require(slug, principal, request.getSession(),
                MembershipRole.ADMIN);
        OrganizationMembership membership = memberships.findById(membershipId)
                .filter(value -> value.getOrganization().getId().equals(tenant.organization().getId()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "membership_not_found",
                        "Vínculo não encontrado."));
        MembershipRole nextRole = body.role() == null ? membership.getRole() : body.role();
        MembershipStatus nextStatus = body.status() == null ? membership.getStatus() : body.status();
        boolean removesActiveAdmin = membership.getRole() == MembershipRole.ADMIN
                && membership.getStatus() == MembershipStatus.ACTIVE
                && (nextRole != MembershipRole.ADMIN || nextStatus != MembershipStatus.ACTIVE);
        if (removesActiveAdmin && memberships.countByOrganizationIdAndRoleAndStatus(
                tenant.organization().getId(), MembershipRole.ADMIN, MembershipStatus.ACTIVE) <= 1) {
            throw new ApiException(HttpStatus.CONFLICT, "last_admin_protected",
                    "O último administrador ativo não pode ser removido ou rebaixado.");
        }
        membership.setRole(nextRole);
        membership.setStatus(nextStatus);
        memberships.save(membership);
        audit.record(principal.id(), tenant.organization().getId(), "MEMBERSHIP_UPDATED", "MEMBERSHIP",
                membershipId.toString(), request);
        return MembershipView.from(membership);
    }

    private AuthenticatedUser principal(Authentication auth) { return (AuthenticatedUser) auth.getPrincipal(); }
    public record TenantView(UUID id, String slug, String displayName, MembershipRole role,
            boolean platformEntry) {}
    public record InviteRequest(@NotBlank @Email String email, MembershipRole role) {
        public InviteRequest { if (role == null) role = MembershipRole.VIEWER; }
    }
    public record InvitationView(UUID id, String token, Instant expiresAt) {}
    public record UpdateMembership(MembershipRole role, MembershipStatus status) {}
    public record UpdateOrganization(
            @NotBlank @Pattern(regexp = ".*\\S.*") @Size(max = 160) String displayName) {}
    public record MembershipView(UUID id, UUID userId, String name, String email,
            MembershipRole role, MembershipStatus status) {
        static MembershipView from(OrganizationMembership value) {
            return new MembershipView(value.getId(), value.getUser().getId(), value.getUser().getName(),
                    value.getUser().getEmail(), value.getRole(), value.getStatus());
        }
    }
}
