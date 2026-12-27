package com.monitorplatform.core.web;

import com.monitorplatform.core.identity.*;
import com.monitorplatform.core.security.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.AccountStatusException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    private final AuthenticationManager authenticationManager;
    private final LoginRateLimiter rateLimiter;
    private final UserSessionService sessions;
    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final PasswordPolicy passwordPolicy;
    private final AccountTokenService accountTokens;
    private final AuditService audit;

    public AuthController(AuthenticationManager authenticationManager, LoginRateLimiter rateLimiter,
            UserSessionService sessions, UserRepository users, PasswordEncoder encoder,
            PasswordPolicy passwordPolicy, AccountTokenService accountTokens, AuditService audit) {
        this.authenticationManager = authenticationManager;
        this.rateLimiter = rateLimiter;
        this.sessions = sessions;
        this.users = users;
        this.encoder = encoder;
        this.passwordPolicy = passwordPolicy;
        this.accountTokens = accountTokens;
        this.audit = audit;
    }

    @GetMapping("/csrf")
    Map<String, String> csrf(CsrfToken token) {
        return Map.of("headerName", token.getHeaderName(), "token", token.getToken());
    }

    @PostMapping("/login")
    LoginResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest request) {
        String email = User.normalizeEmail(body.email());
        String ip = clientIp(request);
        rateLimiter.check(email, ip);
        try {
            Authentication authentication = authenticationManager.authenticate(
                    UsernamePasswordAuthenticationToken.unauthenticated(email, body.password()));
            AuthenticatedUser principal = (AuthenticatedUser) authentication.getPrincipal();
            rateLimiter.success(email);
            sessions.makeRoomForLogin(principal.email());
            SecurityContextHolder.getContext().setAuthentication(authentication);
            HttpSession session = request.getSession(true);
            session.setAttribute(AbsoluteSessionLifetimeFilter.AUTHENTICATED_AT, Instant.now());
            audit.record(principal.id(), null, "AUTH_LOGIN_SUCCESS", "USER",
                    principal.id().toString(), request);
            return LoginResponse.from(principal);
        } catch (BadCredentialsException | AccountStatusException exception) {
            audit.record(null, null, "AUTH_LOGIN_FAILURE", "IDENTITY", null, request);
            rateLimiter.failure(email, ip);
            progressiveDelay();
            throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid_credentials",
                    "Invalid email or password.");
        }
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(Authentication authentication, HttpServletRequest request) {
        if (authentication != null && authentication.getPrincipal() instanceof AuthenticatedUser user) {
            audit.record(user.id(), null, "AUTH_LOGOUT", "USER", user.id().toString(), request);
        }
        HttpSession session = request.getSession(false);
        if (session != null) session.invalidate();
        SecurityContextHolder.clearContext();
    }

    @PostMapping("/password/change")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changePassword(@Valid @RequestBody ChangePasswordRequest body, Authentication authentication,
            HttpServletRequest request) {
        AuthenticatedUser principal = principal(authentication);
        User user = users.findById(principal.id()).orElseThrow();
        if (!encoder.matches(body.currentPassword(), user.getPasswordHash())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "current_password_invalid", "Incorrect current password.");
        }
        passwordPolicy.validate(body.newPassword());
        user.setPasswordHash(encoder.encode(body.newPassword()));
        user.setPasswordChangeRequired(false);
        users.save(user);
        audit.record(user.getId(), null, "PASSWORD_CHANGED", "USER", user.getId().toString(), request);
        sessions.revokeAll(user.getEmail());
        HttpSession session = request.getSession(false);
        if (session != null) session.invalidate();
        SecurityContextHolder.clearContext();
    }

    @PostMapping("/invitations/accept")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void acceptInvitation(@Valid @RequestBody AcceptInvitationRequest body, HttpServletRequest request) {
        AccountTokenService.AcceptedInvitation accepted = accountTokens
                .acceptInvitation(body.token(), body.name(), body.password());
        audit.record(accepted.userId(), accepted.organizationId(), "INVITATION_ACCEPTED", "MEMBERSHIP",
                accepted.membershipId().toString(), request);
    }

    @PostMapping("/recovery/request")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String, String> requestRecovery(@Valid @RequestBody RecoveryRequest body, HttpServletRequest request) {
        users.findByEmailIgnoreCase(body.email()).ifPresent(user -> {
            accountTokens.issueRecovery(user);
            audit.record(user.getId(), null, "RECOVERY_REQUESTED", "USER", user.getId().toString(), request);
        });
        return Map.of("status", "accepted");
    }

    @PostMapping("/recovery/reset")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reset(@Valid @RequestBody RecoveryReset body, HttpServletRequest request) {
        User user = accountTokens.resetPassword(body.token(), body.password());
        audit.record(user.getId(), null, "PASSWORD_RECOVERED", "USER", user.getId().toString(), request);
    }

    private AuthenticatedUser principal(Authentication authentication) {
        if (authentication == null || !(authentication.getPrincipal() instanceof AuthenticatedUser user)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "authentication_required", "Authentication required.");
        }
        return user;
    }
    private String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        return forwarded == null ? request.getRemoteAddr() : forwarded.split(",", 2)[0].trim();
    }
    private void progressiveDelay() {
        try {
            Thread.sleep(200);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
        }
    }

    public record LoginRequest(@NotBlank @Email @Size(max = 320) String email,
            @NotBlank @Size(max = 128) String password) {}
    public record LoginResponse(java.util.UUID id, String name, String email,
            PlatformRole platformRole, boolean passwordChangeRequired) {
        static LoginResponse from(AuthenticatedUser user) {
            return new LoginResponse(user.id(), user.name(), user.email(), user.platformRole(),
                    user.passwordChangeRequired());
        }
    }
    public record ChangePasswordRequest(@NotBlank String currentPassword, @NotBlank String newPassword) {}
    public record AcceptInvitationRequest(@NotBlank String token, String name, String password) {}
    public record RecoveryRequest(@NotBlank @Email String email) {}
    public record RecoveryReset(@NotBlank String token, @NotBlank String password) {}
}
