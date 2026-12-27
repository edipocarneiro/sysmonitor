package com.monitorplatform.core.issues;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.inventory.*;
import com.monitorplatform.core.web.ApiException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;

class IssueServiceTests {
    private final IssueRepository issues = mock(IssueRepository.class);
    private final MonitoredSystemRepository systems = mock(MonitoredSystemRepository.class);
    private final EnvironmentRepository environments = mock(EnvironmentRepository.class);
    private final UUID organizationId = UUID.randomUUID();
    private IssueService service;

    @BeforeEach
    void setUp() {
        service = new IssueService(issues, systems, environments);
    }

    @Test
    void scopesPagedSearchAndBulkEnrichesInventoryNames() {
        MonitoredSystem system = new MonitoredSystem(organizationId, "Catalog", "catalog", null,
                SystemCriticality.HIGH);
        Environment environment = new Environment(organizationId, system.getId(), "Production",
                EnvironmentType.PRODUCTION);
        Issue issue = issue(system.getId(), environment.getId());
        when(systems.findByIdAndOrganizationId(system.getId(), organizationId)).thenReturn(Optional.of(system));
        when(environments.findByIdAndOrganizationId(environment.getId(), organizationId)).thenReturn(Optional.of(environment));
        when(issues.searchWithText(eq(organizationId), eq(system.getId()), eq(environment.getId()),
                eq(IssueStatus.OPEN), eq("Pedido"), any())).thenReturn(new PageImpl<>(List.of(issue)));
        when(systems.findAllByOrganizationIdAndIdIn(eq(organizationId), anyList())).thenReturn(List.of(system));
        when(environments.findAllByOrganizationIdAndIdIn(eq(organizationId), anyList())).thenReturn(List.of(environment));

        IssueService.IssuePage page = service.list(organizationId,
                new IssueService.IssueFilter(system.getId(), environment.getId(), IssueStatus.OPEN,
                        " Pedido ", 0, 25));

        assertThat(page.content()).hasSize(1);
        assertThat(page.content().getFirst().system().name()).isEqualTo("Catalog");
        assertThat(page.content().getFirst().environment().name()).isEqualTo("Production");
        assertThat(page.content().getFirst().occurrences()).isEqualTo(1_483);
        verify(issues).searchWithText(eq(organizationId), eq(system.getId()), eq(environment.getId()),
                eq(IssueStatus.OPEN), eq("Pedido"), argThat(value -> value.getPageSize() == 25));
    }

    @Test
    void usesQueryWithoutLoweringNullTextParameter() {
        when(issues.search(eq(organizationId), isNull(), isNull(), eq(IssueStatus.OPEN), any()))
                .thenReturn(new PageImpl<>(List.of()));

        service.list(organizationId,
                new IssueService.IssueFilter(null, null, IssueStatus.OPEN, " ", 0, 50));

        verify(issues).search(eq(organizationId), isNull(), isNull(), eq(IssueStatus.OPEN), any());
        verify(issues, never()).searchWithText(any(), any(), any(), any(), any(), any());
    }

    @Test
    void rejectsCrossTenantSystemBeforeQuery() {
        UUID foreignSystem = UUID.randomUUID();
        when(systems.findByIdAndOrganizationId(foreignSystem, organizationId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.list(organizationId,
                new IssueService.IssueFilter(foreignSystem, null, null, null, 0, 50)))
                .isInstanceOfSatisfying(ApiException.class,
                        exception -> assertThat(exception.getCode()).isEqualTo("issue_system_invalid"));
        verifyNoInteractions(issues);
    }

    @Test
    void loadsRecentSystemIssuesWithoutNullableQueryParameters() {
        MonitoredSystem system = new MonitoredSystem(organizationId, "Catalog", "catalog", null,
                SystemCriticality.HIGH);
        when(systems.findByIdAndOrganizationId(system.getId(), organizationId))
                .thenReturn(Optional.of(system));
        when(issues.findByOrganizationIdAndSystemId(eq(organizationId), eq(system.getId()), any()))
                .thenReturn(new PageImpl<>(List.of()));

        service.recentForSystem(organizationId, system.getId(), 5);

        verify(issues).findByOrganizationIdAndSystemId(eq(organizationId), eq(system.getId()),
                argThat(value -> value.getPageSize() == 5));
        verify(issues, never()).search(any(), any(), any(), any(), any());
    }

    @Test
    void changesOnlyTenantScopedIssueStatus() {
        Issue issue = issue(UUID.randomUUID(), UUID.randomUUID());
        when(issues.findByIdAndOrganizationId(issue.getId(), organizationId)).thenReturn(Optional.of(issue));
        when(issues.save(issue)).thenReturn(issue);

        IssueService.IssueView updated = service.changeStatus(organizationId, issue.getId(), IssueStatus.RESOLVED);

        assertThat(updated.status()).isEqualTo(IssueStatus.RESOLVED);
        verify(issues).findByIdAndOrganizationId(issue.getId(), organizationId);
    }

    private Issue issue(UUID systemId, UUID environmentId) {
        return new Issue(UUID.randomUUID(), organizationId, systemId, environmentId,
                "v1:abc", "IllegalStateException", "PedidoService.java:183",
                Instant.parse("2026-08-23T10:00:00Z"), Instant.parse("2026-08-25T10:00:00Z"),
                1_483, 1_000, IssueStatus.OPEN);
    }
}
