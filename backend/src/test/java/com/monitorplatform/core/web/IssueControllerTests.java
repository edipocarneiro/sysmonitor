package com.monitorplatform.core.web;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.monitorplatform.core.config.SecurityConfig;
import com.monitorplatform.core.issues.IssueOccurrenceService;
import com.monitorplatform.core.issues.IssueService;
import com.monitorplatform.core.issues.IssueStatus;
import com.monitorplatform.core.security.AuditService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.*;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(IssueController.class)
@Import({SecurityConfig.class, ApiExceptionHandler.class})
class IssueControllerTests {
    @Autowired private MockMvc mockMvc;
    @MockitoBean private TenantAccessService access;
    @MockitoBean private IssueService issues;
    @MockitoBean private IssueOccurrenceService occurrences;
    @MockitoBean private AuditService audit;

    @Test
    void requiresSessionAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/orgs/default/issues"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void resolvesViewerTenantAndPassesServerFilters() throws Exception {
        Organization organization = new Organization("default", "Default");
        AuthenticatedUser user = user();
        when(access.require(eq("default"), eq(user), any(), eq(MembershipRole.VIEWER)))
                .thenReturn(new TenantAccessService.TenantAccess(organization, MembershipRole.VIEWER, false));
        when(issues.list(eq(organization.getId()), any())).thenReturn(
                new IssueService.IssuePage(List.of(), 0, 25, 0, 0));

        mockMvc.perform(get("/api/v1/orgs/default/issues")
                        .param("status", "OPEN").param("q", "Pedido").param("size", "25")
                        .with(authentication(new UsernamePasswordAuthenticationToken(user, null,
                                user.getAuthorities()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray())
                .andExpect(jsonPath("$.size").value(25));

        verify(issues).list(eq(organization.getId()), argThat(filter ->
                filter.status() == IssueStatus.OPEN && filter.search().equals("Pedido") && filter.size() == 25));
    }

    @Test
    void returnsRecentOccurrencesInsideViewerTenant() throws Exception {
        Organization organization = new Organization("default", "Default");
        AuthenticatedUser user = user();
        UUID issueId = UUID.randomUUID();
        when(access.require(eq("default"), eq(user), any(), eq(MembershipRole.VIEWER)))
                .thenReturn(new TenantAccessService.TenantAccess(
                        organization, MembershipRole.VIEWER, false));
        when(occurrences.recent(organization.getId(), issueId, 3)).thenReturn(
                new IssueOccurrenceService.Evidence(java.time.Instant.now(), UUID.randomUUID(),
                        null, List.of()));

        mockMvc.perform(get("/api/v1/orgs/default/issues/{issueId}/occurrences", issueId)
                        .param("size", "3")
                        .with(authentication(new UsernamePasswordAuthenticationToken(user, null,
                                user.getAuthorities()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.occurrences").isArray());

        verify(occurrences).recent(organization.getId(), issueId, 3);
    }

    private AuthenticatedUser user() {
        return new AuthenticatedUser(UUID.randomUUID(), "Operator", "operator@example.com",
                "hash", true, null, false);
    }
}
