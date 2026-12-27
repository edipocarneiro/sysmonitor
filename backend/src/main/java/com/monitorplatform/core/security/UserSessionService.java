package com.monitorplatform.core.security;

import com.monitorplatform.core.web.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.session.Session;
import org.springframework.session.data.redis.RedisIndexedSessionRepository;
import org.springframework.stereotype.Service;

@Service
public class UserSessionService {
    private final RedisIndexedSessionRepository sessions;
    private final int maxSessions;

    public UserSessionService(RedisIndexedSessionRepository sessions,
            @Value("${app.security.max-sessions-per-user:5}") int maxSessions) {
        this.sessions = sessions;
        this.maxSessions = maxSessions;
    }

    public void makeRoomForLogin(String principalName) {
        Map<String, ? extends Session> active = sessions.findByPrincipalName(principalName);
        int toDelete = active.size() - maxSessions + 1;
        active.values().stream()
                .sorted(Comparator.comparing(Session::getLastAccessedTime))
                .limit(Math.max(0, toDelete))
                .forEach(session -> sessions.deleteById(session.getId()));
    }

    public List<SessionView> list(String principalName, String currentSessionId) {
        return sessions.findByPrincipalName(principalName).values().stream()
                .sorted(Comparator.comparing(Session::getLastAccessedTime).reversed())
                .map(session -> new SessionView(reference(session.getId()),
                        session.getCreationTime(), session.getLastAccessedTime(),
                        session.getId().equals(currentSessionId)))
                .toList();
    }

    public boolean revoke(String principalName, String reference, String currentSessionId) {
        Session session = sessions.findByPrincipalName(principalName).values().stream()
                .filter(candidate -> reference(candidate.getId()).equals(reference))
                .findFirst()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "session_not_found",
                        "Sessão não encontrada."));
        sessions.deleteById(session.getId());
        return session.getId().equals(currentSessionId);
    }

    public void revokeAll(String principalName) {
        sessions.findByPrincipalName(principalName).values()
                .forEach(session -> sessions.deleteById(session.getId()));
    }

    private String reference(String sessionId) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(sessionId.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest, 0, 8);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }

    public record SessionView(String reference, Instant createdAt, Instant lastAccessedAt, boolean current) {}
}
