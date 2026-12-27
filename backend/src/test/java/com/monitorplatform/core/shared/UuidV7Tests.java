package com.monitorplatform.core.shared;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.junit.jupiter.api.Test;

class UuidV7Tests {
    @Test
    void generatesRfc4122VariantVersionSevenIdentifiers() {
        UUID id = UuidV7.randomUuid(1_725_000_000_000L);
        assertThat(id.version()).isEqualTo(7);
        assertThat(id.variant()).isEqualTo(2);
        assertThat(id.getMostSignificantBits() >>> 16).isEqualTo(1_725_000_000_000L);
    }
}
