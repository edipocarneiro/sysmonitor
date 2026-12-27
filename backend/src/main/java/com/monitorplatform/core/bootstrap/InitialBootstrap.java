package com.monitorplatform.core.bootstrap;

import com.monitorplatform.core.identity.PlatformRole;
import com.monitorplatform.core.identity.User;
import com.monitorplatform.core.identity.UserRepository;
import com.monitorplatform.core.security.PasswordPolicy;
import com.monitorplatform.core.tenant.*;
import java.util.Set;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@EnableConfigurationProperties(BootstrapProperties.class)
public class InitialBootstrap implements ApplicationRunner {
    private static final Set<String> REFUSED = Set.of("change-me", "changeme", "admin12345678", "password123");
    private final BootstrapProperties properties;
    private final UserRepository users;
    private final OrganizationRepository organizations;
    private final OrganizationMembershipRepository memberships;
    private final PasswordEncoder encoder;
    private final PasswordPolicy passwordPolicy;

    public InitialBootstrap(BootstrapProperties properties, UserRepository users,
            OrganizationRepository organizations, OrganizationMembershipRepository memberships,
            PasswordEncoder encoder, PasswordPolicy passwordPolicy) {
        this.properties = properties;
        this.users = users;
        this.organizations = organizations;
        this.memberships = memberships;
        this.encoder = encoder;
        this.passwordPolicy = passwordPolicy;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!properties.enabled() || users.existsByPlatformRole(PlatformRole.PLATFORM_ADMIN)) return;
        require(properties.adminEmail(), "APP_BOOTSTRAP_ADMIN_EMAIL");
        require(properties.adminName(), "APP_BOOTSTRAP_ADMIN_NAME");
        require(properties.organizationSlug(), "APP_BOOTSTRAP_ORG_SLUG");
        require(properties.organizationName(), "APP_BOOTSTRAP_ORG_NAME");
        require(properties.adminPassword(), "APP_BOOTSTRAP_ADMIN_PASSWORD");
        if (REFUSED.contains(properties.adminPassword().toLowerCase())) {
            throw new IllegalStateException("Bootstrap password must not be a default value");
        }
        passwordPolicy.validate(properties.adminPassword());

        User admin = users.findByEmailIgnoreCase(properties.adminEmail()).orElseGet(() ->
                new User(properties.adminName(), properties.adminEmail(), encoder.encode(properties.adminPassword())));
        admin.setPlatformRole(PlatformRole.PLATFORM_ADMIN);
        admin.setPasswordChangeRequired(true);
        admin = users.save(admin);

        Organization organization = organizations.findBySlug(Organization.normalizeSlug(properties.organizationSlug()))
                .orElseGet(() -> organizations.save(new Organization(properties.organizationSlug(), properties.organizationName())));
        if (memberships.findByOrganizationIdAndUserId(organization.getId(), admin.getId()).isEmpty()) {
            memberships.save(new OrganizationMembership(organization, admin, MembershipRole.ADMIN, MembershipStatus.ACTIVE));
        }
    }

    private void require(String value, String name) {
        if (value == null || value.isBlank()) throw new IllegalStateException(name + " is required when bootstrap is enabled");
    }
}
