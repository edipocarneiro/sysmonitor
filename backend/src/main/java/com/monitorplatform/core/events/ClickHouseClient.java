package com.monitorplatform.core.events;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import org.springframework.stereotype.Component;

@Component
public class ClickHouseClient {
    private final ClickHouseProperties properties;
    private final HttpClient client;

    public ClickHouseClient(ClickHouseProperties properties) {
        this.properties = properties;
        this.client = HttpClient.newBuilder()
                .connectTimeout(properties.getConnectTimeout())
                .build();
    }

    public String query(String sql, Duration timeout) {
        return query(sql, Map.of(), timeout);
    }

    public String query(String sql, Map<String, String> parameters, Duration timeout) {
        HttpRequest request = request(uri(sql, null, parameters), timeout)
                .GET().build();
        return send(request);
    }

    public void execute(String sql, Duration timeout) {
        HttpRequest request = request(uri(sql, null, Map.of()), timeout)
                .POST(HttpRequest.BodyPublishers.noBody()).build();
        send(request);
    }

    public void insertJsonEachRow(String sql, String jsonLines, boolean async,
            String deduplicationToken) {
        StringBuilder settings = new StringBuilder();
        if (async) settings.append("async_insert=1&wait_for_async_insert=1&async_insert_deduplicate=1");
        if (deduplicationToken != null && !deduplicationToken.isBlank()) {
            if (!settings.isEmpty()) settings.append('&');
            settings.append("insert_deduplication_token=")
                    .append(encode(deduplicationToken));
        }
        HttpRequest request = request(uri(sql, settings.toString(), Map.of()), properties.getRequestTimeout())
                .header("Content-Type", "application/x-ndjson")
                .POST(HttpRequest.BodyPublishers.ofString(jsonLines, StandardCharsets.UTF_8))
                .build();
        send(request);
    }

    private HttpRequest.Builder request(URI uri, Duration timeout) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(uri).timeout(timeout)
                .header("X-ClickHouse-User", properties.getUsername());
        if (properties.getPassword() != null && !properties.getPassword().isEmpty()) {
            builder.header("X-ClickHouse-Key", properties.getPassword());
        }
        return builder;
    }

    private URI uri(String sql, String extraSettings, Map<String, String> parameters) {
        String base = properties.getUrl().replaceAll("/+$", "");
        StringBuilder query = new StringBuilder("query=").append(encode(sql));
        if (extraSettings != null && !extraSettings.isBlank()) query.append('&').append(extraSettings);
        parameters.forEach((name, value) -> query.append("&param_")
                .append(encode(name)).append('=').append(encode(value)));
        return URI.create(base + "/?" + query);
    }

    private String send(HttpRequest request) {
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new ClickHouseUnavailableException("ClickHouse returned HTTP " + response.statusCode());
            }
            return response.body();
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new ClickHouseUnavailableException("ClickHouse request interrupted", exception);
        } catch (IOException | IllegalArgumentException exception) {
            throw new ClickHouseUnavailableException("ClickHouse request failed", exception);
        }
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    public static class ClickHouseUnavailableException extends RuntimeException {
        ClickHouseUnavailableException(String message) { super(message); }
        ClickHouseUnavailableException(String message, Throwable cause) { super(message, cause); }
    }
}
