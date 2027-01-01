package com.monitorplatform.core.operations;

import com.monitorplatform.core.monitoring.MonitorWorkerProperties;
import com.monitorplatform.core.operations.CvEngineCollections.Source;
import com.monitorplatform.core.web.ApiException;
import java.time.Duration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.IntFunction;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

@Component
public class CvEngineCollectionWorker {
    private static final Logger LOG = LoggerFactory.getLogger(CvEngineCollectionWorker.class);
    private final AtomicBoolean busy = new AtomicBoolean();
    private final MonitorWorkerProperties worker;
    private final JdbcTemplate db;
    private final TransactionTemplate transactions;
    private final CvEngineCollections collections;
    private final CvEngineConnections external;
    private final CvEngineManagement managed;
    private final IncidentService incidents;
    private final ObjectMapper mapper;

    public CvEngineCollectionWorker(MonitorWorkerProperties worker, JdbcTemplate db, TransactionTemplate transactions,
            CvEngineCollections collections, CvEngineConnections external, CvEngineManagement managed,
            IncidentService incidents, ObjectMapper mapper) {
        this.worker = worker;
        this.db = db;
        this.transactions = transactions;
        this.collections = collections;
        this.external = external;
        this.managed = managed;
        this.incidents = incidents;
        this.mapper = mapper;
    }

    private record Job(UUID org, UUID id, Source source, UUID revision, UUID lease) {}
    record Snapshot(int total, Map<String,String> eligible) {}

    // One in-flight project per process. Network I/O must never block other scheduled monitors.
    @Scheduled(fixedDelayString = "${app.cvengine.poll-delay:5s}")
    public void poll() {
        if (!worker.isEnabled() || !busy.compareAndSet(false, true)) return;
        Thread.startVirtualThread(() -> {
            try {
                claim().ifPresent(this::collect);
            } catch (RuntimeException e) {
                LOG.warn("cvENGINE queue unavailable ({})", e.getClass().getSimpleName());
            } finally {
                busy.set(false);
            }
        });
    }

    private java.util.Optional<Job> claim() {
        return db.query("""
                WITH due AS (
                    SELECT c.organization_id,c.id FROM cvengine_collections c
                    JOIN organizations o ON o.id=c.organization_id AND o.status='ACTIVE'
                    WHERE c.minutes>0 AND c.next_at<=now() AND (c.lease_until IS NULL OR c.lease_until<=now())
                    ORDER BY c.next_at,c.id LIMIT 1 FOR UPDATE OF c SKIP LOCKED
                )
                UPDATE cvengine_collections c SET lease=gen_random_uuid(),lease_until=now()+interval '3 minutes'
                FROM due WHERE c.organization_id=due.organization_id AND c.id=due.id
                RETURNING c.organization_id,c.id,c.source,c.revision,c.lease
                """, (r,i) -> new Job(r.getObject(1,UUID.class), r.getObject(2,UUID.class),
                Source.valueOf(r.getString(3)), r.getObject(4,UUID.class), r.getObject(5,UUID.class)))
                .stream().findFirst();
    }

    private void collect(Job job) {
        try {
            Snapshot result = read(page -> job.source == Source.MANAGED
                    ? managed.page(job.org, job.revision, page)
                    : external.page(job.org, job.revision, page));
            transactions.executeWithoutResult(tx -> publish(job, result));
        } catch (RuntimeException e) {
            if (e instanceof ApiException api && api.getStatus() == HttpStatus.NOT_FOUND
                    && api.getCode().equals("cvengine_not_found")) {
                collections.retire(job.org, job.source, job.revision);
                return;
            }
            LOG.warn("cvENGINE collection failed id={} ({})", job.id, e.getClass().getSimpleName());
            db.update("""
                    UPDATE cvengine_collections SET lease=NULL,lease_until=NULL,failed_at=now(),
                        next_at=now()+interval '5 minutes'
                    WHERE organization_id=? AND id=? AND revision=? AND lease=?
                    """, job.org, job.id, job.revision, job.lease);
        }
    }

    static Snapshot read(IntFunction<CvEngineClient.Page> fetch) {
        long start = System.nanoTime();
        var active = new HashMap<String,String>();
        var seen = new HashSet<Long>();
        var first = fetch.apply(1);
        if (first.total() > 5000) throw new IllegalStateException("Collection limit");
        var page = first;
        for (;;) {
            if (page.total() != first.total()) throw new IllegalStateException("Changed total");
            for (var row : page.items()) {
                if (!seen.add(row.id())) throw new IllegalStateException("Repeated finding");
                if ("resolved".equals(row.diff())) continue;
                if ("critical".equals(row.severity())) active.put(row.cve(), "CRITICAL");
                if ("high".equals(row.severity())) active.putIfAbsent(row.cve(), "ERROR");
            }
            if (!page.hasMore()) break;
            checkDeadline(start);
            page = fetch.apply(page.page() + 1);
        }
        if (seen.size() != first.total()) throw new IllegalStateException("Incomplete result");
        if (first.hasMore()) {
            checkDeadline(start);
            var head = fetch.apply(1);
            if (head.total() != first.total() || !head.items().equals(first.items())) {
                throw new IllegalStateException("Changed results");
            }
        }
        checkDeadline(start);
        return new Snapshot(seen.size(), Map.copyOf(active));
    }

    private static void checkDeadline(long start) {
        if (System.nanoTime() - start > Duration.ofMinutes(2).toNanos()) {
            throw new IllegalStateException("Collection timeout");
        }
    }

    private void publish(Job job, Snapshot result) {
        collections.lockActive(job.org);
        collections.verify(job.org, job.source, job.revision);
        if (db.queryForList("""
                SELECT id FROM cvengine_collections WHERE organization_id=? AND id=? AND revision=?
                  AND minutes>0 AND lease=? AND lease_until>now() FOR UPDATE
                """, UUID.class, job.org, job.id, job.revision, job.lease).isEmpty()) return;
        String eligible = mapper.writeValueAsString(result.eligible);
        int opened = incidents.openCvEngineFindings(job.org, job.id, eligible);
        db.update("""
                UPDATE cvengine_collections SET lease=NULL,lease_until=NULL,failed_at=NULL,
                    next_at=now()+minutes*interval '1 minute',collected_at=now(),total=?,opened=?,eligible=?::jsonb
                WHERE organization_id=? AND id=? AND revision=? AND lease=?
                """, result.total, opened, eligible, job.org, job.id, job.revision, job.lease);
    }
}
