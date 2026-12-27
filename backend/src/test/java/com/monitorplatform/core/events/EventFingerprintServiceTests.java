package com.monitorplatform.core.events;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class EventFingerprintServiceTests {
    private final EventFingerprintService service = new EventFingerprintService();

    @Test
    void normalizesVolatileIdentifiersNumbersAndLineNumbers() {
        var first = service.fingerprint(EventLevel.ERROR, "Pedido 123 falhou em 2026-08-25T02:10:11Z",
                "PedidoService", "IllegalStateException",
                "java.lang.IllegalStateException\n\tat com.example.PedidoService.processar(PedidoService.java:183)\n\tat org.springframework.web.Filter.doFilter(Filter.java:90)");
        var second = service.fingerprint(EventLevel.ERROR, "Pedido 987 falhou em 2026-08-26T04:20:31Z",
                "PedidoService", "IllegalStateException",
                "java.lang.IllegalStateException\n\tat com.example.PedidoService.processar(PedidoService.java:241)");

        assertThat(first.value()).startsWith("v1:").isEqualTo(second.value());
        assertThat(first.principalFrame()).isEqualTo("com.example.PedidoService.processar(PedidoService.java:183)");
        assertThat(first.title()).isEqualTo("IllegalStateException");
    }

    @Test
    void separatesDifferentApplicationFramesAndSources() {
        var first = service.fingerprint(EventLevel.CRITICAL, "Falhou 42", "worker",
                "RuntimeException", "\tat com.example.A.run(A.java:10)");
        var second = service.fingerprint(EventLevel.CRITICAL, "Falhou 99", "api",
                "RuntimeException", "\tat com.example.B.run(B.java:10)");

        assertThat(first.value()).isNotEqualTo(second.value());
    }

    @Test
    void doesNotFingerprintNonErrorLevels() {
        assertThat(service.fingerprint(EventLevel.WARN, "Warning", "worker", null, null)).isNull();
        assertThat(service.fingerprint(EventLevel.INFO, "Info", null, null, null)).isNull();
    }
}
