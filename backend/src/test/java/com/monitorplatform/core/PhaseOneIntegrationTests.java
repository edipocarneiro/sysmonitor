package com.monitorplatform.core;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.monitoring.MonitorWorkerProperties;
import com.monitorplatform.core.operations.AlertSecretCipher;
import com.monitorplatform.core.operations.TelegramBotClient;
import com.monitorplatform.core.security.LoginLockoutAlerts;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.bootstrap.enabled=true",
        "app.bootstrap.admin-email=admin@example.test",
        "app.bootstrap.admin-name=Initial Admin",
        "app.bootstrap.admin-password=Phase-one bootstrap passphrase!",
        "app.bootstrap.organization-slug=initial-org",
        "app.bootstrap.organization-name=Initial Organization"
})
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class PhaseOneIntegrationTests {
    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    @Container
    @ServiceConnection(name = "redis")
    static final GenericContainer<?> redis = new GenericContainer<>(DockerImageName.parse("redis:8-alpine"))
            .withExposedPorts(6379);

    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate state;

    private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
    private final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies)
            .connectTimeout(Duration.ofSeconds(3)).build();
    private String csrf;

    @Test
    @Order(1)
    void bootstrapUsesArgon2idAndForcesRotation() throws Exception {
        String hash = jdbc.queryForObject("SELECT password_hash FROM app_users WHERE email = 'admin@example.test'",
                String.class);
        Boolean rotation = jdbc.queryForObject(
                "SELECT password_change_required FROM app_users WHERE email = 'admin@example.test'", Boolean.class);
        assertThat(hash).startsWith("$argon2id$");
        assertThat(rotation).isTrue();
    }

    @Test
    @Order(2)
    void loginCsrfTenantEntryAndLastAdminProtectionWork() throws Exception {
        csrf = jsonValue(send("GET", "/api/v1/auth/csrf", null, null).body(), "token");

        HttpResponse<String> noCsrf = send("POST", "/api/v1/auth/login",
                "{\"email\":\"admin@example.test\",\"password\":\"Phase-one bootstrap passphrase!\"}", null);
        assertThat(noCsrf.statusCode()).isEqualTo(403);

        HttpResponse<String> login = send("POST", "/api/v1/auth/login",
                "{\"email\":\"admin@example.test\",\"password\":\"Phase-one bootstrap passphrase!\"}", csrf);
        assertThat(login.statusCode()).isEqualTo(200);
        assertThat(login.body()).contains("\"passwordChangeRequired\":true");
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM security_audit_records WHERE action = 'AUTH_LOGIN_SUCCESS'", Long.class))
                .isEqualTo(1L);
        assertThat(send("GET", "/api/v1/me", null, null).statusCode()).isEqualTo(200);

        HttpResponse<String> created = send("POST", "/api/v1/platform/organizations",
                "{\"slug\":\"second-org\",\"displayName\":\"Second Organization\"}", csrf);
        assertThat(created.statusCode()).isEqualTo(201);
        String organizationId = jsonValue(created.body(), "id");
        assertThat(send("GET", "/api/v1/orgs/second-org", null, null).statusCode()).isEqualTo(403);
        assertThat(send("POST", "/api/v1/platform/organizations/" + organizationId + "/enter",
                "{}", csrf).statusCode()).isEqualTo(204);
        assertThat(send("GET", "/api/v1/orgs/second-org", null, null).statusCode()).isEqualTo(200);

        String membershipId = jdbc.queryForObject("SELECT m.id::text FROM organization_memberships m "
                + "JOIN organizations o ON o.id=m.organization_id WHERE o.slug='initial-org'", String.class);
        HttpResponse<String> protectedAdmin = send("PATCH",
                "/api/v1/orgs/initial-org/memberships/" + membershipId,
                "{\"role\":\"VIEWER\"}", csrf);
        assertThat(protectedAdmin.statusCode()).isEqualTo(409);
        assertThat(protectedAdmin.body()).contains("last_admin_protected");

        HttpResponse<String> suspended = send("PATCH",
                "/api/v1/platform/organizations/" + organizationId,
                "{\"status\":\"SUSPENDED\"}", csrf);
        assertThat(suspended.statusCode()).isEqualTo(200);
        assertThat(suspended.body()).contains("\"status\":\"SUSPENDED\"");
        HttpResponse<String> suspendedEntry = send("POST", "/api/v1/platform/organizations/" + organizationId + "/enter",
                "{}", csrf);
        assertThat(suspendedEntry.statusCode()).isEqualTo(409);
        assertThat(suspendedEntry.body()).contains("organization_suspended");

        HttpResponse<String> reactivated = send("PATCH",
                "/api/v1/platform/organizations/" + organizationId,
                "{\"status\":\"ACTIVE\"}", csrf);
        assertThat(reactivated.statusCode()).isEqualTo(200);
        assertThat(reactivated.body()).contains("\"status\":\"ACTIVE\"");

        assertThat(send("DELETE", "/api/v1/platform/organizations/" + organizationId,
                null, csrf).statusCode()).isEqualTo(204);
        assertThat(send("GET", "/api/v1/platform/organizations?size=100", null, null).body())
                .doesNotContain("second-org");
        assertThat(send("GET", "/api/v1/platform/organizations?size=100&includeArchived=true",
                null, null).body()).contains("second-org", "\"status\":\"ARCHIVED\"");
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM security_audit_records WHERE action = 'ORGANIZATION_ARCHIVED'",
                Long.class)).isEqualTo(1L);
    }

    @Test
    @Order(3)
    void consecutiveLoginFailuresLockForOneHourAndOnlyRepeatedLocksNotify() throws Exception {
        csrf = jsonValue(send("GET", "/api/v1/auth/csrf", null, null).body(), "token");
        String email = "admin@example.test";
        String correct = "Phase-one bootstrap passphrase!";
        assertThat(login(email, "wrong").statusCode()).isEqualTo(401);
        assertThat(login(email, correct).statusCode()).isEqualTo(200);
        assertThat(send("POST", "/api/v1/auth/logout", null, csrf).statusCode()).isEqualTo(204);
        csrf = jsonValue(send("GET", "/api/v1/auth/csrf", null, null).body(), "token");
        assertThat(login(email, "wrong").statusCode()).isEqualTo(401);
        HttpResponse<String> locked = login("ADMIN@example.test", "wrong");
        assertThat(locked.statusCode()).isEqualTo(429);
        assertThat(locked.body()).contains("login_rate_limited");
        assertThat(locked.headers().firstValue("Retry-After")).contains("3600");

        String lock = state.keys("monitor:login:v2:*:locked").iterator().next();
        String queue = "monitor:login:v2:alerts";
        assertThat(state.getExpire(lock)).isBetween(3590L, 3600L);
        state.expire(lock, Duration.ofSeconds(60));
        assertThat(login(email, correct).statusCode()).isEqualTo(429);
        assertThat(login(email, "wrong").statusCode()).isEqualTo(429);
        assertThat(state.getExpire(lock)).isBetween(1L, 60L);
        assertThat(state.opsForZSet().size(queue)).isZero();

        state.delete(lock); // Advance past the first lock in the isolated Redis container.
        assertThat(login(email, "wrong").statusCode()).isEqualTo(401);
        assertThat(login(email, "wrong").statusCode()).isEqualTo(429);
        assertThat(login(email, "wrong").statusCode()).isEqualTo(429);
        assertThat(state.opsForZSet().size(queue)).isOne();
        String event = state.opsForZSet().range(queue, 0, 0).iterator().next();
        String payload = "monitor:login:v2:alert:" + event;
        assertThat(state.opsForValue().get(payload)).isEqualTo("a***@example.test");

        var worker = new MonitorWorkerProperties();
        worker.setEnabled(true);
        var telegram = mock(TelegramBotClient.class);
        var cipher = mock(AlertSecretCipher.class);
        when(cipher.decrypt("sealed")).thenReturn("test-bot");
        doThrow(new java.io.IOException()).doNothing().when(telegram)
                .send(eq("test-bot"), eq("42"), contains("a***@example.test"));
        var alerts = new LoginLockoutAlerts(worker, state, telegram, cipher, "sealed", "42");
        alerts.deliver();
        assertThat(state.hasKey(payload)).isTrue();
        state.opsForZSet().add(queue, event, 0); // Make the retry due.
        alerts.deliver();
        alerts.deliver();
        verify(telegram, times(2)).send(eq("test-bot"), eq("42"), contains("a***@example.test"));
        assertThat(state.hasKey(payload)).isFalse();
        assertThat(state.opsForZSet().size(queue)).isZero();
    }

    private HttpResponse<String> login(String email, String password) throws Exception {
        return send("POST", "/api/v1/auth/login",
                "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}", csrf);
    }

    private HttpResponse<String> send(String method, String path, String body, String csrfToken) throws Exception {
        HttpRequest.BodyPublisher publisher = body == null
                ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body);
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(5)).method(method, publisher)
                .header("Content-Type", "application/json");
        if (csrfToken != null) request.header("X-XSRF-TOKEN", csrfToken);
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String jsonValue(String json, String field) {
        Matcher matcher = Pattern.compile("\\\"" + field + "\\\"\\s*:\\s*\\\"([^\\\"]+)\\\"").matcher(json);
        assertThat(matcher.find()).as("field %s in %s", field, json).isTrue();
        return matcher.group(1);
    }
}
