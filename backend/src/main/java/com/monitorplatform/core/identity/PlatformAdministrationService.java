package com.monitorplatform.core.identity;

import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.security.PasswordPolicy;
import com.monitorplatform.core.security.UserSessionService;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.MembershipStatus;
import com.monitorplatform.core.tenant.Organization;
import com.monitorplatform.core.tenant.OrganizationMembership;
import com.monitorplatform.core.tenant.OrganizationMembershipRepository;
import com.monitorplatform.core.tenant.OrganizationRepository;
import com.monitorplatform.core.tenant.OrganizationStatus;
import com.monitorplatform.core.web.ApiException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PlatformAdministrationService {
    private final UserRepository users;
    private final OrganizationRepository organizations;
    private final OrganizationMembershipRepository memberships;
    private final PasswordEncoder passwordEncoder;
    private final SecureTokenService tokens;
    private final AccountTokenService accountTokens;
    private final PasswordPolicy passwordPolicy;
    private final UserSessionService sessions;

    public PlatformAdministrationService(UserRepository users, OrganizationRepository organizations,
            OrganizationMembershipRepository memberships, PasswordEncoder passwordEncoder,
            SecureTokenService tokens, AccountTokenService accountTokens,
            PasswordPolicy passwordPolicy, UserSessionService sessions) {
        this.users = users;
        this.organizations = organizations;
        this.memberships = memberships;
        this.passwordEncoder = passwordEncoder;
        this.tokens = tokens;
        this.accountTokens = accountTokens;
        this.passwordPolicy = passwordPolicy;
        this.sessions = sessions;
    }

    @Transactional
    public ProvisionedUser provision(String name, String email, List<OrganizationAccess> requestedAccess) {
        Map<UUID, MembershipRole> accessByOrganization = new LinkedHashMap<>();
        requestedAccess.forEach(value -> accessByOrganization.put(value.organizationId(), value.role()));
        if (accessByOrganization.size() != requestedAccess.size()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "duplicate_organization_access",
                    "Cada organização deve aparecer apenas uma vez.");
        }

        Map<UUID, Organization> selectedOrganizations = new LinkedHashMap<>();
        organizations.findAllById(accessByOrganization.keySet()).forEach(value ->
                selectedOrganizations.put(value.getId(), value));
        if (selectedOrganizations.size() != accessByOrganization.size()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "organization_not_found",
                    "Uma das organizações selecionadas não existe.");
        }
        if (selectedOrganizations.values().stream().anyMatch(value -> value.getStatus() != OrganizationStatus.ACTIVE)) {
            throw new ApiException(HttpStatus.CONFLICT, "organization_suspended",
                    "Não é possível criar acesso para uma organização suspensa.");
        }

        String normalizedEmail = User.normalizeEmail(email);
        User user = users.findByEmailIgnoreCase(normalizedEmail).orElse(null);
        boolean created = user == null;
        AccountTokenService.IssuedToken activation = null;
        if (created) {
            user = new User(name, normalizedEmail, passwordEncoder.encode(tokens.generate()));
            user.setPasswordChangeRequired(true);
            user = users.save(user);
            activation = accountTokens.issueActivation(user);
        }
        User provisionedUser = user;

        for (Map.Entry<UUID, MembershipRole> entry : accessByOrganization.entrySet()) {
            Organization organization = selectedOrganizations.get(entry.getKey());
            OrganizationMembership membership = memberships
                    .findByOrganizationIdAndUserId(organization.getId(), provisionedUser.getId())
                    .orElseGet(() -> new OrganizationMembership(organization, provisionedUser,
                            entry.getValue(), MembershipStatus.ACTIVE));
            boolean removesActiveAdmin = membership.getRole() == MembershipRole.ADMIN
                    && membership.getStatus() == MembershipStatus.ACTIVE
                    && entry.getValue() != MembershipRole.ADMIN;
            if (removesActiveAdmin && provisionedUser.isEnabled()
                    && memberships.countActiveEnabledAdministrators(organization.getId()) <= 1) {
                throw new ApiException(HttpStatus.CONFLICT, "last_admin_protected",
                        "O último administrador ativo não pode ser rebaixado.");
            }
            membership.setRole(entry.getValue());
            membership.setStatus(MembershipStatus.ACTIVE);
            memberships.save(membership);
        }

        return new ProvisionedUser(provisionedUser, created, activation == null ? null : activation.token(),
                activation == null ? null : activation.expiresAt(),
                selectedOrganizations.values().stream().map(Organization::getId).toList());
    }

    @Transactional
    public UpdatedUser update(UUID userId, UUID actorId, String name, boolean enabled,
            String temporaryPassword, List<OrganizationAccess> requestedAccess) {
        User user = users.findById(userId).orElseThrow(() -> new ApiException(
                HttpStatus.NOT_FOUND, "user_not_found", "Usuário não encontrado."));
        if (userId.equals(actorId) && !enabled) {
            throw new ApiException(HttpStatus.CONFLICT, "self_disable_forbidden",
                    "Você não pode desativar a própria conta administrativa.");
        }
        if (user.isEnabled() && !enabled && user.getPlatformRole() == PlatformRole.PLATFORM_ADMIN
                && users.countByPlatformRoleAndEnabledTrue(PlatformRole.PLATFORM_ADMIN) <= 1) {
            throw new ApiException(HttpStatus.CONFLICT, "last_platform_admin_protected",
                    "O último administrador global ativo não pode ser desativado.");
        }

        Map<UUID, MembershipRole> accessByOrganization = normalizeAccess(requestedAccess);
        Map<UUID, Organization> selectedOrganizations = loadActiveOrganizations(accessByOrganization.keySet());
        Map<UUID, OrganizationMembership> currentMemberships = new LinkedHashMap<>();
        memberships.findAllByUserIdIn(List.of(userId)).forEach(value ->
                currentMemberships.put(value.getOrganization().getId(), value));

        for (OrganizationMembership membership : currentMemberships.values()) {
            MembershipRole requestedRole = accessByOrganization.get(membership.getOrganization().getId());
            boolean removesActiveAdmin = membership.getRole() == MembershipRole.ADMIN
                    && membership.getStatus() == MembershipStatus.ACTIVE && user.isEnabled()
                    && (!enabled || requestedRole != MembershipRole.ADMIN);
            if (removesActiveAdmin && memberships.countActiveEnabledAdministrators(
                    membership.getOrganization().getId()) <= 1) {
                throw new ApiException(HttpStatus.CONFLICT, "last_admin_protected",
                        "O último administrador ativo não pode perder o acesso.");
            }
        }

        Set<UUID> changedOrganizations = new LinkedHashSet<>();
        for (Map.Entry<UUID, MembershipRole> entry : accessByOrganization.entrySet()) {
            OrganizationMembership membership = currentMemberships.get(entry.getKey());
            if (membership == null) {
                membership = new OrganizationMembership(selectedOrganizations.get(entry.getKey()), user,
                        entry.getValue(), MembershipStatus.ACTIVE);
                changedOrganizations.add(entry.getKey());
            } else if (membership.getRole() != entry.getValue()
                    || membership.getStatus() != MembershipStatus.ACTIVE) {
                changedOrganizations.add(entry.getKey());
            }
            membership.setRole(entry.getValue());
            membership.setStatus(MembershipStatus.ACTIVE);
            memberships.save(membership);
            currentMemberships.put(entry.getKey(), membership);
        }
        currentMemberships.values().stream()
                .filter(value -> !accessByOrganization.containsKey(value.getOrganization().getId()))
                .filter(value -> value.getStatus() != MembershipStatus.SUSPENDED)
                .forEach(value -> {
                    value.setStatus(MembershipStatus.SUSPENDED);
                    memberships.save(value);
                    changedOrganizations.add(value.getOrganization().getId());
                });

        boolean passwordChanged = temporaryPassword != null && !temporaryPassword.isBlank();
        if (passwordChanged) {
            passwordPolicy.validate(temporaryPassword);
            user.setPasswordHash(passwordEncoder.encode(temporaryPassword));
            user.setPasswordChangeRequired(true);
        }
        boolean disabledNow = user.isEnabled() && !enabled;
        user.setName(name);
        user.setEnabled(enabled);
        users.save(user);
        if (passwordChanged || disabledNow) sessions.revokeAll(user.getEmail());

        return new UpdatedUser(user, List.copyOf(currentMemberships.values()),
                List.copyOf(changedOrganizations), passwordChanged);
    }

    private Map<UUID, MembershipRole> normalizeAccess(List<OrganizationAccess> requestedAccess) {
        Map<UUID, MembershipRole> accessByOrganization = new LinkedHashMap<>();
        requestedAccess.forEach(value -> accessByOrganization.put(value.organizationId(), value.role()));
        if (accessByOrganization.size() != requestedAccess.size()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "duplicate_organization_access",
                    "Cada organização deve aparecer apenas uma vez.");
        }
        return accessByOrganization;
    }

    private Map<UUID, Organization> loadActiveOrganizations(Set<UUID> organizationIds) {
        Map<UUID, Organization> selected = new LinkedHashMap<>();
        organizations.findAllById(organizationIds).forEach(value -> selected.put(value.getId(), value));
        if (selected.size() != organizationIds.size()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "organization_not_found",
                    "Uma das organizações selecionadas não existe.");
        }
        if (selected.values().stream().anyMatch(value -> value.getStatus() != OrganizationStatus.ACTIVE)) {
            throw new ApiException(HttpStatus.CONFLICT, "organization_suspended",
                    "Não é possível criar acesso para uma organização suspensa.");
        }
        return selected;
    }

    public record OrganizationAccess(UUID organizationId, MembershipRole role) {}
    public record ProvisionedUser(User user, boolean created, String activationToken,
            Instant activationExpiresAt, List<UUID> organizationIds) {}
    public record UpdatedUser(User user, List<OrganizationMembership> memberships,
            List<UUID> changedOrganizationIds, boolean passwordChanged) {}
}
