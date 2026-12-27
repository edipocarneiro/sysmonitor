package com.monitorplatform.core.monitoring;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isA;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

class SystemOperationalRepositoryTests {
    @SuppressWarnings("unchecked")
    @Test
    void bindsIncidentWindowAsJdbcTimestamps() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        Instant from = Instant.parse("2026-08-25T00:00:00Z");
        Instant to = Instant.parse("2026-08-26T00:00:00Z");
        org.mockito.Mockito.when(jdbc.query(anyString(), any(RowMapper.class),
                any(Object[].class))).thenReturn(List.of());

        new SystemOperationalRepository(jdbc).incidents(organizationId, systemId, from, to);

        verify(jdbc).query(anyString(), any(RowMapper.class), eq(organizationId), eq(systemId),
                isA(Timestamp.class), isA(Timestamp.class));
    }
}
