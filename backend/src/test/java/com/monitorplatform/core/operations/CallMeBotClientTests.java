package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class CallMeBotClientTests {
    @Test
    void encodesPhoneMessageAndApiKeyWithoutFollowingRedirects() throws Exception {
        AtomicReference<String> query = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/whatsapp.php", exchange -> {
            query.set(exchange.getRequestURI().getRawQuery());
            byte[] body = "<p>You have 10 messages left.</p><b>Message queued.</b>"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        try {
            URI endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort()
                    + "/whatsapp.php");
            HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(1))
                    .followRedirects(HttpClient.Redirect.NEVER).build();
            CallMeBotClient client = new CallMeBotClient(http, endpoint);

            client.send("+12025550123", "key_123", "Falha na API / produção");

            assertThat(query.get()).contains("phone=%2B12025550123")
                    .contains("text=Falha+na+API+%2F+produ%C3%A7%C3%A3o")
                    .contains("apikey=key_123");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsQuotaErrorEvenWhenCallMeBotReturnsHttp200() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/whatsapp.php", exchange -> {
            byte[] body = "<p>You have 0 messages left.</p><p>Message not sent</p>"
                    .getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        try {
            CallMeBotClient client = new CallMeBotClient(HttpClient.newHttpClient(),
                    URI.create("http://127.0.0.1:" + server.getAddress().getPort()
                            + "/whatsapp.php"));

            assertThatThrownBy(() -> client.send("+12025550123", "key_123", "teste"))
                    .isInstanceOf(CallMeBotClient.CallMeBotQuotaException.class)
                    .hasMessage("CallMeBot message quota exhausted");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsUnconfirmedHttp200WithoutExposingTheResponse() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/whatsapp.php", exchange -> {
            byte[] body = "<p>Invalid API key</p>".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        try {
            CallMeBotClient client = new CallMeBotClient(HttpClient.newHttpClient(),
                    URI.create("http://127.0.0.1:" + server.getAddress().getPort()
                            + "/whatsapp.php"));

            assertThatThrownBy(() -> client.send("+12025550123", "key_123", "teste"))
                    .isInstanceOf(CallMeBotClient.CallMeBotApiException.class)
                    .hasMessage("CallMeBot did not confirm message queueing");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsInvalidCredentialsBeforeSending() {
        CallMeBotClient client = new CallMeBotClient(HttpClient.newHttpClient(),
                URI.create("https://api.callmebot.invalid/whatsapp.php"));

        assertThatThrownBy(() -> client.send("2025550123", "x", "test"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Invalid CallMeBot credentials");
    }
}
