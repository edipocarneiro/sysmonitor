package com.monitorplatform.core.issues;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.events.EventLevel;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class IssueOccurrenceServiceTests {
    @Test
    void readsRecentTenantScopedOccurrencesAndLatestStack() {
        IssueRepository issues = mock(IssueRepository.class);
        ClickHouseProperties properties = new ClickHouseProperties();
        properties.setEnabled(true);
        ClickHouseClient clickHouse = mock(ClickHouseClient.class);
        UUID organizationId = UUID.randomUUID();
        UUID systemId = UUID.randomUUID();
        UUID environmentId = UUID.randomUUID();
        UUID issueId = UUID.randomUUID();
        UUID eventId = UUID.randomUUID();
        Issue issue = new Issue(issueId, organizationId, systemId, environmentId,
                "v1:fingerprint", "Falha ao processar", "App.java:42",
                Instant.parse("2026-08-25T10:00:00Z"),
                Instant.parse("2026-08-25T11:00:00Z"), 2, 2, IssueStatus.OPEN);
        when(issues.findByIdAndOrganizationId(issueId, organizationId))
                .thenReturn(Optional.of(issue));
        when(clickHouse.query(anyString(), anyMap(), any())).thenReturn("""
                {"event_uuid":"%s","event_timestamp_ms":1787655600000,"level":"ERROR",\
                "message":"Falha ao processar 123","source":"PedidoService","host":"srv-1",\
                "exception_type":"IllegalStateException","stack_trace":"stack line"}
                """.formatted(eventId));

        IssueOccurrenceService.Evidence evidence = new IssueOccurrenceService(
                issues, properties, clickHouse, new ObjectMapper())
                .recent(organizationId, issueId, 5);

        assertThat(evidence.environmentId()).isEqualTo(environmentId);
        assertThat(evidence.latestStackTrace()).isEqualTo("stack line");
        assertThat(evidence.occurrences()).singleElement().satisfies(occurrence -> {
            assertThat(occurrence.eventId()).isEqualTo(eventId);
            assertThat(occurrence.level()).isEqualTo(EventLevel.ERROR);
            assertThat(occurrence.host()).isEqualTo("srv-1");
        });
        verify(clickHouse).query(argThat(sql -> sql.contains("organization_id = {organizationId:UUID}")
                && sql.contains("fingerprint = {fingerprint:String}")), anyMap(), any());
    }
}
