package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class PinnedHttpTransportTests {
    @Test
    void readsBoundedJsonAndRejectsRedirectsAndLargeBodies() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/json", exchange -> {
            try (exchange) {
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, 0);
                exchange.getResponseBody().write(new byte[]{'{', '}'});
            }
        });
        server.createContext("/redirect", exchange -> {
            exchange.getResponseHeaders().add("Location", "/json");
            exchange.sendResponseHeaders(302, -1);
            exchange.close();
        });
        server.start();
        try {
            URI base = URI.create("http://pinned.invalid:" + server.getAddress().getPort());
            var ips = new InetAddress[]{InetAddress.getLoopbackAddress()};
            var json = new MonitorNetworkPolicy.ResolvedTarget(base.resolve("/json"), ips);
            var redirect = new MonitorNetworkPolicy.ResolvedTarget(base.resolve("/redirect"), ips);
            var transport = new PinnedHttpTransport();
            assertThat(transport.readJson(json, "sample", 2)).containsExactly('{', '}');
            assertThatThrownBy(() -> transport.readJson(json, "sample", 1)).isInstanceOf(java.io.IOException.class);
            assertThatThrownBy(() -> transport.readJson(redirect, "sample", 2)).isInstanceOf(java.io.IOException.class);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void connectsToTheApprovedAddressWithoutResolvingTheUriHostAgain() throws Exception {
        AtomicReference<String> hostHeader = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/health", exchange -> {
            hostHeader.set(exchange.getRequestHeaders().getFirst("Host"));
            exchange.getResponseHeaders().add("Location", "/ready");
            exchange.sendResponseHeaders(302, -1);
            exchange.close();
        });
        server.start();
        try {
            int port = server.getAddress().getPort();
            MonitorNetworkPolicy.ResolvedTarget target = new MonitorNetworkPolicy.ResolvedTarget(
                    URI.create("http://pinned.invalid:" + port + "/health"),
                    new InetAddress[] { InetAddress.getLoopbackAddress() });

            PinnedHttpTransport.Response response = new PinnedHttpTransport().execute(target,
                    PinnedHttpTransport.Request.withoutBody("GET", 2_000,
                            Map.of("User-Agent", "MonitorPlatform/Test")));

            assertThat(response.status()).isEqualTo(302);
            assertThat(response.location()).isEqualTo("/ready");
            assertThat(hostHeader.get()).isEqualTo("pinned.invalid:" + port);
        } finally {
            server.stop(0);
        }
    }
}
