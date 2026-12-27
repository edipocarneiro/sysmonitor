package com.monitorplatform.core.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.when;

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
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;

class PlatformAdministrationServiceTests {
    private UserRepository users;
    private OrganizationRepository organizations;
    private OrganizationMembershipRepository memberships;
    private AccountTokenService accountTokens;
    private PasswordEncoder encoder;
    private UserSessionService sessions;
    private PlatformAdministrationService service;

    @BeforeEach
    void setUp() {
        users = mock(UserRepository.class);
        organizations = mock(OrganizationRepository.class);
        memberships = mock(OrganizationMembershipRepository.class);
        accountTokens = mock(AccountTokenService.class);
        encoder = mock(PasswordEncoder.class);
        sessions = mock(UserSessionService.class);
        when(encoder.encode(any())).thenReturn("argon2-hash");
        when(users.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(memberships.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        service = new PlatformAdministrationService(users, organizations, memberships,
                encoder, new SecureTokenService(), accountTokens, new PasswordPolicy(), sessions);
    }

    @Test
    void createsAccountWithUnknownPasswordAndActiveMembership() {
        Organization organization = new Organization("operations", "Operations");
        when(organizations.findAllById(any())).thenReturn(List.of(organization));
        when(users.findByEmailIgnoreCase("operator@example.test")).thenReturn(Optional.empty());
        when(memberships.findByOrganizationIdAndUserId(any(), any())).thenReturn(Optional.empty());
        when(accountTokens.issueActivation(any())).thenReturn(new AccountTokenService.IssuedToken(
                null, "setup-token", Instant.parse("2026-08-26T12:00:00Z")));

        PlatformAdministrationService.ProvisionedUser result = service.provision(
                "New Operator", "Operator@Example.Test",
                List.of(new PlatformAdministrationService.OrganizationAccess(
                        organization.getId(), MembershipRole.OPERATOR)));

        assertThat(result.created()).isTrue();
        assertThat(result.user().getEmail()).isEqualTo("operator@example.test");
        assertThat(result.user().isPasswordChangeRequired()).isTrue();
        assertThat(result.activationToken()).isEqualTo("setup-token");
        ArgumentCaptor<OrganizationMembership> membership = ArgumentCaptor.forClass(OrganizationMembership.class);
        verify(memberships).save(membership.capture());
        assertThat(membership.getValue().getOrganization().getId()).isEqualTo(organization.getId());
        assertThat(membership.getValue().getRole()).isEqualTo(MembershipRole.OPERATOR);
        assertThat(membership.getValue().getStatus()).isEqualTo(MembershipStatus.ACTIVE);
    }

    @Test
    void linksExistingIdentityWithoutIssuingAnotherActivationToken() {
        Organization organization = new Organization("operations", "Operations");
        User existing = new User("Existing User", "user@example.test", "hash");
        OrganizationMembership membership = new OrganizationMembership(organization, existing,
                MembershipRole.VIEWER, MembershipStatus.SUSPENDED);
        when(organizations.findAllById(any())).thenReturn(List.of(organization));
        when(users.findByEmailIgnoreCase("user@example.test")).thenReturn(Optional.of(existing));
        when(memberships.findByOrganizationIdAndUserId(organization.getId(), existing.getId()))
                .thenReturn(Optional.of(membership));

        PlatformAdministrationService.ProvisionedUser result = service.provision(
                "Ignored Name", "user@example.test",
                List.of(new PlatformAdministrationService.OrganizationAccess(
                        organization.getId(), MembershipRole.ADMIN)));

        assertThat(result.created()).isFalse();
        assertThat(result.activationToken()).isNull();
        assertThat(membership.getRole()).isEqualTo(MembershipRole.ADMIN);
        assertThat(membership.getStatus()).isEqualTo(MembershipStatus.ACTIVE);
    }

    @Test
    void refusesAccessToSuspendedOrganization() {
        Organization organization = new Organization("suspended", "Suspended");
        organization.setStatus(OrganizationStatus.SUSPENDED);
        when(organizations.findAllById(any())).thenReturn(List.of(organization));

        assertThatThrownBy(() -> service.provision("User", "user@example.test",
                List.of(new PlatformAdministrationService.OrganizationAccess(
                        organization.getId(), MembershipRole.VIEWER))))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("suspended organization");
    }

    @Test
    void preservesLastActiveTenantAdministratorDuringGlobalProvisioning() {
        Organization organization = new Organization("operations", "Operations");
        User existing = new User("Tenant Admin", "admin@example.test", "hash");
        OrganizationMembership membership = new OrganizationMembership(organization, existing,
                MembershipRole.ADMIN, MembershipStatus.ACTIVE);
        when(organizations.findAllById(any())).thenReturn(List.of(organization));
        when(users.findByEmailIgnoreCase("admin@example.test")).thenReturn(Optional.of(existing));
        when(memberships.findByOrganizationIdAndUserId(organization.getId(), existing.getId()))
                .thenReturn(Optional.of(membership));
        when(memberships.countActiveEnabledAdministrators(organization.getId())).thenReturn(1L);

        assertThatThrownBy(() -> service.provision("Tenant Admin", "admin@example.test",
                List.of(new PlatformAdministrationService.OrganizationAccess(
                        organization.getId(), MembershipRole.VIEWER))))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("last active administrator");
    }

    @Test
    void replacesOrganizationAccessAndSetsTemporaryPassword() {
        Organization kept = new Organization("operations", "Operations");
        Organization removed = new Organization("legacy", "Legacy");
        User user = new User("Old Name", "user@example.test", "old-hash");
        OrganizationMembership keptMembership = new OrganizationMembership(kept, user,
                MembershipRole.VIEWER, MembershipStatus.ACTIVE);
        OrganizationMembership removedMembership = new OrganizationMembership(removed, user,
                MembershipRole.OPERATOR, MembershipStatus.ACTIVE);
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
        when(organizations.findAllById(any())).thenReturn(List.of(kept));
        when(memberships.findAllByUserIdIn(any())).thenReturn(List.of(keptMembership, removedMembership));

        PlatformAdministrationService.UpdatedUser result = service.update(user.getId(),
                java.util.UUID.randomUUID(), "Updated Name", true, "temporary phrase 2026",
                List.of(new PlatformAdministrationService.OrganizationAccess(
                        kept.getId(), MembershipRole.ADMIN)));

        assertThat(result.user().getName()).isEqualTo("Updated Name");
        assertThat(result.user().isPasswordChangeRequired()).isTrue();
        assertThat(keptMembership.getRole()).isEqualTo(MembershipRole.ADMIN);
        assertThat(keptMembership.getStatus()).isEqualTo(MembershipStatus.ACTIVE);
        assertThat(removedMembership.getStatus()).isEqualTo(MembershipStatus.SUSPENDED);
        assertThat(result.changedOrganizationIds()).containsExactlyInAnyOrder(kept.getId(), removed.getId());
        verify(encoder).encode("temporary phrase 2026");
        verify(sessions).revokeAll("user@example.test");
    }

    @Test
    void refusesToDisableLastActiveTenantAdministrator() {
        Organization organization = new Organization("operations", "Operations");
        User user = new User("Tenant Admin", "admin@example.test", "hash");
        OrganizationMembership membership = new OrganizationMembership(organization, user,
                MembershipRole.ADMIN, MembershipStatus.ACTIVE);
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
        when(organizations.findAllById(any())).thenReturn(List.of(organization));
        when(memberships.findAllByUserIdIn(any())).thenReturn(List.of(membership));
        when(memberships.countActiveEnabledAdministrators(organization.getId())).thenReturn(1L);

        assertThatThrownBy(() -> service.update(user.getId(), java.util.UUID.randomUUID(),
                user.getName(), false, null, List.of(new PlatformAdministrationService.OrganizationAccess(
                        organization.getId(), MembershipRole.ADMIN))))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("last active administrator");
        verify(sessions, never()).revokeAll(any());
    }
}
