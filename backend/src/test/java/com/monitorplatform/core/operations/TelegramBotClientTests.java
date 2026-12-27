package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import tools.jackson.databind.ObjectMapper;

class TelegramBotClientTests {
    private static final String TOKEN = "123456:abcdefghijklmnopqrstuvwxyzABCDE";

    @Test
    void springCanCreateClientWithItsProductionConstructor() {
        try (var context = new AnnotationConfigApplicationContext()) {
            Supplier<ObjectMapper> mapper = ObjectMapper::new;
            context.registerBean(ObjectMapper.class, mapper);
            context.register(TelegramBotClient.class);
            context.refresh();

            assertThat(context.getBean(TelegramBotClient.class)).isNotNull();
        }
    }

    @Test
    void discoversRecentGroupWithoutExposingTokenInResult() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/bot" + TOKEN + "/getMe", exchange -> respond(exchange,
                "{\"ok\":true,\"result\":{\"username\":\"demoworks_monitor_bot\",\"first_name\":\"DemoWorks Monitor\"}}"));
        server.createContext("/bot" + TOKEN + "/getUpdates", exchange -> respond(exchange,
                "{\"ok\":true,\"result\":[{\"update_id\":1,\"message\":{\"chat\":{\"id\":-1000000000000,\"title\":\"Alertas Monitor\",\"type\":\"supergroup\"}}}]}"));
        server.start();
        try {
            TelegramBotClient client = client(server);

            TelegramBotClient.Discovery discovery = client.discover(TOKEN);

            assertThat(discovery.botUsername()).isEqualTo("demoworks_monitor_bot");
            assertThat(discovery.chats()).containsExactly(
                    new TelegramBotClient.Chat("-1000000000000", "Alertas Monitor", "supergroup"));
            assertThat(discovery.toString()).doesNotContain(TOKEN);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void sendsBoundedPlainTextMessageToSelectedChat() throws Exception {
        AtomicReference<String> requestBody = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/bot" + TOKEN + "/sendMessage", exchange -> {
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            respond(exchange, "{\"ok\":true,\"result\":{\"message_id\":7}}");
        });
        server.start();
        try {
            TelegramBotClient client = client(server);

            client.send(TOKEN, "-1000000000000", "MONITOR | ALERTA\nPlataforma: DemoWorks");

            assertThat(requestBody.get()).contains("\"chat_id\":\"-1000000000000\"")
                    .contains("MONITOR | ALERTA")
                    .contains("Plataforma: DemoWorks")
                    .doesNotContain("entities", "parse_mode");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void sendsTheSecurityHeadingInBoldUsingUtf16Offsets() throws Exception {
        AtomicReference<String> requestBody = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/bot" + TOKEN + "/sendMessage", exchange -> {
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            respond(exchange, "{\"ok\":true,\"result\":{\"message_id\":8}}");
        });
        server.start();
        try {
            String heading = "🚨 ALERTA DE SEGURANÇA 🚨";
            String text = heading + "\nPEL <produção> · Portal";
            client(server).sendWithBoldHeading(TOKEN, "-1000000000000", text);

            var payload = new ObjectMapper().readTree(requestBody.get());
            var entity = payload.path("entities").get(0);
            assertThat(payload.path("text").asText()).isEqualTo(text);
            assertThat(payload.has("parse_mode")).isFalse();
            assertThat(entity.path("type").asText()).isEqualTo("bold");
            assertThat(entity.path("offset").asInt()).isZero();
            assertThat(entity.path("length").asInt()).isEqualTo(heading.length());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsMalformedTokenBeforeNetworkAccess() {
        TelegramBotClient client = new TelegramBotClient(new ObjectMapper(), HttpClient.newHttpClient(),
                URI.create("http://127.0.0.1:1"));

        assertThatThrownBy(() -> client.send("not-a-token", "-100123", "message"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private TelegramBotClient client(HttpServer server) {
        return new TelegramBotClient(new ObjectMapper(), HttpClient.newHttpClient(),
                URI.create("http://127.0.0.1:" + server.getAddress().getPort()));
    }

    private static void respond(com.sun.net.httpserver.HttpExchange exchange, String body) throws java.io.IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getRequestBody().readAllBytes();
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }
}
