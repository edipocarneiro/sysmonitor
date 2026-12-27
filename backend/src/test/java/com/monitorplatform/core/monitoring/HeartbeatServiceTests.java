package com.monitorplatform.core.monitoring;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.AdditionalMatchers.aryEq;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.inventory.EnvironmentRepository;
import com.monitorplatform.core.inventory.MonitoredSystem;
import com.monitorplatform.core.inventory.MonitoredSystemRepository;
import com.monitorplatform.core.operations.IncidentService;
import com.monitorplatform.core.operations.AlertService;
import com.monitorplatform.core.security.SecureTokenService;
import java.math.BigDecimal;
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
class HeartbeatServiceTests {
    @Mock JdbcTemplate jdbc;
    @Mock MonitoredSystemRepository systems;
    @Mock EnvironmentRepository environments;
    @Mock SecureTokenService tokens;
    @Mock HeartbeatHistoryWriter history;
    @Mock IncidentService incidents;

    @Test
    void receiveBindsPostgresTimestampInsteadOfUnsupportedInstant() throws Exception {
        UUID organizationId = UUID.randomUUID();
        UUID monitorId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        String raw = "hb_" + organizationId + ".abcdefghijklmnopqrstuvwxyz1234567890";
        when(tokens.hash(raw)).thenReturn("a".repeat(64));

        ResultSet resultSet = mock(ResultSet.class);
        when(resultSet.getObject("id", UUID.class)).thenReturn(monitorId);
        when(resultSet.getObject("organization_id", UUID.class)).thenReturn(organizationId);
        when(resultSet.getObject("system_id", UUID.class)).thenReturn(systemId);
        when(resultSet.getString("name")).thenReturn("Job diário");
        when(resultSet.getInt("expected_interval_seconds")).thenReturn(60);
        when(resultSet.getInt("grace_period_seconds")).thenReturn(60);
        when(resultSet.getString("state")).thenReturn("UNKNOWN");
        when(resultSet.getTimestamp(anyString())).thenAnswer(invocation ->
                "created_at".equals(invocation.getArgument(0))
                        ? Timestamp.from(Instant.now()) : null);
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            return List.of(mapper.mapRow(resultSet, 0));
        });

        HeartbeatService service = new HeartbeatService(
                jdbc, systems, environments, tokens, history, incidents);
        HeartbeatService.Receipt receipt = service.receive(raw);

        assertEquals(monitorId, receipt.monitorId());
        verify(jdbc).update(startsWith("UPDATE heartbeat_monitors"),
                isA(Timestamp.class), eq(organizationId), eq(monitorId));
        verify(history).write(eq(organizationId), eq(monitorId), any(Instant.class));
        verifyNoInteractions(incidents);
    }

    @Test
    void opensAndResolvesPowerIncidentUsingEachMeasuredVoltage() throws Exception {
        UUID org = UUID.randomUUID();
        UUID monitorId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        String token = "hb_" + org + ".abcdefghijklmnopqrstuvwxyz1234567890";
        when(tokens.hash(token)).thenReturn("a".repeat(64));
        ResultSet row = mock(ResultSet.class);
        when(row.getObject("id", UUID.class)).thenReturn(monitorId);
        when(row.getObject("organization_id", UUID.class)).thenReturn(org);
        when(row.getObject("system_id", UUID.class)).thenReturn(systemId);
        when(row.getString("state")).thenReturn("OK");
        when(row.getString("name")).thenReturn("Monitoramento de Energia");
        when(row.getBoolean("power_monitor")).thenReturn(true);
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            return List.of(mapper.mapRow(row, 0));
        });

        HeartbeatService service = new HeartbeatService(jdbc, systems, environments, tokens, history, incidents);
        assertEquals(false, service.receivePower(token, false, new BigDecimal("1.04")).reportedPowerPresent());
        assertEquals(true, service.receivePower(token, true, new BigDecimal("210.95")).reportedPowerPresent());

        String key = "POWER:" + monitorId;
        verify(incidents).signal(org, systemId, key, AlertService.SourceType.POWER,
                monitorId, IncidentService.Severity.CRITICAL, "Falta de energia — tensão lida: 1,04 V",
                true, "Tensão medida na rede AC: 1,04 V.");
        verify(incidents).signal(org, systemId, key, AlertService.SourceType.POWER,
                monitorId, IncidentService.Severity.CRITICAL, "Retorno de energia — tensão lida: 210,95 V",
                false, "Tensão medida na rede AC: 210,95 V.");
    }

    @Test
    void listCanBeRestrictedToAnOwnedSystem() {
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        when(systems.findByIdAndOrganizationId(systemId, organizationId))
                .thenReturn(Optional.of(mock(MonitoredSystem.class)));
        when(jdbc.queryForObject(anyString(), eq(Long.class), any(Object[].class))).thenReturn(0L);
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());

        HeartbeatService service = new HeartbeatService(
                jdbc, systems, environments, tokens, history, incidents);
        HeartbeatService.PageResult result = service.list(
                organizationId, systemId, null, 0, 100);

        assertEquals(0, result.totalElements());
        verify(jdbc).queryForObject(contains("system_id=?"), eq(Long.class),
                aryEq(new Object[]{organizationId, systemId}));
        verify(jdbc).query(contains("system_id=?"), any(RowMapper.class),
                aryEq(new Object[]{organizationId, systemId, 100, 0L}));
    }
}
