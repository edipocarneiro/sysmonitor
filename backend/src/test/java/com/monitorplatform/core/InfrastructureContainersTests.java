package com.monitorplatform.core;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.containers.wait.strategy.Wait;

@Testcontainers(disabledWithoutDocker = true)
class InfrastructureContainersTests {
    private static final String CLICKHOUSE_USER = "monitor_test";
    private static final String CLICKHOUSE_PASSWORD = "monitor_test_password";

    @Container
    static final GenericContainer<?> redis = new GenericContainer<>(DockerImageName.parse("redis:8-alpine"))
            .withExposedPorts(6379)
            .waitingFor(Wait.forListeningPort());

    @Container
    static final GenericContainer<?> clickHouse = new GenericContainer<>(
            DockerImageName.parse("clickhouse/clickhouse-server:26.7.3.19"))
            .withEnv("CLICKHOUSE_USER", CLICKHOUSE_USER)
            .withEnv("CLICKHOUSE_PASSWORD", CLICKHOUSE_PASSWORD)
            .withExposedPorts(8123)
            .waitingFor(Wait.forHttp("/ping").withBasicCredentials(
                    CLICKHOUSE_USER, CLICKHOUSE_PASSWORD).forStatusCode(200));

    @Test
    void redisAnswersPing() throws Exception {
        try (Socket socket = new Socket(redis.getHost(), redis.getMappedPort(6379));
                BufferedWriter writer = new BufferedWriter(
                        new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8));
                BufferedReader reader = new BufferedReader(
                        new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))) {
            socket.setSoTimeout((int) Duration.ofSeconds(2).toMillis());
            writer.write("*1\r\n$4\r\nPING\r\n");
            writer.flush();

            assertThat(reader.readLine()).isEqualTo("+PONG");
        }
    }

    @Test
    void clickHouseExecutesAQuery() throws Exception {
        URI queryUri = URI.create("http://" + clickHouse.getHost() + ":"
                + clickHouse.getMappedPort(8123) + "/?query=SELECT%201");
        HttpRequest request = HttpRequest.newBuilder(queryUri)
                .timeout(Duration.ofSeconds(3))
                .header("X-ClickHouse-User", CLICKHOUSE_USER)
                .header("X-ClickHouse-Key", CLICKHOUSE_PASSWORD)
                .GET()
                .build();

        HttpResponse<String> response = HttpClient.newHttpClient()
                .send(request, HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body().trim()).isEqualTo("1");
    }
}
