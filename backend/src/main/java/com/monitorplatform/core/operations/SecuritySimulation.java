package com.monitorplatform.core.operations;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class SecuritySimulation {
    private static final Instant START = Instant.parse("2027-01-01T12:00:00Z");
    private static final List<Example> EXAMPLES = List.of(
            new Example(1, "Portal", "Sessions", "critical", "resolved", "new"),
            new Example(2, "Orders", "Integrations", "critical", "resolved", "resolved"),
            new Example(3, "Orders", "Catalog", "high", "unchanged", "unchanged"),
            new Example(4, "Billing", "Reports", "high", "unchanged", "resolved"),
            new Example(5, "Portal", "Attachments", "medium", "unchanged", "unchanged"),
            new Example(6, "Billing", "Export", "low", "resolved", "resolved"));

    public Snapshot snapshot(UUID organizationId) {
        return new Snapshot(true, EXAMPLES.stream().map(example -> replay(organizationId, example)).toList());
    }

    private Finding replay(UUID organizationId, Example example) {
        UUID environment = identity(organizationId, example.system());
        var adapter = new CvEngineSimulation(organizationId, environment, "demo");
        String key = "%064x".formatted(example.number());
        String cve = "CVE-2099-000" + example.number();
        boolean escalates = example.severity().equals("critical") || example.severity().equals("high");
        var history = new ArrayList<Observation>();
        int episode = 0;
        boolean open = false;
        for (String diff : List.of("new", example.second(), example.third())) {
            var row = CvEngineSimulation.sample("demo", diff).put("key", key)
                    .put("cve", cve).put("severity", example.severity());
            var event = adapter.observation(row, START.plus(history.size(), ChronoUnit.DAYS));
            boolean active = !"resolved".equals(event.metadata().get("diff"));
            var decision = SignalDecision.forObservation(open, active && escalates);
            if (decision == SignalDecision.OPEN) episode++;
            // One trigger per episode, equivalent to the delivery key for a single demo rule.
            String alert = switch (decision) {
                case OPEN, RECOVER -> SignalDecision.notification(decision == SignalDecision.RECOVER, 1, 1, true);
                case CONTINUE, NONE -> null;
            };
            open = active && escalates;
            history.add(new Observation(event.timestamp(), active, episode, open, alert));
        }
        return new Finding(identity(environment, key), cve, example.system(), example.component(),
                example.severity(), List.copyOf(history));
    }

    private UUID identity(UUID scope, String name) {
        return UUID.nameUUIDFromBytes((scope + ":" + name).getBytes(StandardCharsets.UTF_8));
    }

    private record Example(int number, String system, String component, String severity, String second, String third) {}
    public record Snapshot(boolean simulated, List<Finding> findings) {}
    public record Finding(UUID id, String cve, String system, String component, String severity,
            List<Observation> history) {}
    public record Observation(Instant timestamp, boolean active, int episode, boolean open, String alert) {}
}
