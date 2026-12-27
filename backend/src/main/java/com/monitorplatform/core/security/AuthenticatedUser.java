package com.monitorplatform.core.security;

import com.monitorplatform.core.identity.PlatformRole;
import com.monitorplatform.core.identity.User;
import java.io.Serializable;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

public record AuthenticatedUser(
        UUID id,
        String name,
        String email,
        String passwordHash,
        boolean enabled,
        PlatformRole platformRole,
        boolean passwordChangeRequired) implements UserDetails, Serializable {

    public static AuthenticatedUser from(User user) {
        return new AuthenticatedUser(user.getId(), user.getName(), user.getEmail(),
                user.getPasswordHash(), user.isEnabled(), user.getPlatformRole(),
                user.isPasswordChangeRequired());
    }

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        return platformRole == PlatformRole.PLATFORM_ADMIN
                ? List.of(new SimpleGrantedAuthority("ROLE_PLATFORM_ADMIN"))
                : List.of();
    }

    @Override public String getPassword() { return passwordHash; }
    @Override public String getUsername() { return email; }
    @Override public boolean isAccountNonExpired() { return true; }
    @Override public boolean isAccountNonLocked() { return true; }
    @Override public boolean isCredentialsNonExpired() { return true; }
    @Override public boolean isEnabled() { return enabled; }
}
