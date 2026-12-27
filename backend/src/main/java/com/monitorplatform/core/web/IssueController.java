package com.monitorplatform.core.web;

import com.monitorplatform.core.issues.IssueService;
import com.monitorplatform.core.issues.IssueService.IssueFilter;
import com.monitorplatform.core.issues.IssueOccurrenceService;
import com.monitorplatform.core.issues.IssueStatus;
import com.monitorplatform.core.security.AuditService;
import com.monitorplatform.core.security.AuthenticatedUser;
import com.monitorplatform.core.tenant.MembershipRole;
import com.monitorplatform.core.tenant.TenantAccessService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/orgs/{slug}/issues")
public class IssueController {
    private final TenantAccessService access;
    private final IssueService issues;
    private final IssueOccurrenceService occurrences;
    private final AuditService audit;

    public IssueController(TenantAccessService access, IssueService issues,
            IssueOccurrenceService occurrences, AuditService audit) {
        this.access = access;
        this.issues = issues;
        this.occurrences = occurrences;
        this.audit = audit;
    }

    @GetMapping
    IssueService.IssuePage list(@PathVariable String slug,
            @RequestParam(required = false) UUID systemId,
            @RequestParam(required = false) UUID environmentId,
            @RequestParam(required = false) IssueStatus status,
            @RequestParam(required = false, name = "q") String search,
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            Authentication authentication, HttpServletRequest request) {
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.VIEWER);
        return issues.list(organizationId,
                new IssueFilter(systemId, environmentId, status, search, page, size));
    }

    @GetMapping("/{issueId}")
    IssueService.IssueView detail(@PathVariable String slug, @PathVariable UUID issueId,
            Authentication authentication, HttpServletRequest request) {
        return issues.detail(tenant(slug, authentication, request, MembershipRole.VIEWER), issueId);
    }

    @GetMapping("/{issueId}/occurrences")
    IssueOccurrenceService.Evidence occurrences(@PathVariable String slug,
            @PathVariable UUID issueId,
            @RequestParam(defaultValue = "5") @Min(1) @Max(10) int size,
            Authentication authentication, HttpServletRequest request) {
        return occurrences.recent(
                tenant(slug, authentication, request, MembershipRole.VIEWER), issueId, size);
    }

    @PatchMapping("/{issueId}/status")
    IssueService.IssueView changeStatus(@PathVariable String slug, @PathVariable UUID issueId,
            @Valid @RequestBody UpdateIssueStatus body, Authentication authentication,
            HttpServletRequest request) {
        AuthenticatedUser principal = (AuthenticatedUser) authentication.getPrincipal();
        UUID organizationId = tenant(slug, authentication, request, MembershipRole.OPERATOR);
        IssueService.IssueView updated = issues.changeStatus(organizationId, issueId, body.status());
        audit.record(principal.id(), organizationId, "ISSUE_STATUS_CHANGED", "ISSUE",
                issueId.toString(), request);
        return updated;
    }

    private UUID tenant(String slug, Authentication authentication, HttpServletRequest request,
            MembershipRole role) {
        return access.require(slug, (AuthenticatedUser) authentication.getPrincipal(),
                request.getSession(false), role).organization().getId();
    }

    public record UpdateIssueStatus(@NotNull IssueStatus status) {}
}
