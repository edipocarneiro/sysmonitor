package com.monitorplatform.core.web;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.monitorplatform.core.config.SecurityConfig;
import com.monitorplatform.core.events.EventLevel;
import com.monitorplatform.core.events.EventQueryService;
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

@WebMvcTest(EventQueryController.class)
@Import({SecurityConfig.class, ApiExceptionHandler.class})
class EventQueryControllerTests {
    @Autowired private MockMvc mockMvc;
    @MockitoBean private TenantAccessService access;
    @MockitoBean private EventQueryService events;

    @Test
    void requiresSessionAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/orgs/default/events"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void resolvesTenantAndPassesValidatedFilters() throws Exception {
        Organization organization = new Organization("default", "Default");
        AuthenticatedUser user = user();
        when(access.require(eq("default"), eq(user), any(), eq(MembershipRole.VIEWER)))
                .thenReturn(new TenantAccessService.TenantAccess(organization, MembershipRole.VIEWER, false));
        when(events.list(eq(organization.getId()), any())).thenReturn(
                new EventQueryService.EventPage(List.of(), null, false,
                        Instant.parse("2026-08-24T00:00:00Z"), Instant.parse("2026-08-25T00:00:00Z")));

        mockMvc.perform(get("/api/v1/orgs/default/events")
                        .param("level", "ERROR")
                        .param("size", "25")
                        .with(authentication(new UsernamePasswordAuthenticationToken(user, null,
                                user.getAuthorities()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isArray())
                .andExpect(jsonPath("$.hasMore").value(false));

        verify(events).list(eq(organization.getId()), argThat(filter ->
                filter.levels().contains(EventLevel.ERROR) && filter.size() == 25));
    }

    private AuthenticatedUser user() {
        return new AuthenticatedUser(UUID.randomUUID(), "Operator", "operator@example.com",
                "hash", true, null, false);
    }
}
