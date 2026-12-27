package com.monitorplatform.core.identity;

import com.monitorplatform.core.security.PasswordPolicy;
import com.monitorplatform.core.security.SecureTokenService;
import com.monitorplatform.core.security.UserSessionService;
import com.monitorplatform.core.tenant.*;
import com.monitorplatform.core.web.ApiException;
import java.time.Duration;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AccountTokenService {
    private final OrganizationInvitationRepository invitations;
    private final PasswordRecoveryTokenRepository recoveryTokens;
    private final OrganizationMembershipRepository memberships;
    private final UserRepository users;
    private final SecureTokenService tokens;
    private final PasswordPolicy passwordPolicy;
    private final PasswordEncoder encoder;
    private final UserSessionService sessions;

    public AccountTokenService(OrganizationInvitationRepository invitations,
            PasswordRecoveryTokenRepository recoveryTokens,
            OrganizationMembershipRepository memberships, UserRepository users,
            SecureTokenService tokens, PasswordPolicy passwordPolicy,
            PasswordEncoder encoder, UserSessionService sessions) {
        this.invitations = invitations;
        this.recoveryTokens = recoveryTokens;
        this.memberships = memberships;
        this.users = users;
        this.tokens = tokens;
        this.passwordPolicy = passwordPolicy;
        this.encoder = encoder;
        this.sessions = sessions;
    }

    @Transactional
    public IssuedToken invite(Organization organization, String email, MembershipRole role, User actor) {
        String raw = tokens.generate();
        OrganizationInvitation invitation = invitations.save(new OrganizationInvitation(
                organization, email, role, tokens.hash(raw), Instant.now().plus(Duration.ofHours(24)), actor));
        return new IssuedToken(invitation.getId(), raw, invitation.getExpiresAt());
    }

    @Transactional
    public AcceptedInvitation acceptInvitation(String rawToken, String name, String password) {
        OrganizationInvitation invitation = invitations.findByTokenHash(tokens.hash(rawToken))
                .filter(value -> value.getUsedAt() == null && value.getExpiresAt().isAfter(Instant.now()))
                .orElseThrow(() -> invalidToken());
        if (invitation.getOrganization().getStatus() != OrganizationStatus.ACTIVE) throw invalidToken();

        User user = users.findByEmailIgnoreCase(invitation.getEmail()).orElseGet(() -> {
            if (name == null || name.isBlank()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "name_required", "Informe o nome para criar a conta.");
            }
            passwordPolicy.validate(password);
            return users.save(new User(name, invitation.getEmail(), encoder.encode(password)));
        });
        OrganizationMembership membership = memberships
                .findByOrganizationIdAndUserId(invitation.getOrganization().getId(), user.getId())
                .orElseGet(() -> new OrganizationMembership(invitation.getOrganization(), user,
                        invitation.getRole(), MembershipStatus.INVITED));
        membership.setRole(invitation.getRole());
        membership.setStatus(MembershipStatus.ACTIVE);
        memberships.save(membership);
        invitation.markUsed();
        return new AcceptedInvitation(user.getId(), invitation.getOrganization().getId(), membership.getId());
    }

    @Transactional
    public IssuedToken issueRecovery(User user) {
        return issuePasswordToken(user, Duration.ofMinutes(30));
    }

    @Transactional
    public IssuedToken issueActivation(User user) {
        return issuePasswordToken(user, Duration.ofHours(24));
    }

    private IssuedToken issuePasswordToken(User user, Duration validity) {
        String raw = tokens.generate();
        PasswordRecoveryToken token = recoveryTokens.save(new PasswordRecoveryToken(user,
                tokens.hash(raw), Instant.now().plus(validity)));
        return new IssuedToken(null, raw, token.getExpiresAt());
    }

    @Transactional
    public User resetPassword(String rawToken, String password) {
        PasswordRecoveryToken token = recoveryTokens.findByTokenHash(tokens.hash(rawToken))
                .filter(value -> value.getUsedAt() == null && value.getExpiresAt().isAfter(Instant.now()))
                .orElseThrow(() -> invalidToken());
        passwordPolicy.validate(password);
        User user = token.getUser();
        user.setPasswordHash(encoder.encode(password));
        user.setPasswordChangeRequired(false);
        token.markUsed();
        users.save(user);
        sessions.revokeAll(user.getEmail());
        return user;
    }

    private ApiException invalidToken() {
        return new ApiException(HttpStatus.BAD_REQUEST, "token_invalid", "Token inválido ou expirado.");
    }
    public record IssuedToken(java.util.UUID id, String token, Instant expiresAt) {}
    public record AcceptedInvitation(java.util.UUID userId, java.util.UUID organizationId,
            java.util.UUID membershipId) {}
}
