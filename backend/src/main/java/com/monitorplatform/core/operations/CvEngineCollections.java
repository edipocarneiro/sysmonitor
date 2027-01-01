package com.monitorplatform.core.operations;

import com.monitorplatform.core.shared.UuidV7;
import com.monitorplatform.core.web.ApiException;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CvEngineCollections {
    public enum Source { MANAGED, EXTERNAL }
    public record Status(int minutes, Instant nextAt, boolean running, Instant failedAt,
                         Instant collectedAt, Integer total, Integer opened, int eligible) {}
    private record Project(String origin, String slug) {}

    private final JdbcTemplate db;
    private final CvEngineManagement managed;

    public CvEngineCollections(JdbcTemplate db, CvEngineManagement managed) {
        this.db = db;
        this.managed = managed;
    }

    public Status status(UUID org, Source source, UUID revision) {
        project(org, source, revision);
        return db.query("""
                SELECT minutes,next_at,lease_until>now(),failed_at,collected_at,total,opened,
                       (SELECT count(*) FROM jsonb_object_keys(eligible))
                FROM cvengine_collections WHERE organization_id=? AND source=? AND revision=?
                """, (r,i) -> new Status(r.getInt(1), instant(r.getTimestamp(2)), r.getBoolean(3),
                instant(r.getTimestamp(4)), instant(r.getTimestamp(5)), r.getObject(6,Integer.class),
                r.getObject(7,Integer.class), r.getInt(8)), org, source.name(), revision)
                .stream().findFirst().orElse(new Status(0, null, false, null, null, null, null, 0));
    }

    private static Instant instant(java.sql.Timestamp timestamp) {
        return timestamp == null ? null : timestamp.toInstant();
    }

    @Transactional
    public void configure(UUID org, Source source, UUID revision, int minutes) {
        if (!Set.of(0, 15, 60, 360, 1440).contains(minutes)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "cvengine_interval", "Select a valid interval.");
        }
        lockActive(org);
        Project project = project(org, source, revision);
        db.update("""
                INSERT INTO cvengine_collections(id,organization_id,source,origin,project,revision,minutes,next_at)
                VALUES (?,?,?,?,?,?,?,CASE WHEN ?=0 THEN NULL ELSE now() END)
                ON CONFLICT (organization_id,source,origin,project) DO UPDATE SET
                    revision=excluded.revision, minutes=excluded.minutes, next_at=excluded.next_at,
                    lease=NULL, lease_until=NULL, failed_at=NULL
                """, UuidV7.randomUuid(), org, source.name(), project.origin(), project.slug(), revision, minutes, minutes);
    }

    @Transactional
    public void request(UUID org, Source source, UUID revision) {
        lockActive(org);
        project(org, source, revision);
        if (db.update("""
                UPDATE cvengine_collections SET next_at=now()
                WHERE organization_id=? AND source=? AND revision=? AND minutes>0
                  AND (lease_until IS NULL OR lease_until<=now())
                """, org, source.name(), revision) != 1) {
            throw new ApiException(HttpStatus.CONFLICT, "cvengine_pending", "Check whether collection is active or running.");
        }
    }

    @Transactional
    public void changeManaged(UUID org, String action, UUID revision) {
        lockActive(org);
        managed.change(org, action, revision);
        retire(org, Source.MANAGED, revision);
    }

    public void retire(UUID org, Source source, UUID previous) {
        if (previous != null) db.update("""
                UPDATE cvengine_collections SET minutes=0,next_at=NULL,lease=NULL,lease_until=NULL
                WHERE organization_id=? AND source=? AND revision=?
                """, org, source.name(), previous);
    }

    void lockActive(UUID org) {
        if (db.queryForList("SELECT id FROM organizations WHERE id=? AND status='ACTIVE' FOR UPDATE",
                UUID.class, org).isEmpty()) throw unavailable();
    }

    void verify(UUID org, Source source, UUID revision) {
        project(org, source, revision);
    }

    private Project project(UUID org, Source source, UUID revision) {
        if (source == Source.MANAGED) {
            var state = managed.status(org);
            if (state.enabled() && revision.toString().equals(state.revision())
                    && ("mon-" + org.toString().replace("-", "")).equals(state.project())) {
                return new Project(CvEngineBridge.ORIGIN, state.project());
            }
            throw unavailable();
        }
        return db.query("""
                SELECT origin,project FROM cvengine_connections WHERE organization_id=? AND revision=? FOR SHARE
                """, (r,i) -> new Project(r.getString(1), r.getString(2)), org, revision)
                .stream().findFirst().orElseThrow(CvEngineCollections::unavailable);
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.NOT_FOUND, "cvengine_not_found", "Refresh the organization connection.");
    }
}
