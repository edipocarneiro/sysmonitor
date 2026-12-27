package com.monitorplatform.core.events;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

@Service
public class EventFingerprintService {
    static final String VERSION = "v1";
    private static final Pattern JAVA_FRAME = Pattern.compile("^\\s*at\\s+([\\w.$<>]+)\\(([^)]*)\\)\\s*$");
    private static final Pattern PHP_FRAME = Pattern.compile("^\\s*#\\d+\\s+(.+)$");
    private static final Pattern UUID = Pattern.compile("(?i)\\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\b");
    private static final Pattern TIMESTAMP = Pattern.compile("(?i)\\b\\d{4}-\\d{2}-\\d{2}[t ]\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?(?:z|[+-]\\d{2}:?\\d{2})?\\b");
    private static final Pattern HEX = Pattern.compile("(?i)\\b(?:0x)?[0-9a-f]{12,}\\b");
    private static final Pattern NUMBER = Pattern.compile("(?<![\\p{L}_])-?\\d+(?:[.,]\\d+)?(?![\\p{L}_])");
    private static final Pattern SPACE = Pattern.compile("\\s+");
    private static final Set<String> INFRASTRUCTURE_PREFIXES = Set.of(
            "java.", "javax.", "jakarta.", "jdk.", "sun.", "com.sun.",
            "org.springframework.", "org.apache.", "reactor.", "kotlin.",
            "io.netty.", "org.hibernate.");

    public Fingerprint fingerprint(EventLevel level, String message, String source,
            String exceptionType, String stackTrace) {
        if (level != EventLevel.ERROR && level != EventLevel.CRITICAL) return null;
        String frame = principalFrame(stackTrace);
        String material = String.join("\u0000", List.of(VERSION,
                normalize(exceptionType), normalize(source), normalizeFrame(frame), normalizeMessage(message)));
        return new Fingerprint(VERSION + ":" + sha256(material), title(exceptionType, message), frame);
    }

    public String principalFrame(String stackTrace) {
        if (stackTrace == null || stackTrace.isBlank()) return null;
        String firstFallback = null;
        for (String line : stackTrace.lines().toList()) {
            String trimmed = line.trim();
            if (trimmed.isBlank() || trimmed.startsWith("Caused by:")) continue;
            Matcher java = JAVA_FRAME.matcher(trimmed);
            if (java.matches()) {
                String symbol = java.group(1);
                String display = symbol + "(" + java.group(2) + ")";
                if (firstFallback == null) firstFallback = display;
                if (INFRASTRUCTURE_PREFIXES.stream().noneMatch(symbol::startsWith)) return display;
                continue;
            }
            Matcher php = PHP_FRAME.matcher(trimmed);
            if (php.matches()) return php.group(1).trim();
        }
        return firstFallback;
    }

    private String normalizeMessage(String value) {
        String normalized = normalize(value);
        normalized = TIMESTAMP.matcher(normalized).replaceAll("<timestamp>");
        normalized = UUID.matcher(normalized).replaceAll("<uuid>");
        normalized = HEX.matcher(normalized).replaceAll("<hex>");
        return NUMBER.matcher(normalized).replaceAll("<number>");
    }

    private String normalizeFrame(String value) {
        return NUMBER.matcher(normalize(value)).replaceAll("<number>");
    }

    private String normalize(String value) {
        if (value == null) return "";
        String normalized = Normalizer.normalize(value, Normalizer.Form.NFKC)
                .trim().toLowerCase(Locale.ROOT);
        return SPACE.matcher(normalized).replaceAll(" ");
    }

    private String title(String exceptionType, String message) {
        String value = exceptionType == null || exceptionType.isBlank() ? message : exceptionType;
        String singleLine = SPACE.matcher(value == null ? "Erro sem título" : value.trim()).replaceAll(" ");
        return singleLine.length() <= 200 ? singleLine : singleLine.substring(0, 200);
    }

    private String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }

    public record Fingerprint(String value, String title, String principalFrame) {}
}
