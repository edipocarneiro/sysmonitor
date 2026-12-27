package com.monitorplatform.core.web;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.monitorplatform.core.config.SecurityConfig;
import com.monitorplatform.core.inventory.ServerMetricHistoryService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.*;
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

@WebMvcTest(ServerMetricController.class)
@Import({SecurityConfig.class, ApiExceptionHandler.class})
class ServerMetricControllerTests {
    @Autowired private MockMvc mockMvc;
    @MockitoBean private TenantAccessService access;
    @MockitoBean private ServerMetricHistoryService history;

    @Test
    void returnsHistoryOnlyInsideViewerTenantScope() throws Exception {
        Organization organization = new Organization("default", "Default");
        AuthenticatedUser user = new AuthenticatedUser(UUID.randomUUID(), "Viewer",
                "viewer@example.com", "hash", true, null, false);
        UUID serverId = UUID.randomUUID();
        when(access.require(eq("default"), eq(user), any(), eq(MembershipRole.VIEWER)))
                .thenReturn(new TenantAccessService.TenantAccess(
                        organization, MembershipRole.VIEWER, false));
        when(history.history(organization.getId(), serverId, "7d")).thenReturn(
                new ServerMetricHistoryService.History("7d", Instant.now().minusSeconds(60),
                        Instant.now(), 3600, List.of()));

        mockMvc.perform(get("/api/v1/orgs/default/servers/{serverId}/metrics", serverId)
                        .param("period", "7d")
                        .with(authentication(new UsernamePasswordAuthenticationToken(
                                user, null, user.getAuthorities()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.period").value("7d"))
                .andExpect(jsonPath("$.points").isArray());

        verify(history).history(organization.getId(), serverId, "7d");
    }
}
