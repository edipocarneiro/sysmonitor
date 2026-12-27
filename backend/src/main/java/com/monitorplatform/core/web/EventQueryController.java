package com.monitorplatform.core.web;

import com.monitorplatform.core.events.EventLevel;
import com.monitorplatform.core.events.EventQueryService;
import com.monitorplatform.core.events.EventQueryService.EventFilter;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.TenantAccessService;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orgs/{slug}/events")
public class EventQueryController {
    private final TenantAccessService access;
    private final EventQueryService events;

    public EventQueryController(TenantAccessService access, EventQueryService events) {
        this.access = access;
        this.events = events;
    }

    @GetMapping
    EventQueryService.EventPage list(@PathVariable String slug,
            @RequestParam(required = false) UUID systemId,
            @RequestParam(required = false) UUID environmentId,
            @RequestParam(required = false, name = "level") Set<EventLevel> levels,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
            @RequestParam(required = false) String host,
            @RequestParam(required = false) String source,
            @RequestParam(required = false, name = "q") String search,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer size,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request);
        return events.list(organizationId, new EventFilter(systemId, environmentId, levels,
                from, to, host, source, search, cursor, size));
    }

    @GetMapping("/{eventId}")
    EventQueryService.EventDetail detail(@PathVariable String slug, @PathVariable UUID eventId,
            @RequestParam UUID environmentId,
            Authentication authentication, HttpServletRequest request) {
        return events.detail(tenant(slug, authentication, request), environmentId, eventId);
    }

    private UUID tenant(String slug, Authentication authentication, HttpServletRequest request) {
        return access.require(slug, (AuthenticatedUser) authentication.getPrincipal(),
                request.getSession(false), MembershipRole.VIEWER).organization().getId();
    }
}
