package com.monitorplatform.core;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;

import com.monitorplatform.core.identity.User;
import com.monitorplatform.core.identity.UserRepository;
import com.monitorplatform.core.operations.CvEngineSimulation;
import com.monitorplatform.core.monitoring.MonitorNetworkPolicy;
import com.monitorplatform.core.monitoring.PinnedHttpTransport;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.MembershipStatus;
import com.monitorplatform.core.tenant.Organization;
import com.monitorplatform.core.tenant.OrganizationMembership;
import com.monitorplatform.core.tenant.OrganizationMembershipRepository;
import com.monitorplatform.core.tenant.OrganizationRepository;
import java.io.ByteArrayOutputStream;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPOutputStream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.containers.wait.strategy.Wait;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.bootstrap.enabled=true",
        "app.bootstrap.admin-email=phase3@example.test",
        "app.bootstrap.admin-name=Phase Three Admin",
        "app.bootstrap.admin-password=Phase-three bootstrap passphrase!",
        "app.bootstrap.organization-slug=phase-three-org",
        "app.bootstrap.organization-name=Phase Three Organization"
})
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
class PhaseThreeIntegrationTests {
    private static final String CLICKHOUSE_USER = "monitor_test";
    private static final String CLICKHOUSE_PASSWORD = "monitor_test_password";
    @Container @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    @Container @ServiceConnection(name = "redis")
    static final GenericContainer<?> redis = new GenericContainer<>(DockerImageName.parse("redis:8-alpine"))
            .withExposedPorts(6379);

    @Container
    static final GenericContainer<?> clickHouse = new GenericContainer<>(
            DockerImageName.parse("clickhouse/clickhouse-server:26.7.3.19"))
            .withEnv("CLICKHOUSE_USER", CLICKHOUSE_USER)
            .withEnv("CLICKHOUSE_PASSWORD", CLICKHOUSE_PASSWORD)
            .withExposedPorts(8123).waitingFor(Wait.forHttp("/ping")
                    .withBasicCredentials(CLICKHOUSE_USER, CLICKHOUSE_PASSWORD).forStatusCode(200));

    @DynamicPropertySource
    static void clickHouseProperties(DynamicPropertyRegistry registry) {
        byte[] key = new byte[32];
        new java.security.SecureRandom().nextBytes(key);
        registry.add("app.alerts.encryption-key", () -> java.util.Base64.getEncoder().encodeToString(key));
        registry.add("app.clickhouse.enabled", () -> true);
        registry.add("app.clickhouse.url", () -> "http://" + clickHouse.getHost() + ":"
                + clickHouse.getMappedPort(8123));
        registry.add("app.clickhouse.username", () -> CLICKHOUSE_USER);
        registry.add("app.clickhouse.password", () -> CLICKHOUSE_PASSWORD);
    }

    @LocalServerPort int port;
    @MockitoBean MonitorNetworkPolicy network;
    @MockitoBean PinnedHttpTransport transport;
    @Autowired JdbcTemplate jdbc;
    @Autowired OrganizationRepository organizations;
    @Autowired UserRepository users;
    @Autowired OrganizationMembershipRepository memberships;
    @Autowired PasswordEncoder passwords;
    @Autowired ObjectMapper mapper;
    private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
    private final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies)
            .connectTimeout(Duration.ofSeconds(3)).build();

    @Test
    void individualBatchGzipIdempotencyAndRetentionWork() throws Exception {
        String csrf = jsonValue(send("GET", "/api/v1/auth/csrf", null, null, null).body(), "token");
        assertThat(send("POST", "/api/v1/auth/login",
                "{\"email\":\"phase3@example.test\",\"password\":\"Phase-three bootstrap passphrase!\"}",
                csrf, null).statusCode()).isEqualTo(200);
        HttpResponse<String> system = send("POST", "/api/v1/orgs/phase-three-org/systems",
                "{\"name\":\"Orders API\",\"slug\":\"orders-api\",\"criticality\":\"HIGH\"}",
                csrf, null);
        String environmentId = nestedEnvironmentId(system.body());
        HttpResponse<String> issued = send("POST",
                "/api/v1/orgs/phase-three-org/environments/" + environmentId + "/keys",
                "{\"name\":\"Events\",\"scopes\":[\"EVENTS_WRITE\"]}", csrf, null);
        String secret = jsonValue(issued.body(), "secret");
        assertThat(secret).startsWith("mon_").contains(".");

        UUID clientEventId = UUID.randomUUID();
        String timestamp = Instant.now().toString();
        String event = "{\"level\":\"ERROR\",\"message\":\"Order failed\","
                + "\"timestamp\":\"" + timestamp + "\",\"source\":\"OrderService\","
                + "\"host\":\"srv-01\",\"client_event_id\":\"" + clientEventId + "\","
                + "\"metadata\":{\"orderId\":\"123\"}}";
        assertThat(send("POST", "/api/v1/ingest/events", event, null, secret).statusCode()).isEqualTo(202);
        assertThat(send("POST", "/api/v1/ingest/events", event, null, secret).statusCode()).isEqualTo(202);

        String batch = "{\"events\":[" + event.replace(clientEventId.toString(), UUID.randomUUID().toString())
                + "," + event.replace(clientEventId.toString(), UUID.randomUUID().toString()) + "]}";
        assertThat(sendGzip("/api/v1/ingest/events/batch", batch, secret).statusCode()).isEqualTo(202);

        assertThat(send("POST", "/api/v1/ingest/events",
                event.replace("{\"orderId\":\"123\"}", "{\"password\":\"hidden\"}"),
                null, secret).statusCode()).isEqualTo(400);

        assertThat(clickHouseQuery("SELECT count() FROM monitor.events FINAL WHERE environment_id = '"
                + UUID.fromString(environmentId) + "'").trim()).isEqualTo("3");
        assertThat(clickHouseQuery("SELECT level, metadata, expires_at > received_at "
                + "FROM monitor.events WHERE id = '" + clientEventId + "' FORMAT TSV")).contains(
                        "ERROR", "orderId", "1");
        assertThat(clickHouseQuery("SELECT count() FROM monitor.schema_migrations WHERE version=1").trim())
                .isEqualTo("1");
    }

    @Test
    void cvEngineFindingsStayWithinTheirOrganization() throws Exception {
        Instant observedAt = Instant.now().minusSeconds(10);
        var alpha = simulateFinding("demo-alpha", "new", observedAt);
        var beta = simulateFinding("demo-beta", "resolved", observedAt);
        assertThat(alpha.eventId()).isNotEqualTo(beta.eventId());
        verifyIsolation(alpha, beta);
        verifyIsolation(beta, alpha);
        verifyConnection(alpha, beta);
    }

    private void verifyConnection(DemoTenant alpha, DemoTenant beta) throws Exception {
        String route = alpha.root() + "/security/cvengine";
        String other = beta.root() + "/security/cvengine";
        String base = "https://reports.example.test";
        String path = base + "/api/v1/me";
        when(network.resolve(path)).thenReturn(new MonitorNetworkPolicy.ResolvedTarget(URI.create(path),
                new java.net.InetAddress[]{java.net.InetAddress.getLoopbackAddress()}));
        byte[] me = """
                {"token":{"read_only":true},"projects":[{"slug":"alpha"}]}
                """.getBytes(StandardCharsets.UTF_8);
        byte[] page = """
                {"page":1,"page_size":20,"total":1,"has_more":false,"truncated":false,
                "results":[{"type":"cve","kind":"match","id":37,"title":"CVE-2099-0042","severity":"medium",
                "diff":"new","note":"private-evidence"}]}
                """.getBytes(StandardCharsets.UTF_8);
        String token = "cve_" + UUID.randomUUID();
        when(transport.readJson(any(), eq(token), anyInt())).thenReturn(me, page, me, page);
        String csrf = jsonValue(send(alpha.session(), "GET", "/api/v1/auth/csrf", null, null, null).body(), "token");
        String input = mapper.writeValueAsString(Map.of("origin", base, "project", "alpha", "token", token));
        assertThat(send(alpha.session(), "PUT", route, input, csrf, null).statusCode()).isEqualTo(204);
        String settings = readEvents(alpha, route, 200);
        assertThat(settings).contains(base).doesNotContain(token);
        String revision = jsonValue(settings, "revision");
        String encrypted = jdbc.queryForObject("""
                SELECT encrypted_credential FROM cvengine_connections
                WHERE organization_id=(SELECT id FROM organizations WHERE slug='demo-alpha')
                """, String.class);
        assertThat(encrypted).isNotBlank().doesNotContain(token);
        String invalid = "cve_" + UUID.randomUUID();
        when(transport.readJson(any(), eq(invalid), anyInt())).thenReturn("""
                {"token":{"read_only":false},"projects":[{"slug":"alpha"}]}
                """.getBytes(StandardCharsets.UTF_8));
        String replacement = mapper.writeValueAsString(Map.of("origin", base, "project", "alpha",
                "token", invalid, "revision", revision));
        assertThat(send(alpha.session(), "PUT", route, replacement, csrf, null).statusCode()).isEqualTo(422);
        assertThat(readEvents(alpha, route, 200)).isEqualTo(settings);
        String query = "/findings?revision=" + revision;
        assertThat(readEvents(alpha, route + query, 200)).contains("CVE-2099-0042").doesNotContain("private-evidence");
        readEvents(beta, route + query, 403);
        readEvents(beta, other + query, 404);
        assertThat(readEvents(beta, other, 200)).doesNotContain(base, revision);
        assertThat(send(alpha.session(), "PUT", other, input, csrf, null).statusCode()).isEqualTo(403);
        assertThat(send(alpha.session(), "DELETE", other + "?revision=" + revision, null, csrf, null)
                .statusCode()).isEqualTo(403);
        jdbc.update("""
                UPDATE organization_memberships SET role='VIEWER'
                WHERE organization_id=(SELECT id FROM organizations WHERE slug='demo-beta')
                """);
        String viewerCsrf = jsonValue(send(beta.session(), "GET", "/api/v1/auth/csrf", null, null, null).body(), "token");
        assertThat(mapper.readTree(readEvents(beta, other, 200)).get("canManage").asBoolean()).isFalse();
        assertThat(send(beta.session(), "PUT", other, input, viewerCsrf, null).statusCode()).isEqualTo(403);
        assertThat(send(beta.session(), "DELETE", other + "?revision=" + revision, null, viewerCsrf, null)
                .statusCode()).isEqualTo(403);
        assertThat(send(alpha.session(), "DELETE", route + "?revision=" + revision, null, csrf, null)
                .statusCode()).isEqualTo(204);
        readEvents(alpha, route + query, 404);
    }

    private record DemoTenant(HttpClient session, String root, UUID systemId, UUID environmentId,
            UUID eventId, String diff) {
        String events() { return root + "/events"; }
    }

    private HttpResponse<String> issueSimulationKey(HttpClient session, String root, UUID environment, String csrf)
            throws Exception {
        return send(session, "POST", root + "/environments/" + environment + "/keys",
                """
                {"name":"Simulation","scopes":["EVENTS_WRITE"]}
                """, csrf, null);
    }

    private DemoTenant simulateFinding(String slug, String diff, Instant observedAt) throws Exception {
        Organization org = organizations.save(new Organization(slug, slug));
        String password = UUID.randomUUID().toString();
        String email = slug + "@example.test";
        User user = users.save(new User(slug, email, passwords.encode(password)));
        memberships.save(new OrganizationMembership(org, user, MembershipRole.ADMIN, MembershipStatus.ACTIVE));

        HttpClient session = HttpClient.newBuilder()
                .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).build();
        String csrf = jsonValue(send(session, "GET", "/api/v1/auth/csrf", null, null, null).body(), "token");
        String login = mapper.writeValueAsString(Map.of("email", email, "password", password));
        assertThat(send(session, "POST", "/api/v1/auth/login", login, csrf, null).statusCode()).isEqualTo(200);
        String root = "/api/v1/orgs/" + slug;
        var created = send(session, "POST", root + "/systems",
                """
                {"name":"Demo","slug":"demo","criticality":"HIGH"}
                """, csrf, null);
        assertThat(created.statusCode()).isEqualTo(201);
        var system = mapper.readTree(created.body());
        UUID environment = UUID.fromString(system.at("/environments/0/id").stringValue());
        var issued = issueSimulationKey(session, root, environment, csrf);
        assertThat(issued.statusCode()).isEqualTo(201);
        String secret = jsonValue(issued.body(), "secret");

        var simulation = new CvEngineSimulation(org.getId(), environment, slug);
        var event = simulation.observation(CvEngineSimulation.sample(slug, diff), observedAt);
        String payload = mapper.writeValueAsString(event);
        for (int attempt = 0; attempt < 2; attempt++) {
            var accepted = send("POST", "/api/v1/ingest/events", payload, null, secret);
            assertThat(accepted.statusCode()).isEqualTo(202);
            assertThat(mapper.readTree(accepted.body()).at("/eventIds/0").stringValue())
                    .isEqualTo(event.clientEventId().toString());
        }
        return new DemoTenant(session, root, UUID.fromString(system.get("id").stringValue()),
                environment, event.clientEventId(), diff);
    }

    private void verifyIsolation(DemoTenant own, DemoTenant other) throws Exception {
        String simulation = own.root() + "/security/simulation";
        var snapshot = mapper.readTree(readEvents(own, simulation, 200));
        assertThat(snapshot.get("simulated").asBoolean()).isTrue();
        assertThat(snapshot.get("findings").size()).isEqualTo(6);
        var foreign = mapper.readTree(readEvents(other, other.root() + "/security/simulation", 200));
        assertThat(snapshot.at("/findings/0/id").stringValue()).isNotEqualTo(foreign.at("/findings/0/id").stringValue());
        readEvents(other, simulation, 403);

        var page = mapper.readTree(readEvents(own, own.events() + "?source=" + CvEngineSimulation.SOURCE, 200));
        assertThat(page.get("items").size()).isEqualTo(1);
        assertThat(page.at("/items/0/id").stringValue()).isEqualTo(own.eventId().toString());
        String detail = "/" + own.eventId() + "?environmentId=" + own.environmentId();
        var item = mapper.readTree(readEvents(own, own.events() + detail, 200));
        assertThat(item.at("/metadata/diff").stringValue()).isEqualTo(own.diff());
        assertThat(item.at("/metadata/simulated").asBoolean()).isTrue();
        assertThat(item.at("/environment/id").stringValue()).isEqualTo(own.environmentId().toString());
        assertThat(item.at("/system/id").stringValue()).isEqualTo(own.systemId().toString());

        readEvents(other, own.events(), 403);
        readEvents(other, own.events() + detail, 403);
        readEvents(other, other.events() + "?systemId=" + own.systemId(), 400);
        readEvents(other, other.events() + "?environmentId=" + own.environmentId(), 400);
        readEvents(other, other.events() + detail, 400);
        readEvents(other, other.events() + "/" + own.eventId() + "?environmentId=" + other.environmentId(), 404);

        String csrf = jsonValue(send(other.session(), "GET", "/api/v1/auth/csrf", null, null, null).body(), "token");
        var denied = issueSimulationKey(other.session(), other.root(), own.environmentId(), csrf);
        assertThat(denied.statusCode()).isEqualTo(404);
        assertThat(denied.body()).contains("environment_not_found").doesNotContain("mon_");
    }

    private String readEvents(DemoTenant reader, String path, int expected) throws Exception {
        var response = send(reader.session(), "GET", path, null, null, null);
        assertThat(response.statusCode()).as("GET %s", path).isEqualTo(expected);
        if (expected != 200) assertThat(response.body()).doesNotContain("CVE-2099-0001", "findingKey");
        return response.body();
    }

    private HttpResponse<String> send(String method, String path, String body, String csrf, String bearer)
            throws Exception {
        return send(client, method, path, body, csrf, bearer);
    }

    private HttpResponse<String> send(HttpClient session, String method, String path, String body,
            String csrf, String bearer)
            throws Exception {
        HttpRequest.BodyPublisher publisher = body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(body);
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(8)).method(method, publisher)
                .header("Content-Type", "application/json");
        if (csrf != null) request.header("X-XSRF-TOKEN", csrf);
        if (bearer != null) request.header("Authorization", "Bearer " + bearer);
        return session.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> sendGzip(String path, String body, String bearer) throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (GZIPOutputStream gzip = new GZIPOutputStream(output)) {
            gzip.write(body.getBytes(StandardCharsets.UTF_8));
        }
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(8))
                .header("Content-Type", "application/json")
                .header("Content-Encoding", "gzip")
                .header("Authorization", "Bearer " + bearer)
                .POST(HttpRequest.BodyPublishers.ofByteArray(output.toByteArray())).build();
        return client.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private String clickHouseQuery(String sql) throws Exception {
        URI uri = URI.create("http://" + clickHouse.getHost() + ":" + clickHouse.getMappedPort(8123)
                + "/?query=" + URLEncoder.encode(sql, StandardCharsets.UTF_8));
        return HttpClient.newHttpClient().send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(5))
                        .header("X-ClickHouse-User", CLICKHOUSE_USER)
                        .header("X-ClickHouse-Key", CLICKHOUSE_PASSWORD).GET().build(),
                HttpResponse.BodyHandlers.ofString()).body();
    }

    private String jsonValue(String json, String field) {
        Matcher matcher = Pattern.compile("\\\"" + field + "\\\"\\s*:\\s*\\\"([^\\\"]+)\\\"").matcher(json);
        assertThat(matcher.find()).as("field %s in response", field).isTrue();
        return matcher.group(1);
    }
    private String nestedEnvironmentId(String json) {
        Matcher matcher = Pattern.compile("\\\"environments\\\"\\s*:\\s*\\[\\{\\\"id\\\":\\\"([^\\\"]+)\\\"")
                .matcher(json);
        assertThat(matcher.find()).isTrue();
        return matcher.group(1);
    }
}
