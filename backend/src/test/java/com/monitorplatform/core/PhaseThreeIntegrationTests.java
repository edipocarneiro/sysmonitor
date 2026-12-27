package com.monitorplatform.core;

import static org.assertj.core.api.Assertions.assertThat;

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
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPOutputStream;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.containers.wait.strategy.Wait;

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
        registry.add("app.clickhouse.enabled", () -> true);
        registry.add("app.clickhouse.url", () -> "http://" + clickHouse.getHost() + ":"
                + clickHouse.getMappedPort(8123));
        registry.add("app.clickhouse.username", () -> CLICKHOUSE_USER);
        registry.add("app.clickhouse.password", () -> CLICKHOUSE_PASSWORD);
    }

    @LocalServerPort int port;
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

        assertThat(clickHouseQuery("SELECT count() FROM monitor.events FINAL").trim()).isEqualTo("3");
        assertThat(clickHouseQuery("SELECT level, metadata, expires_at > received_at "
                + "FROM monitor.events WHERE id = '" + clientEventId + "' FORMAT TSV")).contains(
                        "ERROR", "orderId", "1");
        assertThat(clickHouseQuery("SELECT count() FROM monitor.schema_migrations WHERE version=1").trim())
                .isEqualTo("1");
    }

    private HttpResponse<String> send(String method, String path, String body, String csrf, String bearer)
            throws Exception {
        HttpRequest.BodyPublisher publisher = body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(body);
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(8)).method(method, publisher)
                .header("Content-Type", "application/json");
        if (csrf != null) request.header("X-XSRF-TOKEN", csrf);
        if (bearer != null) request.header("Authorization", "Bearer " + bearer);
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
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
