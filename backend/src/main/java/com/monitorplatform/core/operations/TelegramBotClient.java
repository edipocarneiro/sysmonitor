package com.monitorplatform.core.operations;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
public class TelegramBotClient {
    private static final Pattern TOKEN = Pattern.compile("^[0-9]{5,20}:[A-Za-z0-9_-]{20,128}$");
    private static final URI TELEGRAM_API = URI.create("https://api.telegram.org");
    private final ObjectMapper mapper;
    private final HttpClient http;
    private final URI baseUri;

    @Autowired
    public TelegramBotClient(ObjectMapper mapper) {
        this(mapper, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER).build(), TELEGRAM_API);
    }

    TelegramBotClient(ObjectMapper mapper, HttpClient http, URI baseUri) {
        this.mapper = mapper;
        this.http = http;
        this.baseUri = baseUri;
    }

    public Discovery discover(String token) throws Exception {
        requireToken(token);
        JsonNode bot = call(token, "getMe", Map.of());
        JsonNode updates = call(token, "getUpdates", Map.of(
                "limit", 100,
                "timeout", 0,
                "allowed_updates", List.of("message", "channel_post", "my_chat_member")));
        Map<String, Chat> chats = new LinkedHashMap<>();
        for (JsonNode update : updates) {
            JsonNode chat = firstChat(update);
            if (chat == null || chat.get("id") == null) continue;
            String id = chat.get("id").asText();
            String type = text(chat, "type", "unknown");
            String title = text(chat, "title", null);
            if (title == null) title = text(chat, "username", null);
            if (title == null) title = text(chat, "first_name", "Conversa " + id);
            chats.putIfAbsent(id, new Chat(id, title, type));
        }
        String username = text(bot, "username", "");
        String name = text(bot, "first_name", username);
        return new Discovery(username, name, new ArrayList<>(chats.values()));
    }

    public void send(String token, String chatId, String text) throws Exception {
        send(token, chatId, text, false);
    }

    void sendWithBoldHeading(String token, String chatId, String text) throws Exception {
        send(token, chatId, text, true);
    }

    private void send(String token, String chatId, String text, boolean boldHeading) throws Exception {
        requireToken(token);
        if (chatId == null || !chatId.matches("^-?[0-9]{1,20}$|^@[A-Za-z][A-Za-z0-9_]{4,31}$")) {
            throw new IllegalArgumentException("Invalid Telegram chat identifier");
        }
        String bounded = limit(text, 3900);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("chat_id", chatId);
        payload.put("text", bounded);
        payload.put("disable_web_page_preview", true);
        if (boldHeading) {
            int end = bounded.indexOf('\n');
            int length = bounded.substring(0, end < 0 ? bounded.length() : end).stripTrailing().length();
            payload.put("entities", List.of(Map.of("type", "bold", "offset", 0, "length", length)));
        }
        call(token, "sendMessage", payload);
    }

    private JsonNode call(String token, String method, Map<String, Object> payload) throws Exception {
        URI uri = URI.create(baseUri.toString() + "/bot" + token + "/" + method);
        HttpRequest request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload)))
                .build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        JsonNode body;
        try {
            body = mapper.readTree(response.body());
        } catch (RuntimeException exception) {
            throw new TelegramApiException("Telegram returned an invalid response");
        }
        if (response.statusCode() < 200 || response.statusCode() >= 300
                || body == null || !body.path("ok").asBoolean(false)) {
            throw new TelegramApiException("Telegram rejected the request");
        }
        return body.path("result");
    }

    private JsonNode firstChat(JsonNode update) {
        for (String field : List.of("message", "channel_post", "my_chat_member")) {
            JsonNode value = update.get(field);
            if (value != null && value.get("chat") != null) return value.get("chat");
        }
        return null;
    }

    private String text(JsonNode node, String field, String fallback) {
        JsonNode value = node == null ? null : node.get(field);
        return value == null || value.isNull() || value.asText().isBlank() ? fallback : value.asText();
    }

    private void requireToken(String token) {
        if (token == null || !TOKEN.matcher(token.trim()).matches()) {
            throw new IllegalArgumentException("Invalid Telegram bot token");
        }
    }

    private String limit(String value, int codePoints) {
        String safe = value == null ? "" : value;
        int count = safe.codePointCount(0, safe.length());
        if (count <= codePoints) return safe;
        int end = safe.offsetByCodePoints(0, codePoints - 1);
        return safe.substring(0, end) + "…";
    }

    public record Discovery(String botUsername, String botName, List<Chat> chats) {}
    public record Chat(String id, String title, String type) {}
    public static class TelegramApiException extends Exception {
        TelegramApiException(String message) { super(message); }
    }
}
