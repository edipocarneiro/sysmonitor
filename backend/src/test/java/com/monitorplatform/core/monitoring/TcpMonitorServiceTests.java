package com.monitorplatform.core.monitoring;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.AdditionalMatchers.aryEq;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.inventory.EnvironmentRepository;
import com.monitorplatform.core.inventory.MonitoredSystem;
import com.monitorplatform.core.inventory.MonitoredSystemRepository;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

@ExtendWith(MockitoExtension.class)
class TcpMonitorServiceTests {
    @Mock JdbcTemplate jdbc;
    @Mock MonitoredSystemRepository systems;
    @Mock EnvironmentRepository environments;
    @Mock MonitorNetworkPolicy networkPolicy;

    @Test
    void listCanBeRestrictedToAnOwnedSystem() {
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        when(systems.findByIdAndOrganizationId(systemId, organizationId))
                .thenReturn(Optional.of(mock(MonitoredSystem.class)));
        when(jdbc.queryForObject(anyString(), eq(Long.class), any(Object[].class))).thenReturn(0L);
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());

        TcpMonitorService service = new TcpMonitorService(jdbc, systems, environments, networkPolicy);
        TcpMonitorService.PageResult result = service.list(
                organizationId, systemId, null, 0, 100);

        assertEquals(0, result.totalElements());
        verify(jdbc).queryForObject(contains("system_id=?"), eq(Long.class),
                aryEq(new Object[]{organizationId, systemId}));
        verify(jdbc).query(contains("system_id=?"), any(RowMapper.class),
                aryEq(new Object[]{organizationId, systemId, 100, 0L}));
    }

    @Test
    void completionBindsTimestampsSupportedByPostgresql() throws Exception {
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        UUID monitorId = UUID.randomUUID();
        Instant checkedAt = Instant.parse("2026-09-17T13:52:00Z");
        ResultSet row = mock(ResultSet.class);
        when(row.getObject(1, UUID.class)).thenReturn(organizationId);
        when(row.getObject(2, UUID.class)).thenReturn(systemId);
        when(row.getString(3)).thenReturn("xyz-server SSH");
        when(row.getString(4)).thenReturn("UNKNOWN");
        when(row.getInt(5)).thenReturn(0);
        when(row.getInt(6)).thenReturn(0);
        when(row.getInt(7)).thenReturn(60);
        when(jdbc.query(contains("FROM tcp_monitors WHERE id=? FOR UPDATE"),
                any(RowMapper.class), eq(monitorId))).thenAnswer(invocation -> {
                    RowMapper<?> mapper = invocation.getArgument(1);
                    return List.of(mapper.mapRow(row, 0));
                });

        TcpMonitorService service = new TcpMonitorService(jdbc, systems, environments, networkPolicy);
        TcpMonitorService.Transition result = service.complete(monitorId,
                new TcpMonitorExecutor.Result(true, 42, "CONNECTED", null), checkedAt);

        assertEquals(MonitorState.DEGRADED, result.current());
        verify(jdbc).update(contains("UPDATE tcp_monitors SET state"), aryEq(new Object[]{
                "DEGRADED", 0, 1, Timestamp.from(checkedAt), 42, "CONNECTED", null,
                Timestamp.from(checkedAt.plusSeconds(60)), monitorId
        }));
    }
}
