package com.monitorplatform.core.operations;

import com.monitorplatform.core.events.EventLevel;
import com.monitorplatform.core.web.EventIngestionController.EventRequest;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/** Offline projection of one simulated CVE match into the existing Events contract. */
public record CvEngineSimulation(UUID organizationId, UUID environmentId, String project) {
    public static final String SOURCE = "cvengine.simulated";
    private static final Set<String> DIFFS = Set.of("new", "changed", "unchanged", "resolved");
    private static final Set<String> SEVERITIES = Set.of("low", "medium", "high", "critical");

    public CvEngineSimulation {
        Objects.requireNonNull(organizationId);
        Objects.requireNonNull(environmentId);
        if (project == null || !project.matches("[a-z0-9-]{1,64}")) {
            throw new IllegalArgumentException("Invalid project binding");
        }
    }

    public static ObjectNode sample(String project, String diff) {
        return JsonNodeFactory.instance.objectNode()
                .put("project", project).put("key", "ab".repeat(32))
                .put("cve", "CVE-2099-0001").put("severity", "critical").put("diff", diff);
    }

    public EventRequest observation(JsonNode sample, Instant observedAt) {
        if (!project.equals(field(sample, "project"))) {
            throw new IllegalArgumentException("Unexpected project");
        }
        String key = field(sample, "key");
        String cve = field(sample, "cve");
        String diff = field(sample, "diff");
        String severity = field(sample, "severity");
        if (!key.matches("[0-9a-f]{64}") || !cve.matches("CVE-[0-9]{4}-[0-9]{4,12}")
                || !DIFFS.contains(diff) || !SEVERITIES.contains(severity)) {
            throw new IllegalArgumentException("Invalid simulated finding");
        }

        // Replaying an immutable observation must keep both its timestamp and its ID.
        Instant timestamp = Instant.ofEpochMilli(observedAt.toEpochMilli());
        String identity = String.join(":", SOURCE, organizationId.toString(), environmentId.toString(),
                project, key, timestamp.toString());
        UUID eventId = UUID.nameUUIDFromBytes(identity.getBytes(StandardCharsets.UTF_8));
        return new EventRequest(EventLevel.INFO, "cvENGINE [simulation] " + cve + " · " + diff,
                timestamp, SOURCE, null, null, null,
                Map.of("simulated", true, "findingKey", key, "cve", cve, "diff", diff, "severity", severity),
                eventId);
    }

    private static String field(JsonNode sample, String name) {
        if (sample == null || !sample.path(name).isString()) {
            throw new IllegalArgumentException("Missing or invalid " + name);
        }
        return sample.path(name).stringValue();
    }
}
