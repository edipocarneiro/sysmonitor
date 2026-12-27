package com.monitorplatform.core.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class AbsoluteSessionLifetimeFilter extends OncePerRequestFilter {
    public static final String AUTHENTICATED_AT = "monitor.authenticatedAt";
    private final Duration absoluteLifetime;
    public AbsoluteSessionLifetimeFilter(
            @Value("${app.security.absolute-session-lifetime:24h}") Duration absoluteLifetime) {
        this.absoluteLifetime = absoluteLifetime;
    }
    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        HttpSession session = request.getSession(false);
        if (session != null) {
            Instant authenticatedAt = (Instant) session.getAttribute(AUTHENTICATED_AT);
            if (authenticatedAt != null && authenticatedAt.plus(absoluteLifetime).isBefore(Instant.now())) {
                session.invalidate();
                SecurityContextHolder.clearContext();
                response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                response.setContentType("application/problem+json");
                response.getWriter().write("{\"code\":\"session_expired\",\"title\":\"Unauthorized\"}");
                return;
            }
        }
        filterChain.doFilter(request, response);
    }
}
