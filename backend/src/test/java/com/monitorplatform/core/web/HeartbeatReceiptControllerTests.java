package com.monitorplatform.core.web;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.monitorplatform.core.config.SecurityConfig;
import com.monitorplatform.core.monitoring.HeartbeatService;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(HeartbeatReceiptController.class)
@Import({SecurityConfig.class, ApiExceptionHandler.class})
class HeartbeatReceiptControllerTests {
    @Autowired private MockMvc mockMvc;
    @MockitoBean private HeartbeatService heartbeats;

    @Test
    void acceptsTokenInHeaderWithoutBrowserSessionOrCsrf() throws Exception {
        UUID monitorId = UUID.randomUUID();
        Instant receivedAt = Instant.parse("2026-08-25T18:00:00Z");
        when(heartbeats.receive("hb_example.secret")).thenReturn(
                new HeartbeatService.Receipt(monitorId, receivedAt, HeartbeatService.State.OK));

        mockMvc.perform(post("/api/v1/heartbeat")
                        .header("X-Heartbeat-Token", "hb_example.secret"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.monitorId").value(monitorId.toString()))
                .andExpect(jsonPath("$.state").value("OK"));

        verify(heartbeats).receive("hb_example.secret");
    }

    @Test
    void rejectsReceiptWithoutTokenHeader() throws Exception {
        mockMvc.perform(post("/api/v1/heartbeat"))
                .andExpect(status().isBadRequest());
    }
    @Test
    void acceptsMeasuredOutageAndAcknowledgesObservation() throws Exception {
        UUID monitorId = UUID.randomUUID();
        when(heartbeats.receivePower("hb_example.secret", false, new BigDecimal("1.04")))
                .thenReturn(new HeartbeatService.Receipt(monitorId, Instant.now(), HeartbeatService.State.OK, false));

        mockMvc.perform(post("/api/v1/heartbeat")
                        .header("X-Heartbeat-Token", "hb_example.secret")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"powerPresent\":false,\"volts\":1.04}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.reportedPowerPresent").value(false));
    }

    @Test
    void rejectsMissingOrOutOfRangePowerMeasurements() throws Exception {
        for (String payload : new String[]{"{}", "{\"powerPresent\":true,\"volts\":601}"}) {
            mockMvc.perform(post("/api/v1/heartbeat")
                            .header("X-Heartbeat-Token", "hb_example.secret")
                            .contentType(MediaType.APPLICATION_JSON).content(payload))
                    .andExpect(status().isBadRequest());
        }
    }

}
