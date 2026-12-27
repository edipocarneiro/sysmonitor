package com.monitorplatform.core.web;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.monitorplatform.core.config.SecurityConfig;
import com.monitorplatform.core.monitoring.SystemOperationalService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.Organization;
import com.monitorplatform.core.tenant.TenantAccessService;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(SystemOperationalController.class)
@Import({SecurityConfig.class, ApiExceptionHandler.class})
class SystemOperationalControllerTests {
    @Autowired private MockMvc mockMvc;
    @MockitoBean private TenantAccessService access;
    @MockitoBean private SystemOperationalService operations;

    @Test
    void returnsSummaryOnlyInsideViewerTenantScope() throws Exception {
        Organization organization = new Organization("default", "Default");
        AuthenticatedUser user = new AuthenticatedUser(UUID.randomUUID(), "Viewer",
                "viewer@example.com", "hash", true, null, false);
        UUID systemId = UUID.randomUUID();
        Instant now = Instant.now();
        when(access.require(eq("default"), eq(user), any(), eq(MembershipRole.VIEWER)))
                .thenReturn(new TenantAccessService.TenantAccess(
                        organization, MembershipRole.VIEWER, false));
        when(operations.summary(organization.getId(), systemId, "7d")).thenReturn(
                new SystemOperationalService.Summary("7d", 3600, now.minusSeconds(60), now,
                        SystemOperationalService.State.NO_DATA, null, null, 0, 0, null, 0,
                        new SystemOperationalService.MonitorSummary(0, 0, 0, 0, 0),
                        SystemOperationalService.HistoryState.AVAILABLE, List.of(), List.of()));

        mockMvc.perform(get("/api/v1/orgs/default/systems/{systemId}/operational-summary",
                        systemId).param("period", "7d")
                        .with(authentication(new UsernamePasswordAuthenticationToken(
                                user, null, user.getAuthorities()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.period").value("7d"))
                .andExpect(jsonPath("$.historyState").value("AVAILABLE"));

        verify(operations).summary(organization.getId(), systemId, "7d");
    }
}
