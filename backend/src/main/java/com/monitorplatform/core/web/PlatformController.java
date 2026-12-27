package com.monitorplatform.core.web;

import com.monitorplatform.core.identity.*;
import com.monitorplatform.core.security.*;
import com.monitorplatform.core.tenant.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Max;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/platform")
public class PlatformController {
    private final OrganizationRepository organizations;
    private final UserRepository users;
    private final TenantAccessService tenantAccess;
    private final AccountTokenService accountTokens;
    private final PlatformAdministrationService administration;
    private final OrganizationMembershipRepository memberships;
    private final AuditService audit;

    public PlatformController(OrganizationRepository organizations, UserRepository users,
            TenantAccessService tenantAccess, AccountTokenService accountTokens,
            PlatformAdministrationService administration,
            OrganizationMembershipRepository memberships, AuditService audit) {
        this.organizations = organizations;
        this.users = users;
        this.tenantAccess = tenantAccess;
        this.accountTokens = accountTokens;
        this.administration = administration;
        this.memberships = memberships;
        this.audit = audit;
    }

    @GetMapping("/organizations")
    PageResponse<OrganizationView> list(@RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(defaultValue = "") @Size(max = 160) String q,
            @RequestParam(defaultValue = "false") boolean includeArchived) {
        PageRequest pageable = PageRequest.of(page, size, Sort.by("displayName").ascending());
        Page<Organization> result;
        if (includeArchived) {
            result = q.isBlank() ? organizations.findAll(pageable) : organizations.search(q.trim(), pageable);
        } else {
            result = q.isBlank() ? organizations.findByStatusNot(OrganizationStatus.ARCHIVED, pageable)
                    : organizations.searchExcludingStatus(q.trim(), OrganizationStatus.ARCHIVED, pageable);
        }
        return PageResponse.from(result.map(OrganizationView::from));
    }

    @PostMapping("/organizations")
    @ResponseStatus(HttpStatus.CREATED)
    OrganizationView create(@Valid @RequestBody CreateOrganization body, Authentication authentication,
            HttpServletRequest request) {
        String slug = Organization.normalizeSlug(body.slug());
        if (organizations.existsBySlug(slug)) {
            throw new ApiException(HttpStatus.CONFLICT, "organization_slug_exists", "Este slug já está em uso.");
        }
        Organization organization = organizations.save(new Organization(slug, body.displayName()));
        AuthenticatedUser actor = principal(authentication);
        audit.record(actor.id(), organization.getId(), "ORGANIZATION_CREATED", "ORGANIZATION",
                organization.getId().toString(), request);
        return OrganizationView.from(organization);
    }

    @PatchMapping("/organizations/{id}")
    OrganizationView update(@PathVariable UUID id, @Valid @RequestBody UpdateOrganization body,
            Authentication authentication, HttpServletRequest request) {
        Organization organization = organizations.findById(id).orElseThrow(() -> notFound());
        if (body.displayName() != null) organization.setDisplayName(body.displayName());
        if (body.status() != null) organization.setStatus(OrganizationStatus.valueOf(body.status().name()));
        organizations.save(organization);
        audit.record(principal(authentication).id(), id, "ORGANIZATION_UPDATED", "ORGANIZATION",
                id.toString(), request);
        return OrganizationView.from(organization);
    }

    @DeleteMapping("/organizations/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@PathVariable UUID id, Authentication authentication, HttpServletRequest request) {
        Organization organization = organizations.findById(id).orElseThrow(() -> notFound());
        if (organization.getStatus() == OrganizationStatus.ARCHIVED) return;
        organization.setStatus(OrganizationStatus.ARCHIVED);
        organizations.save(organization);
        audit.record(principal(authentication).id(), id, "ORGANIZATION_ARCHIVED", "ORGANIZATION",
                id.toString(), request);
    }

    @PostMapping("/organizations/{id}/enter")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void enter(@PathVariable UUID id, Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser actor = principal(authentication);
        tenantAccess.enterAsPlatformAdmin(id, actor, request.getSession());
        audit.record(actor.id(), id, "PLATFORM_TENANT_ENTERED", "ORGANIZATION", id.toString(), request);
    }

    @GetMapping("/users")
    PageResponse<UserView> users(@RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(defaultValue = "") @Size(max = 160) String q) {
        PageRequest pageable = PageRequest.of(page, size, Sort.by("name").ascending());
        Page<User> result = q.isBlank() ? users.findAll(pageable) : users.search(q.trim(), pageable);
        List<UUID> userIds = result.getContent().stream().map(User::getId).toList();
        Map<UUID, List<UserMembershipView>> byUser = userIds.isEmpty() ? Map.of() : memberships
                .findAllByUserIdIn(userIds).stream()
                .collect(Collectors.groupingBy(value -> value.getUser().getId(),
                        Collectors.mapping(UserMembershipView::from, Collectors.toList())));
        List<UserView> content = result.getContent().stream()
                .map(value -> UserView.from(value, byUser.getOrDefault(value.getId(), List.of())))
                .toList();
        return new PageResponse<>(content, result.getNumber(), result.getSize(),
                result.getTotalElements(), result.getTotalPages());
    }

    @PostMapping("/users")
    @ResponseStatus(HttpStatus.CREATED)
    ProvisionedUserView provision(@Valid @RequestBody ProvisionUser body,
            Authentication authentication, HttpServletRequest request) {
        PlatformAdministrationService.ProvisionedUser result = administration.provision(
                body.name(), body.email(), body.organizations().stream()
                        .map(value -> new PlatformAdministrationService.OrganizationAccess(
                                value.organizationId(), value.role()))
                        .toList());
        String action = result.created() ? "USER_PROVISIONED" : "USER_MEMBERSHIPS_UPDATED";
        audit.record(principal(authentication).id(), null, action, "USER",
                result.user().getId().toString(), request);
        result.organizationIds().forEach(organizationId -> audit.record(
                principal(authentication).id(), organizationId, "MEMBERSHIP_PROVISIONED",
                "USER", result.user().getId().toString(), request));
        return new ProvisionedUserView(result.user().getId(), result.user().getName(),
                result.user().getEmail(), result.created(), result.activationToken(),
                result.activationExpiresAt(), result.organizationIds());
    }

    @PostMapping("/users/{id}/recovery-token")
    IssuedTokenView recovery(@PathVariable UUID id, Authentication authentication,
            HttpServletRequest request) {
        User target = users.findById(id).orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "user_not_found", "Usuário não encontrado."));
        AccountTokenService.IssuedToken token = accountTokens.issueRecovery(target);
        audit.record(principal(authentication).id(), null, "RECOVERY_TOKEN_CREATED", "USER",
                id.toString(), request);
        return new IssuedTokenView(token.token(), token.expiresAt());
    }

    @PatchMapping("/users/{id}")
    UserView updateUser(@PathVariable UUID id, @Valid @RequestBody UpdateUser body,
            Authentication authentication, HttpServletRequest request) {
        AuthenticatedUser actor = principal(authentication);
        PlatformAdministrationService.UpdatedUser result = administration.update(
                id, actor.id(), body.name(), body.enabled(), body.temporaryPassword(),
                body.organizations().stream()
                        .map(value -> new PlatformAdministrationService.OrganizationAccess(
                                value.organizationId(), value.role()))
                        .toList());
        audit.record(actor.id(), null, "USER_UPDATED", "USER", id.toString(), request);
        if (result.passwordChanged()) {
            audit.record(actor.id(), null, "USER_PASSWORD_RESET_BY_ADMIN", "USER", id.toString(), request);
        }
        result.changedOrganizationIds().forEach(organizationId -> audit.record(
                actor.id(), organizationId, "MEMBERSHIP_UPDATED", "USER", id.toString(), request));
        return UserView.from(result.user(), result.memberships().stream()
                .map(UserMembershipView::from).toList());
    }

    private AuthenticatedUser principal(Authentication auth) { return (AuthenticatedUser) auth.getPrincipal(); }
    private ApiException notFound() { return new ApiException(HttpStatus.NOT_FOUND,
            "organization_not_found", "Organização não encontrada."); }

    public record CreateOrganization(
            @NotBlank @Pattern(regexp = "[a-z0-9]+(?:-[a-z0-9]+)*") @Size(max = 80) String slug,
            @NotBlank @Size(max = 160) String displayName) {}
    public record UpdateOrganization(@Pattern(regexp = ".*\\S.*") @Size(min = 1, max = 160) String displayName,
            UpdateOrganizationStatus status) {}
    public enum UpdateOrganizationStatus { ACTIVE, SUSPENDED }
    public record OrganizationView(UUID id, String slug, String displayName,
            OrganizationStatus status) {
        static OrganizationView from(Organization value) {
            return new OrganizationView(value.getId(), value.getSlug(), value.getDisplayName(), value.getStatus());
        }
    }
    public record ProvisionUser(@NotBlank @Size(max = 160) String name,
            @NotBlank @Email @Size(max = 320) String email,
            @NotEmpty @Size(max = 50) List<@Valid OrganizationAccessRequest> organizations) {}
    public record OrganizationAccessRequest(@NotNull UUID organizationId, MembershipRole role) {
        public OrganizationAccessRequest { if (role == null) role = MembershipRole.VIEWER; }
    }
    public record UpdateUser(@NotBlank @Size(max = 160) String name,
            @NotNull Boolean enabled,
            @NotNull @Size(max = 50) List<@Valid OrganizationAccessRequest> organizations,
            @Size(min = 12, max = 128) String temporaryPassword) {}
    public record ProvisionedUserView(UUID id, String name, String email, boolean created,
            String activationToken, Instant activationExpiresAt, List<UUID> organizationIds) {}
    public record UserView(UUID id, String name, String email, PlatformRole platformRole,
            boolean enabled, boolean passwordChangeRequired, List<UserMembershipView> memberships) {
        static UserView from(User value, List<UserMembershipView> memberships) {
            return new UserView(value.getId(), value.getName(), value.getEmail(),
                    value.getPlatformRole(), value.isEnabled(), value.isPasswordChangeRequired(), memberships);
        }
    }
    public record UserMembershipView(UUID organizationId, String organizationName,
            String organizationSlug, OrganizationStatus organizationStatus,
            MembershipRole role, MembershipStatus status) {
        static UserMembershipView from(OrganizationMembership value) {
            return new UserMembershipView(value.getOrganization().getId(),
                    value.getOrganization().getDisplayName(), value.getOrganization().getSlug(),
                    value.getOrganization().getStatus(), value.getRole(), value.getStatus());
        }
    }
    public record IssuedTokenView(String token, Instant expiresAt) {}
}
