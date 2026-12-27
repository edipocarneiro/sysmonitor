package com.monitorplatform.core.operations;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.monitorplatform.core.monitoring.MonitorWorkerProperties;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class AlertDeliveryWorkerTests {
    @Test
    void startsWithoutSmtpWhenDeliveryWorkerIsDisabled() {
        MonitorWorkerProperties properties = mock(MonitorWorkerProperties.class);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(properties.isEnabled()).thenReturn(false);

        AlertDeliveryWorker worker = new AlertDeliveryWorker(properties, jdbc,
                mock(AlertDeliverySender.class));

        worker.poll();

        verifyNoInteractions(jdbc);
    }
}
