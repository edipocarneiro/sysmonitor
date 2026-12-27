package com.monitorplatform.core.operations;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.events.LoginFailureObservation;
import com.monitorplatform.core.monitoring.MonitorWorkerProperties;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
public class LoginFailureAlertEvaluator {
    private static final AlertService.SourceType SOURCE = AlertService.SourceType.LOGIN_FAILURE;
    private static final String TITLE = "Suspected brute-force sign-in attempt";

    private final JdbcTemplate jdbc;
    private final ClickHouseClient clickHouse;
    private final ClickHouseProperties storage;
    private final MonitorWorkerProperties worker;
    private final IncidentService incidents;
    private final ObjectMapper mapper;
    private final String consoleUrl;

    public LoginFailureAlertEvaluator(JdbcTemplate jdbc, ClickHouseClient clickHouse,
            ClickHouseProperties storage, MonitorWorkerProperties worker, IncidentService incidents,
            ObjectMapper mapper, @Value("${app.security.login-failure-console-url:}") String consoleUrl) {
        this.jdbc = jdbc;
        this.clickHouse = clickHouse;
        this.storage = storage;
        this.worker = worker;
        this.incidents = incidents;
        this.mapper = mapper;
        this.consoleUrl = consoleUrl.replaceAll("/+$", "");
    }

    @Scheduled(fixedDelayString = "${app.alert-worker.login-failure-evaluation-delay:15s}")
    public void evaluate() {
        if (!worker.isEnabled() || !storage.isEnabled()) return;
        var scopes = jdbc.query("""
                SELECT e.organization_id, e.system_id, e.id, e.name, o.slug, rules.minimum
                FROM (SELECT organization_id, min(minimum_occurrences) AS minimum
                      FROM alert_rules WHERE source_type = 'LOGIN_FAILURE' AND enabled AND archived_at IS NULL
                      GROUP BY organization_id) rules
                JOIN organizations o ON o.id = rules.organization_id AND o.status = 'ACTIVE'
                JOIN environments e ON e.organization_id = rules.organization_id AND e.enabled
                JOIN monitored_systems s ON s.organization_id = e.organization_id
                    AND s.id = e.system_id AND s.status = 'ACTIVE'
                """, (row, index) -> new Scope(row.getObject("organization_id", UUID.class),
                        row.getObject("system_id", UUID.class), row.getObject("id", UUID.class),
                        row.getString("name"), row.getString("slug"), row.getInt("minimum")))
                .stream().collect(Collectors.toMap(Scope::environmentId, Function.identity()));
        if (scopes.isEmpty()) return;

        String database = storage.getDatabase();
        if (!database.matches("[A-Za-z_][A-Za-z0-9_]*")) throw new IllegalStateException("Invalid ClickHouse database name");
        String organizations = scopes.values().stream().map(Scope::organizationId).distinct()
                .map(id -> "'" + id + "'").collect(Collectors.joining(",", "[", "]"));
        String observations = clickHouse.query("""
                SELECT toString(organization_id) AS organization, toString(environment_id) AS environment,
                    argMax(metadata, tuple(timestamp, received_at, id)) AS observation,
                    toString(argMax(id, tuple(timestamp, received_at, id))) AS event_id
                FROM %s.events
                WHERE organization_id IN {organizations:Array(UUID)} AND source = {source:String}
                    AND level = 'INFO' AND message = {message:String}
                    AND timestamp >= now64(3) - INTERVAL 150 SECOND AND timestamp <= now64(3)
                    AND received_at >= now64(3) - INTERVAL 150 SECOND
                GROUP BY organization_id, environment_id
                FORMAT JSONEachRow
                """.formatted(database), Map.of("organizations", organizations, "source", LoginFailureObservation.SOURCE,
                        "message", LoginFailureObservation.MESSAGE),
                storage.getRequestTimeout());
        observations.lines().filter(line -> !line.isBlank()).forEach(line -> evaluateObservation(scopes, line));
    }

    private void evaluateObservation(Map<UUID, Scope> scopes, String line) {
        var row = mapper.readTree(line);
        Scope scope = scopes.get(UUID.fromString(row.get("environment").asText()));
        if (scope == null || !scope.organizationId().toString().equals(row.get("organization").asText())) return;
        var sample = mapper.readValue(row.get("observation").asText(), LoginFailureObservation.class);
        boolean active = sample.failedAttempts() >= scope.minimum();
        if (!active && sample.partial()) return;

        String evidence = "Environment %s · %s%d authentication failures in %d minutes."
                .formatted(scope.environmentName(), sample.partial() ? "at least " : "", sample.failedAttempts(),
                        LoginFailureObservation.WINDOW_MINUTES);
        if (!consoleUrl.isBlank()) {
            evidence += "\n" + consoleUrl + "/org/" + scope.organizationSlug() + "/operations?tab=incidents";
        }
        UUID evidenceEventId = active && sample.audit() != null ? UUID.fromString(row.get("event_id").asText()) : null;
        incidents.signal(scope.organizationId(), scope.systemId(), "LOGIN_FAILURE:" + scope.environmentId(),
                SOURCE, scope.environmentId(), IncidentService.Severity.ERROR, TITLE, active,
                evidence, sample.failedAttempts(), evidenceEventId);
    }

    private record Scope(UUID organizationId, UUID systemId, UUID environmentId, String environmentName,
            String organizationSlug, int minimum) {}
}
