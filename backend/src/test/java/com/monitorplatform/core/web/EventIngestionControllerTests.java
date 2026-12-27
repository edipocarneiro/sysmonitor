package com.monitorplatform.core.web;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.monitorplatform.core.config.SecurityConfig;
import com.monitorplatform.core.events.EventIngestionService;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(EventIngestionController.class)
@Import({SecurityConfig.class, ApiExceptionHandler.class})
class EventIngestionControllerTests {
    @Autowired private MockMvc mockMvc;
    @MockitoBean private EventIngestionService ingestion;

    @Test
    void ingestionDoesNotRequireBrowserSessionOrCsrf() throws Exception {
        UUID id = UUID.randomUUID();
        when(ingestion.ingest(eq("structured-key"), anyList())).thenReturn(
                new EventIngestionService.IngestionResult(1, List.of(id), Instant.now()));

        mockMvc.perform(post("/api/v1/ingest/events")
                        .header("Authorization", "Bearer structured-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validEvent()))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.accepted").value(1))
                .andExpect(jsonPath("$.eventIds[0]").value(id.toString()));
    }

    @Test
    void validatesPayloadAndBatchLimit() throws Exception {
        mockMvc.perform(post("/api/v1/ingest/events")
                        .header("Authorization", "Bearer structured-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"level\":\"ERROR\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("validation_failed"));

        mockMvc.perform(post("/api/v1/ingest/events/batch")
                        .header("Authorization", "Bearer structured-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"events\":[]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("validation_failed"));
    }

    @Test
    void retryableFailuresIncludeRetryAfter() throws Exception {
        when(ingestion.ingest(eq("structured-key"), anyList())).thenThrow(
                new RetryableApiException(HttpStatus.TOO_MANY_REQUESTS,
                        "ingestion_rate_limited", "Tente novamente.", 3));

        mockMvc.perform(post("/api/v1/ingest/events")
                        .header("Authorization", "Bearer structured-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validEvent()))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "3"))
                .andExpect(jsonPath("$.code").value("ingestion_rate_limited"));
    }

    private String validEvent() {
        return "{\"level\":\"ERROR\",\"message\":\"failed\",\"timestamp\":\""
                + Instant.now() + "\"}";
    }
}
