package com.monitorplatform.core.operations;

import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Locale;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

@Component
public class CallMeBotClient {
    private static final URI API = URI.create("https://api.callmebot.com/whatsapp.php");
    private static final int MAX_REPLY_BYTES = 8192;
    private static final Pattern PHONE = Pattern.compile("^\\+[1-9][0-9]{7,14}$");
    private static final Pattern API_KEY = Pattern.compile("^[A-Za-z0-9_-]{4,128}$");
    private final HttpClient http;
    private final URI endpoint;

    @Autowired
    public CallMeBotClient() {
        this(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER).build(), API);
    }

    CallMeBotClient(HttpClient http, URI endpoint) {
        this.http = http;
        this.endpoint = endpoint;
    }

    public void send(String phone, String apiKey, String text) throws Exception {
        requireCredentials(phone, apiKey);
        String query = "phone=" + encode(phone)
                + "&text=" + encode(limit(text, 3500))
                + "&apikey=" + encode(apiKey);
        HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint + "?" + query))
                .timeout(Duration.ofSeconds(10))
                .GET()
                .build();
        HttpResponse<InputStream> response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
        try (InputStream stream = response.body()) {
            byte[] bytes = stream.readNBytes(MAX_REPLY_BYTES + 1);
            if (bytes.length > MAX_REPLY_BYTES) {
                throw new CallMeBotApiException("CallMeBot returned an oversized response");
            }
            String reply = new String(bytes, StandardCharsets.UTF_8).toLowerCase(Locale.ROOT);
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new CallMeBotApiException("CallMeBot rejected the request");
            }
            if (reply.contains("you have 0 messages left")) {
                throw new CallMeBotQuotaException();
            }
            if (!reply.contains("message queued")) {
                throw new CallMeBotApiException("CallMeBot did not confirm message queueing");
            }
        }
    }

    static void requireCredentials(String phone, String apiKey) {
        if (phone == null || !PHONE.matcher(phone).matches()
                || apiKey == null || !API_KEY.matcher(apiKey).matches()) {
            throw new IllegalArgumentException("Invalid CallMeBot credentials");
        }
    }

    private String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private String limit(String value, int codePoints) {
        String safe = value == null ? "" : value;
        int count = safe.codePointCount(0, safe.length());
        if (count <= codePoints) return safe;
        int end = safe.offsetByCodePoints(0, codePoints - 1);
        return safe.substring(0, end) + "…";
    }

    public static class CallMeBotApiException extends Exception {
        CallMeBotApiException(String message) { super(message); }
    }

    public static class CallMeBotQuotaException extends CallMeBotApiException {
        CallMeBotQuotaException() { super("CallMeBot message quota exhausted"); }
    }
}
