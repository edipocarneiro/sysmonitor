package com.monitorplatform.core.config;

import com.monitorplatform.core.security.AbsoluteSessionLifetimeFilter;
import com.monitorplatform.core.security.CorrelationIdFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.InvalidCsrfTokenException;
import org.springframework.security.web.csrf.MissingCsrfTokenException;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration
public class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http,
            AbsoluteSessionLifetimeFilter absoluteSessionLifetimeFilter,
            CorsConfigurationSource corsConfigurationSource,
            @Value("${server.servlet.session.cookie.secure:false}") boolean secureCookie) throws Exception {
        CookieCsrfTokenRepository csrf = CookieCsrfTokenRepository.withHttpOnlyFalse();
        csrf.setCookiePath("/");
        csrf.setCookieCustomizer(builder -> builder.secure(secureCookie).sameSite("Lax"));
        return http
                .cors(cors -> cors.configurationSource(corsConfigurationSource))
                .csrf(configurer -> configurer.csrfTokenRepository(csrf)
                        .ignoringRequestMatchers("/api/v1/agent/**", "/api/v1/ingest/**", "/api/v1/heartbeat"))
                .authorizeHttpRequests(authorize -> authorize
                        .requestMatchers("/actuator/health", "/actuator/health/**", "/api/public/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/auth/csrf").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/login",
                                "/api/v1/auth/invitations/accept",
                                "/api/v1/auth/recovery/request",
                                "/api/v1/auth/recovery/reset").permitAll()
                        .requestMatchers("/api/v1/agent/**").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/ingest/**").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/heartbeat").permitAll()
                        .requestMatchers("/api/v1/platform/**").hasRole("PLATFORM_ADMIN")
                        .anyRequest().authenticated())
                .exceptionHandling(errors -> errors.authenticationEntryPoint((request, response, exception) -> {
                    writeProblem(request, response, 401, "authentication_required", "Unauthorized");
                }).accessDeniedHandler((request, response, exception) -> {
                    String code = exception instanceof MissingCsrfTokenException
                            || exception instanceof InvalidCsrfTokenException ? "csrf_invalid" : "access_denied";
                    writeProblem(request, response, 403, code, "Forbidden");
                }))
                .securityContext(context -> context.requireExplicitSave(false))
                .addFilterAfter(absoluteSessionLifetimeFilter, UsernamePasswordAuthenticationFilter.class)
                .build();
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new Argon2PasswordEncoder(16, 32, 1, 65536, 3);
    }

    @Bean
    AuthenticationManager authenticationManager(AuthenticationConfiguration configuration) throws Exception {
        return configuration.getAuthenticationManager();
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource(
            @Value("${app.security.allowed-origins:http://localhost:3000}") String origins) {
        CorsConfiguration config = new CorsConfiguration();
        List<String> allowedOrigins = Arrays.stream(origins.split(","))
                .map(String::trim).filter(value -> !value.isBlank()).toList();
        config.setAllowedOrigins(allowedOrigins);
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("Content-Type", "X-XSRF-TOKEN", "X-Correlation-ID"));
        config.setAllowCredentials(true);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", config);
        return source;
    }

    private static void writeProblem(HttpServletRequest request, HttpServletResponse response,
            int status, String code, String title) throws IOException {
        Object correlationId = request.getAttribute(CorrelationIdFilter.ATTRIBUTE);
        response.setStatus(status);
        response.setContentType("application/problem+json");
        response.getWriter().write("{\"type\":\"urn:monitor:problem:" + code
                + "\",\"title\":\"" + title + "\",\"status\":" + status
                + ",\"code\":\"" + code + "\",\"correlationId\":\"" + correlationId + "\"}");
    }
}
