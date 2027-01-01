package com.monitorplatform.core.operations;

import com.monitorplatform.core.web.ApiException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

@Service
public class CvEngineManagement {
    private final JdbcTemplate db;
    private final CvEngineClient client;
    private final AlertSecretCipher cipher;
    private final CvEngineBridge bridge;
    private final SecureRandom random = new SecureRandom();

    public CvEngineManagement(JdbcTemplate db, CvEngineClient client, AlertSecretCipher cipher, CvEngineBridge bridge) {
        this.db = db;
        this.client = client;
        this.cipher = cipher;
        this.bridge = bridge;
    }

    public record Status(boolean enabled, String project, String revision, String changedAt) {}
    public record Activity(String action, Instant at, UUID actor) {}

    public Status status(UUID org) {
        var state = bridge.call(org, "state", Map.of());
        return new Status(state.path("enabled").asBoolean(), state.path("project").asString(null),
                state.path("revision").asString(null), state.path("changedAt").asString(null));
    }

    public void change(UUID org, String action, UUID revision) {
        var input = new HashMap<String, Object>();
        if (revision != null) input.put("revision", revision);
        if (!"revoke".equals(action)) {
            byte[] bytes = new byte[32];
            random.nextBytes(bytes);
            String token = "cve_" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
            input.put("ciphertext", cipher.encrypt(prefix(org) + token));
            try {
                input.put("keyHash", HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                        .digest(token.getBytes(java.nio.charset.StandardCharsets.US_ASCII))));
            } catch (NoSuchAlgorithmException e) {
                throw new IllegalStateException(e);
            }
        }
        bridge.call(org, action, input);
    }

    private String prefix(UUID org) {
        return "cvengine-managed\n" + org + "\n";
    }

    public CvEngineClient.Page page(UUID org, UUID revision, int page) {
        var state = bridge.call(org, "state", Map.of());
        if (!state.path("enabled").asBoolean() || !revision.toString().equals(state.path("revision").stringValue())) {
            throw new ApiException(HttpStatus.NOT_FOUND, "cvengine_not_found", "Refresh the organization connection.");
        }
        String project = "mon-" + org.toString().replace("-", "");
        String clear = cipher.decrypt(state.path("ciphertext").stringValue());
        if (clear == null || !clear.startsWith(prefix(org)) || !project.equals(state.path("project").stringValue())) {
            throw new ApiException(HttpStatus.CONFLICT, "cvengine_credential_invalid", "Rotate the organization credential.");
        }
        return client.findings(CvEngineBridge.ORIGIN, project, clear.substring(prefix(org).length()), page);
    }

    public JsonNode report(UUID org, UUID revision, UUID environment, Instant observed, String format,
            String file, String proof) {
        var scope = db.query("""
                SELECT s.id, s.name, e.name FROM environments e JOIN monitored_systems s
                  ON e.organization_id=s.organization_id AND e.system_id=s.id
                WHERE e.organization_id=? AND e.id=? AND e.enabled AND s.status='ACTIVE'
                """, (r, i) -> Map.of("systemId", r.getString(1), "system", r.getString(2),
                        "environment", r.getString(3)), org, environment);
        if (scope.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "cvengine_environment",
                "Select an active environment in this organization.");
        var fields = new HashMap<String, Object>(scope.getFirst());
        fields.put("environmentId", environment);
        fields.put("revision", revision);
        fields.put("observedAt", observed.toString());
        fields.put("file", file);
        fields.put("format", format);
        if (proof != null) fields.put("proof", proof);
        return bridge.call(org, proof == null ? "preview" : "import", fields);
    }

    public JsonNode history(UUID org, int page) {
        return bridge.call(org, "history", Map.of("page", page));
    }

    public List<Activity> activity(UUID org, int page) {
        return db.query("""
                SELECT action, created_at, actor_user_id FROM security_audit_records
                WHERE organization_id=? AND starts_with(action,'CVENGINE_')
                ORDER BY created_at DESC, id DESC LIMIT 10 OFFSET ?
                """, (r, i) -> new Activity(r.getString(1), r.getTimestamp(2).toInstant(),
                r.getObject(3, UUID.class)), org, (page - 1) * 10);
    }
}
