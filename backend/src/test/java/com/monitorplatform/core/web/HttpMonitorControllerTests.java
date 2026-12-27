package com.monitorplatform.core.web;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.monitorplatform.core.config.SecurityConfig;
import com.monitorplatform.core.monitoring.*;
import com.monitorplatform.core.security.*;
import com.monitorplatform.core.tenant.*;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(HttpMonitorController.class)
@Import({SecurityConfig.class, ApiExceptionHandler.class})
class HttpMonitorControllerTests {
    @Autowired private MockMvc mockMvc;
    @MockitoBean private TenantAccessService access;
    @MockitoBean private HttpMonitorService service;
    @MockitoBean private MonitorHistoryService history;
    @MockitoBean private AuditService audit;

    @Test
    void requiresSessionAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/orgs/default/monitors/http"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void filtersSystemAndStateInsideViewerTenant() throws Exception {
        Organization organization = new Organization("default", "Default");
        AuthenticatedUser user = user();
        UUID systemId = UUID.randomUUID();
        allowViewer(organization, user);
        when(service.list(eq(organization.getId()), eq(systemId), eq(MonitorState.DOWN), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of()));

        mockMvc.perform(get("/api/v1/orgs/default/monitors/http")
                        .param("systemId", systemId.toString())
                        .param("state", "DOWN")
                        .with(authentication(token(user))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isArray());

        verify(service).list(eq(organization.getId()), eq(systemId), eq(MonitorState.DOWN),
                argThat(page -> page.getPageSize() == 50));
    }

    @Test
    void returnsTenantScopedMonitorDetail() throws Exception {
        Organization organization = new Organization("default", "Default");
        AuthenticatedUser user = user();
        allowViewer(organization, user);
        HttpMonitor monitor = new HttpMonitor(organization.getId(), UUID.randomUUID(),
                UUID.randomUUID(), "API pública", "https://example.com/health",
                MonitorHttpMethod.GET, 60, 5_000, 200, true);
        when(service.require(organization.getId(), monitor.getId())).thenReturn(monitor);

        mockMvc.perform(get("/api/v1/orgs/default/monitors/http/{id}", monitor.getId())
                        .with(authentication(token(user))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(monitor.getId().toString()))
                .andExpect(jsonPath("$.name").value("API pública"));
    }

    @Test
    void returnsTenantScopedExecutionHistory() throws Exception {
        Organization organization = new Organization("default", "Default");
        AuthenticatedUser user = user();
        UUID monitorId = UUID.randomUUID();
        allowViewer(organization, user);
        when(history.recent(organization.getId(), monitorId, 5)).thenReturn(
                new MonitorHistoryService.History(java.time.Instant.now(), List.of()));

        mockMvc.perform(get("/api/v1/orgs/default/monitors/http/{id}/history", monitorId)
                        .param("size", "5").with(authentication(token(user))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.executions").isArray());

        verify(history).recent(organization.getId(), monitorId, 5);
    }

    private void allowViewer(Organization organization, AuthenticatedUser user) {
        when(access.require(eq("default"), eq(user), any(), eq(MembershipRole.VIEWER)))
                .thenReturn(new TenantAccessService.TenantAccess(organization,
                        MembershipRole.VIEWER, false));
    }

    private UsernamePasswordAuthenticationToken token(AuthenticatedUser user) {
        return new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities());
    }

    private AuthenticatedUser user() {
        return new AuthenticatedUser(UUID.randomUUID(), "Viewer", "viewer@example.com",
                "hash", true, null, false);
    }
}
