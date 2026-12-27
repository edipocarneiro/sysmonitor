package com.monitorplatform.core.web;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.monitorplatform.core.config.SecurityConfig;
import com.monitorplatform.core.inventory.AgentTelemetryService;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(AgentTelemetryController.class)
@Import({SecurityConfig.class, ApiExceptionHandler.class})
class AgentTelemetryControllerTests {
    @Autowired private MockMvc mockMvc;
    @MockitoBean private AgentTelemetryService telemetry;

    @Test
    void inodeCountsAreOptionalAndMustBeConsistent() {
        var old = new AgentTelemetryController.DiskRequest("/", "ext4", 100, 20, null, null).toSnapshot();
        org.junit.jupiter.api.Assertions.assertNull(old.freeInodes());
        var full = new AgentTelemetryController.DiskRequest("/", "ext4", 100, 20, 50L, 0L).toSnapshot();
        org.junit.jupiter.api.Assertions.assertEquals(0L, full.freeInodes());
        org.junit.jupiter.api.Assertions.assertThrows(ApiException.class,
                () -> new AgentTelemetryController.DiskRequest("/", "ext4", 100, 20, 5L, 6L).toSnapshot());
    }

    @Test
    void missingCredentialReturnsAgentSpecificUnauthorizedProblem() throws Exception {
        mockMvc.perform(get("/api/v1/agent/instructions"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("agent_credential_invalid"));
    }

    @Test
    void validAgentCredentialDoesNotRequireBrowserSessionOrCsrf() throws Exception {
        when(telemetry.instructions(anyString())).thenReturn(
                new AgentTelemetryService.AgentInstruction(true, Instant.now()));
        mockMvc.perform(get("/api/v1/agent/instructions")
                        .header("Authorization", "Bearer mona.valid"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.collectNow").value(true));
    }

    @Test
    void telemetryPayloadIsValidatedBeforePersistence() throws Exception {
        mockMvc.perform(post("/api/v1/agent/telemetry")
                        .header("Authorization", "Bearer mona.valid")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"hostname\":\"\",\"services\":[],\"disks\":[]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_payload"));
    }
}
