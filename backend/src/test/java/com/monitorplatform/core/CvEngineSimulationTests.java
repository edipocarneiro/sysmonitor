package com.monitorplatform.core;

import static com.monitorplatform.core.operations.CvEngineSimulation.sample;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import com.monitorplatform.core.events.EventLevel;
import com.monitorplatform.core.operations.CvEngineSimulation;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class CvEngineSimulationTests {
    private final UUID organization = UUID.randomUUID();
    private final UUID environment = UUID.randomUUID();
    private final CvEngineSimulation simulation = new CvEngineSimulation(organization, environment, "demo");
    private final Instant time = Instant.parse("2027-01-01T12:00:00Z");

    @Test
    void keepsOnlySafeFieldsAndDoesNotCreateApplicationErrors() {
        var row = sample("demo", "new").put("evidence", "excluded").put("token", "excluded")
                .put("organization_id", "excluded").put("environment_id", "excluded").put("host", "excluded");
        var event = simulation.observation(row, time);
        assertThat(event).isEqualTo(simulation.observation(sample("demo", "new"), time));
        assertThat(event.level()).isEqualTo(EventLevel.INFO);
        assertThat(event.metadata()).containsOnlyKeys("simulated", "findingKey", "cve", "severity", "diff")
                .containsEntry("simulated", true).containsEntry("severity", "critical");
        assertThat(event.host()).isNull();
        assertThat(event.source()).isEqualTo("cvengine.simulated");
    }

    @Test
    void isolatesIdenticalKeysAndPreservesDistinctObservationsAcrossReplays() {
        var row = sample("demo", "new");
        var first = simulation.observation(row, time);
        assertThat(simulation.observation(row, time)).isEqualTo(first);
        assertThat(new CvEngineSimulation(UUID.randomUUID(), environment, "demo")
                .observation(row, time).clientEventId()).isNotEqualTo(first.clientEventId());
        assertThat(new CvEngineSimulation(organization, UUID.randomUUID(), "demo")
                .observation(row, time).clientEventId()).isNotEqualTo(first.clientEventId());
        for (String diff : new String[]{"changed", "unchanged", "resolved", "new"}) {
            var next = simulation.observation(sample("demo", diff), first.timestamp().plusSeconds(1));
            assertThat(next.clientEventId()).isNotEqualTo(first.clientEventId());
            assertThat(next.metadata()).containsEntry("diff", diff)
                    .containsEntry("findingKey", first.metadata().get("findingKey"));
            first = next;
        }
    }

    @ParameterizedTest
    @CsvSource({"project,other", "key,bad", "diff,unknown", "severity,secret", "cve,invalid"})
    void rejectsMismatchesAndMissingFields(String field, String value) {
        var row = sample("demo", "new").put(field, value);
        assertThatIllegalArgumentException().isThrownBy(() -> simulation.observation(row, time));
        row.remove(field);
        assertThatIllegalArgumentException().isThrownBy(() -> simulation.observation(row, time));
    }
}
