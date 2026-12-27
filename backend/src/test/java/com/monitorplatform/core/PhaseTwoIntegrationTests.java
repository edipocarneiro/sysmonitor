package com.monitorplatform.core;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.bootstrap.enabled=true",
        "app.bootstrap.admin-email=phase2@example.test",
        "app.bootstrap.admin-name=Phase Two Admin",
        "app.bootstrap.admin-password=Phase-two bootstrap passphrase!",
        "app.bootstrap.organization-slug=phase-two-org",
        "app.bootstrap.organization-name=Phase Two Organization"
})
@ActiveProfiles("test")
@Testcontainers(disabledWithoutDocker = true)
class PhaseTwoIntegrationTests {
    @Container
    @ServiceConnection
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17-alpine");

    @Container
    @ServiceConnection(name = "redis")
    static final GenericContainer<?> redis = new GenericContainer<>(DockerImageName.parse("redis:8-alpine"))
            .withExposedPorts(6379);

    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;

    private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
    private final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies)
            .connectTimeout(Duration.ofSeconds(3)).build();

    @Test
    void systemKeyServerDeploymentRbacAndTenantIsolationWork() throws Exception {
        String csrf = jsonValue(send("GET", "/api/v1/auth/csrf", null, null).body(), "token");
        assertThat(send("POST", "/api/v1/auth/login",
                "{\"email\":\"phase2@example.test\",\"password\":\"Phase-two bootstrap passphrase!\"}",
                csrf).statusCode()).isEqualTo(200);

        HttpResponse<String> createdSystem = send("POST", "/api/v1/orgs/phase-two-org/systems",
                "{\"name\":\"Orders API\",\"slug\":\"orders-api\",\"description\":\"Core orders\","
                        + "\"criticality\":\"HIGH\",\"kind\":\"API\",\"ownerTeam\":\"Commerce\","
                        + "\"repositoryUrl\":\"https://git.example/orders\",\"serviceUrl\":\"https://orders.example\","
                        + "\"runtime\":\"Java 21\",\"tags\":[\"orders\",\"critical\"],"
                        + "\"productionEnvironment\":{\"name\":\"Produção\",\"baseUrl\":\"https://orders.example\","
                        + "\"region\":\"sa-east-1\",\"timezone\":\"America/Sao_Paulo\","
                        + "\"expectedAvailability\":99.9,\"notes\":\"Ambiente principal\"}}", csrf);
        assertThat(createdSystem.statusCode()).isEqualTo(201);
        assertThat(createdSystem.body()).contains("\"name\":\"Produção\"")
                .contains("\"type\":\"PRODUCTION\"")
                .contains("\"kind\":\"API\"")
                .contains("\"ownerTeam\":\"Commerce\"");
        String systemId = jsonValue(createdSystem.body(), "id");
        String environmentId = nestedEnvironmentId(createdSystem.body());
        assertThat(send("GET", "/api/v1/orgs/phase-two-org/systems?q=commerce", null, null).body())
                .contains("Orders API");
        assertThat(send("GET", "/api/v1/orgs/phase-two-org/systems?q=unrelated", null, null).body())
                .doesNotContain("Orders API");

        assertThat(send("POST", "/api/v1/orgs/phase-two-org/systems",
                "{\"name\":\"Unsafe link\",\"slug\":\"unsafe-link\",\"criticality\":\"LOW\","
                        + "\"repositoryUrl\":\"javascript:alert(1)\"}", csrf).statusCode()).isEqualTo(400);

        HttpResponse<String> issued = send("POST",
                "/api/v1/orgs/phase-two-org/environments/" + environmentId + "/keys",
                "{\"name\":\"Production\",\"purpose\":\"Enviar eventos\","
                        + "\"responsible\":\"Commerce\",\"scopes\":[\"EVENTS_WRITE\"]}", csrf);
        assertThat(issued.statusCode()).isEqualTo(201);
        String keyId = nestedKeyId(issued.body());
        String firstSecret = jsonValue(issued.body(), "secret");
        assertThat(firstSecret).startsWith("mon_");
        String firstHash = jdbc.queryForObject(
                "SELECT token_hash FROM integration_api_keys WHERE id = ?::uuid", String.class, keyId);
        assertThat(firstHash).hasSize(64).isNotEqualTo(firstSecret);

        HttpResponse<String> keyList = send("GET",
                "/api/v1/orgs/phase-two-org/environments/" + environmentId + "/keys", null, null);
        assertThat(keyList.statusCode()).isEqualTo(200);
        assertThat(keyList.body()).doesNotContain(firstSecret).doesNotContain(firstHash);

        HttpResponse<String> regenerated = send("POST",
                "/api/v1/orgs/phase-two-org/environments/" + environmentId + "/keys/" + keyId
                        + "/regenerate", "{}", csrf);
        assertThat(regenerated.statusCode()).isEqualTo(200);
        String secondSecret = jsonValue(regenerated.body(), "secret");
        assertThat(secondSecret).startsWith("mon_").isNotEqualTo(firstSecret);
        assertThat(jdbc.queryForObject(
                "SELECT token_hash FROM integration_api_keys WHERE id = ?::uuid", String.class, keyId))
                .isNotEqualTo(firstHash).isNotEqualTo(secondSecret);
        assertThat(send("DELETE",
                "/api/v1/orgs/phase-two-org/environments/" + environmentId + "/keys/" + keyId,
                null, csrf).statusCode()).isEqualTo(204);

        HttpResponse<String> server = send("POST", "/api/v1/orgs/phase-two-org/servers",
                "{\"name\":\"Primary VPS\",\"hostname\":\"orders-01\",\"operatingSystem\":\"Ubuntu\","
                        + "\"operatingSystemVersion\":\"24.04\",\"ipAddress\":\"10.0.0.10\","
                        + "\"serverType\":\"VPS\",\"provider\":\"Hetzner\",\"region\":\"fsn1\","
                        + "\"timezone\":\"Europe/Berlin\",\"purpose\":\"Hospedar Orders API\","
                        + "\"tags\":[\"production\"],\"monitoringMethod\":\"MANUAL\",\"status\":\"ACTIVE\"}", csrf);
        assertThat(server.statusCode()).isEqualTo(201);
        assertThat(server.body()).contains("\"serverType\":\"VPS\"")
                .contains("\"provider\":\"Hetzner\"");
        String serverId = jsonValue(server.body(), "id");
        assertThat(send("GET", "/api/v1/orgs/phase-two-org/servers?q=orders-01", null, null).body())
                .contains("Primary VPS");
        assertThat(send("GET", "/api/v1/orgs/phase-two-org/servers?q=unrelated", null, null).body())
                .doesNotContain("Primary VPS");
        HttpResponse<String> deployment = send("POST",
                "/api/v1/orgs/phase-two-org/environments/" + environmentId + "/deployments",
                "{\"serverId\":\"" + serverId + "\",\"primary\":true,\"port\":8080,"
                        + "\"protocol\":\"HTTP\",\"processName\":\"orders-api.service\","
                        + "\"contextPath\":\"/api\",\"healthPath\":\"/actuator/health\"}", csrf);
        assertThat(deployment.statusCode()).isEqualTo(201);
        assertThat(deployment.body()).contains("\"primary\":true")
                .contains("\"port\":8080")
                .contains("\"processName\":\"orders-api.service\"");
        assertThat(send("GET", "/api/v1/orgs/phase-two-org/systems?q=orders", null, null).body())
                .contains("\"servicePorts\":[443,8080]");

        String org = jdbc.queryForObject("SELECT id::text FROM organizations WHERE slug='phase-two-org'", String.class);
        String tcp = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO tcp_monitors(id,organization_id,system_id,environment_id,name,host,port,enabled) VALUES(?::uuid,?::uuid,?::uuid,?::uuid,'CPU por 5 minutos','example.test',443,false)", tcp, org, systemId, environmentId);
        jdbc.update("INSERT INTO incidents(id,organization_id,system_id,problem_key,source_type,source_id,severity,title) VALUES(gen_random_uuid(),?::uuid,?::uuid,'test-duration','TCP_MONITOR',?::uuid,'CRITICAL','Condição por 5 minutos')", org, systemId, tcp);
        String prefix = "/api/v1/orgs/phase-two-org/";
        String investigation = "investigation?period=15m&systemId=" + systemId + "&focus=" + tcp;
        HttpResponse<String> investigationResult = send("GET", prefix + investigation, null, null);
        assertThat(investigationResult.statusCode()).isEqualTo(200);
        assertThat(investigationResult.body()).contains(tcp, environmentId, serverId,
                "Condição por 5 minutos", "\"slots\":15", "\"historyAvailable\":false");
        assertThat(send("GET", prefix + "investigation?serverId=" + serverId, null, null).body())
                .contains(tcp, environmentId, serverId);
        assertThat(send("GET", prefix + "investigation?period=2x", null, null).statusCode()).isEqualTo(400);
        assertThat(send("GET", prefix + "investigation?page=-1", null, null).statusCode()).isEqualTo(400);
        assertThat(send("GET", prefix + "investigation?end=2099-01-01T12:00:00Z", null, null).statusCode()).isEqualTo(400);
        String filters = "incidents?active=true&order=PRIORITY&size=1&severity=CRITICAL&q=5&systemId=" + systemId;
        assertThat(send("GET", prefix + filters, null, null).body()).contains("Condição por 5 minutos");
        assertThat(send("GET", prefix + filters + "&page=1", null, null).body()).contains("\"content\":[]");
        assertThat(send("GET", prefix + filters + "&status=ACKNOWLEDGED", null, null).body()).contains("\"totalElements\":0");
        assertThat(send("GET", prefix + "incidents?order=INVALID", null, null).statusCode()).isEqualTo(400);
        assertThat(send("GET", prefix + "servers?collection=MANUAL&order=DISK", null, null).body()).contains(serverId);
        assertThat(send("GET", prefix + "servers?collection=STALE&order=CPU", null, null).body()).contains("\"totalElements\":0");
        String incidentsPath = "/servers/" + serverId + "/active-incidents";
        assertThat(send("GET", "/api/v1/orgs/phase-two-org" + incidentsPath, null, null).body()).contains("Condição por 5 minutos");
        assertThat(send("GET", "/api/v1/orgs/phase-two-org/systems?q=orders", null, null).body()).contains("\"tcp\":1");

        String previous = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO incidents(id,organization_id,system_id,problem_key,source_type,source_id,severity,title,status,started_at,resolved_at)
                VALUES(?::uuid,?::uuid,?::uuid,'test-duration','TCP_MONITOR',?::uuid,'CRITICAL','Falha anterior','RESOLVED',
                       CURRENT_TIMESTAMP - interval '3 hours', CURRENT_TIMESTAMP - interval '2 hours')
                """, previous, org, systemId, tcp);
        var overview = send("GET", prefix + "dashboard-summary", null, null);
        assertThat(overview.statusCode()).isEqualTo(200);
        assertThat(overview.body()).contains("\"critical\":2", "\"activeCritical\":1", "\"occurrences\":2",
                "\"longestMs\":3600000", "\"groupCount\":1");
        assertThat(send("GET", prefix + "dashboard-summary?period=1h", null, null).body())
                .contains("\"critical\":1", "\"occurrences\":1");
        assertThat(send("GET", prefix + "dashboard-summary?incidentFilter=resolved", null, null).body())
                .contains("Falha anterior", "\"critical\":2", "\"occurrences\":1");
        assertThat(send("GET", prefix + "dashboard-summary?incidentPage=1", null, null).body())
                .contains("\"critical\":2", "\"problems\":[]");
        assertThat(send("GET", prefix + "dashboard-summary?period=3h", null, null).statusCode()).isEqualTo(400);
        assertThat(send("GET", "/api/v1/me/dashboard-summary?incidentPage=-1", null, null).statusCode()).isEqualTo(400);
        String repeats = "dashboard-summary/incidents/" + previous + "?to=" + java.time.Instant.now();
        assertThat(send("GET", prefix + repeats, null, null).body()).contains("Falha anterior", "Condição por 5 minutos");

        String channel = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO alert_channels(id,organization_id,name,type,destination) VALUES (?::uuid,?::uuid,'Plantao','EMAIL','test@example.test')", channel, org);
        jdbc.update("""
                INSERT INTO alert_notifications(id,organization_id,channel_id,problem_key,kind,title,body,status,idempotency_key,delivery_provider,platform_identifier,resource_type,resource_name,created_at)
                SELECT gen_random_uuid(),?::uuid,?::uuid,'audit','TEST','Aviso ' || i,'Teste',
                       CASE WHEN i=0 THEN 'DEAD_LETTER' ELSE 'DELIVERED' END,'audit-' || i,'EMAIL','Teste','PLATFORM','Teste',
                       TIMESTAMPTZ '2026-01-01 00:00:00+00' + i * interval '1 day' FROM generate_series(0,51) i
                """, org, channel);
        String deliveryPath = "/alerts/notifications?destination=plantao&status=DEAD_LETTER&from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z";
        assertThat(send("GET", "/api/v1/orgs/phase-two-org" + deliveryPath, null, null).body())
                .contains("Aviso 0", "\"totalElements\":1").doesNotContain("Aviso 1");
        assertThat(send("GET", "/api/v1/orgs/phase-two-org/alerts/notifications?size=50&page=1", null, null).body())
                .contains("Aviso 0", "\"totalElements\":52");
        HttpResponse<String> secondOrg = send("POST", "/api/v1/platform/organizations",
                "{\"slug\":\"isolated-org\",\"displayName\":\"Isolated Organization\"}", csrf);
        String secondOrgId = jsonValue(secondOrg.body(), "id");
        assertThat(send("POST", "/api/v1/platform/organizations/" + secondOrgId + "/enter",
                "{}", csrf).statusCode()).isEqualTo(204);
        assertThat(send("GET", "/api/v1/orgs/isolated-org/systems/" + systemId,
                null, null).statusCode()).isEqualTo(404);

        assertThat(send("GET", "/api/v1/orgs/isolated-org/dashboard-summary", null, null).body())
                .contains("\"critical\":0").doesNotContain(previous, tcp);
        assertThat(send("GET", "/api/v1/orgs/isolated-org/" + repeats, null, null).body())
                .contains("\"items\":[]").doesNotContain("Falha anterior");
        assertThat(send("GET", "/api/v1/orgs/isolated-org/" + investigation, null, null).body())
                .contains("\"sources\":[]").doesNotContain(tcp, environmentId, serverId, "Condição por 5 minutos");
        assertThat(send("GET", "/api/v1/orgs/isolated-org/" + filters, null, null).body()).doesNotContain("Condição por 5 minutos");
        assertThat(send("GET", "/api/v1/orgs/isolated-org" + incidentsPath, null, null).body()).doesNotContain("Condição por 5 minutos");
        assertThat(send("GET", "/api/v1/orgs/isolated-org" + deliveryPath, null, null).body()).contains("\"totalElements\":0");
        jdbc.update("UPDATE organization_memberships SET role='VIEWER' WHERE organization_id = "
                + "(SELECT id FROM organizations WHERE slug='phase-two-org')");
        assertThat(send("POST", "/api/v1/orgs/phase-two-org/systems",
                "{\"name\":\"Denied\",\"slug\":\"denied\",\"criticality\":\"LOW\"}", csrf)
                .statusCode()).isEqualTo(403);
    }

    private HttpResponse<String> send(String method, String path, String body, String csrf) throws Exception {
        HttpRequest.BodyPublisher publisher = body == null
                ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body);
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .timeout(Duration.ofSeconds(8)).method(method, publisher)
                .header("Content-Type", "application/json");
        if (csrf != null) request.header("X-XSRF-TOKEN", csrf);
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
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
    private String nestedKeyId(String json) {
        Matcher matcher = Pattern.compile("\\\"key\\\"\\s*:\\s*\\{\\\"id\\\":\\\"([^\\\"]+)\\\"")
                .matcher(json);
        assertThat(matcher.find()).isTrue();
        return matcher.group(1);
    }
}
