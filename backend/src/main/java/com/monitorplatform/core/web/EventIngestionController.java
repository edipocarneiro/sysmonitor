package com.monitorplatform.core.web;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.monitorplatform.core.events.EventIngestionService;
import com.monitorplatform.core.events.EventLevel;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/ingest/events")
public class EventIngestionController {
    private final EventIngestionService ingestion;

    public EventIngestionController(EventIngestionService ingestion) {
        this.ingestion = ingestion;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.ACCEPTED)
    EventIngestionService.IngestionResult ingest(
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
            @Valid @RequestBody EventRequest body) {
        return ingestion.ingest(bearer(authorization), List.of(body.toInput()));
    }

    @PostMapping("/batch")
    @ResponseStatus(HttpStatus.ACCEPTED)
    EventIngestionService.IngestionResult ingestBatch(
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
            @Valid @RequestBody BatchRequest body) {
        return ingestion.ingest(bearer(authorization), body.events().stream().map(EventRequest::toInput).toList());
    }

    private static String bearer(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) return null;
        return authorization.substring(7).trim();
    }

    public record BatchRequest(@NotNull @Size(min = 1, max = 100)
            List<@Valid EventRequest> events) {}

    public record EventRequest(
            @NotNull EventLevel level,
            @NotBlank @Size(max = 16384) String message,
            @NotNull Instant timestamp,
            @Size(max = 255) String source,
            @Size(max = 255) String host,
            @JsonAlias("exception_type") @Size(max = 255) String exceptionType,
            @JsonAlias("stack_trace") @Size(max = 262144) String stackTrace,
            Map<String, Object> metadata,
            @JsonAlias("client_event_id") UUID clientEventId) {
        EventIngestionService.IncomingEvent toInput() {
            return new EventIngestionService.IncomingEvent(level, message, timestamp, source, host,
                    exceptionType, stackTrace, metadata, clientEventId);
        }
    }
}
