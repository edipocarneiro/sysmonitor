package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.junit.jupiter.api.Test;

class SecuritySimulationTests {
    private final SecuritySimulation simulation = new SecuritySimulation();

    @Test
    void deterministicWithinTenantAndDisjointAcrossTenants() {
        UUID org = UUID.randomUUID();
        var preview = simulation.snapshot(org);
        assertThat(preview.simulated()).isTrue();
        assertThat(preview).isEqualTo(simulation.snapshot(org));
        assertThat(preview.findings()).extracting(SecuritySimulation.Finding::id)
                .hasSize(6).doesNotHaveDuplicates()
                .doesNotContainAnyElementsOf(simulation.snapshot(UUID.randomUUID()).findings().stream()
                        .map(SecuritySimulation.Finding::id).toList());
    }

    @Test
    void reopensOnlyAfterRecoveryAndDoesNotDuplicateAlerts() {
        var findings = simulation.snapshot(UUID.randomUUID()).findings();
        var critical = findings.getFirst().history();
        assertThat(critical).extracting(SecuritySimulation.Observation::alert)
                .containsExactly("TRIGGER", "RECOVERY", "TRIGGER");
        assertThat(critical).extracting(SecuritySimulation.Observation::episode).containsExactly(1, 1, 2);
        assertThat(findings.get(2).history()).extracting(SecuritySimulation.Observation::alert)
                .containsExactly("TRIGGER", null, null);
        assertThat(findings.get(4).history()).allMatch(item -> !item.open() && item.alert() == null);
        for (int i = 0; i < 3; i++) {
            int stage = i;
            var readings = findings.stream().map(item -> item.history().get(stage)).toList();
            assertThat(readings.stream().filter(SecuritySimulation.Observation::active).count())
                    .isEqualTo(new int[]{6, 3, 3}[stage]);
            assertThat(readings.stream().filter(SecuritySimulation.Observation::open).count())
                    .isEqualTo(new int[]{4, 2, 2}[stage]);
        }
    }

    @Test
    void operationalRuleStillHonoursOccurrenceAndRecoverySettings() {
        assertThat(SignalDecision.notification(false, 1, 2, true)).isNull();
        assertThat(SignalDecision.notification(false, 2, 2, false)).isEqualTo("TRIGGER");
        assertThat(SignalDecision.notification(true, 0, 2, false)).isNull();
        assertThat(SignalDecision.notification(true, 0, 2, true)).isEqualTo("RECOVERY");
    }
}
