package com.monitorplatform.core.operations;

import com.monitorplatform.core.web.ApiException;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class CvEngineConnections {
    private final JdbcTemplate db;
    private final AlertSecretCipher cipher;
    private final CvEngineClient client;

    public CvEngineConnections(JdbcTemplate db, AlertSecretCipher cipher, CvEngineClient client) {
        this.db = db;
        this.cipher = cipher;
        this.client = client;
    }

    public Config settings(UUID org) {
        return db.query("""
                SELECT revision, origin, project, verified_at FROM cvengine_connections WHERE organization_id=?
                """, (rs, i) -> new Config(rs.getObject("revision", UUID.class), rs.getString("origin"),
                rs.getString("project"), rs.getTimestamp("verified_at").toInstant()), org).stream().findFirst().orElse(null);
    }

    public void connect(UUID org, String input, String project, String token, UUID previous) {
        String origin = client.origin(input);
        if (CvEngineBridge.ORIGIN.equals(origin) && project.startsWith("mon-")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "managed_project", "Use the managed integration.");
        }
        String encrypted = cipher.encrypt(context(org, origin, project) + token);
        client.findings(origin, project, token, 1);
        // Verify before replacing a working connection. Never hold a database transaction during network IO.
        int changed = previous == null
                ? db.update("""
                    INSERT INTO cvengine_connections (organization_id, revision, origin, project, encrypted_credential)
                    VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING
                    """, org, UUID.randomUUID(), origin, project, encrypted)
                : db.update("""
                    UPDATE cvengine_connections SET revision=?, origin=?, project=?, encrypted_credential=?,
                        verified_at=CURRENT_TIMESTAMP WHERE organization_id=? AND revision=?
                    """, UUID.randomUUID(), origin, project, encrypted, org, previous);
        requireChange(changed);
    }

    public CvEngineClient.Page page(UUID org, UUID revision, int page) {
        var saved = db.query("""
                SELECT origin, project, encrypted_credential FROM cvengine_connections
                WHERE organization_id=? AND revision=?
                """, (rs, i) -> new Saved(rs.getString("origin"), rs.getString("project"),
                rs.getString("encrypted_credential")), org, revision).stream().findFirst()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "cvengine_not_found",
                        "Connection unavailable. Refresh this page."));
        String prefix = context(org, saved.origin(), saved.project());
        String clear = cipher.decrypt(saved.encrypted());
        if (clear == null || !clear.startsWith(prefix)) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "cvengine_credential_invalid", "Replace the credential.");
        return client.findings(saved.origin(), saved.project(), clear.substring(prefix.length()), page);
    }

    public void disconnect(UUID org, UUID revision) {
        requireChange(db.update("DELETE FROM cvengine_connections WHERE organization_id=? AND revision=?", org, revision));
    }

    private String context(UUID org, String origin, String project) {
        return "cvengine\n" + org + "\n" + origin + "\n" + project + "\n";
    }

    private void requireChange(int count) {
        if (count != 1) throw new ApiException(HttpStatus.CONFLICT, "cvengine_conflict",
                "Could not update the connection. Refresh and check the project.");
    }

    private record Saved(String origin, String project, String encrypted) {}
    public record Config(UUID revision, String origin, String project, Instant verifiedAt) {}
}
