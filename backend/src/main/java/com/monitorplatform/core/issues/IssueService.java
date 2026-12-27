package com.monitorplatform.core.issues;

import com.monitorplatform.core.inventory.Environment;
import com.monitorplatform.core.inventory.EnvironmentRepository;
import com.monitorplatform.core.inventory.MonitoredSystem;
import com.monitorplatform.core.inventory.MonitoredSystemRepository;
import com.monitorplatform.core.web.ApiException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class IssueService {
    private static final int MAX_PAGE_SIZE = 100;
    private final IssueRepository issues;
    private final MonitoredSystemRepository systems;
    private final EnvironmentRepository environments;

    public IssueService(IssueRepository issues, MonitoredSystemRepository systems,
            EnvironmentRepository environments) {
        this.issues = issues;
        this.systems = systems;
        this.environments = environments;
    }

    @Transactional(readOnly = true)
    public IssuePage list(UUID organizationId, IssueFilter requested) {
        IssueFilter filter = normalize(requested);
        validateScope(organizationId, filter.systemId(), filter.environmentId());
        PageRequest pageable = PageRequest.of(filter.page(), filter.size(),
                Sort.by(Sort.Order.desc("lastSeen"), Sort.Order.desc("id")));
        Page<Issue> result = filter.search() == null
                ? issues.search(organizationId, filter.systemId(), filter.environmentId(),
                        filter.status(), pageable)
                : issues.searchWithText(organizationId, filter.systemId(), filter.environmentId(),
                        filter.status(), filter.search(), pageable);
        Names names = names(organizationId, result.getContent());
        return new IssuePage(result.getContent().stream().map(issue -> view(issue, names)).toList(),
                result.getNumber(), result.getSize(), result.getTotalPages(), result.getTotalElements());
    }

    @Transactional(readOnly = true)
    public IssuePage recentForSystem(UUID organizationId, UUID systemId, int size) {
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw badRequest("issue_page_size_invalid", "O tamanho da página deve estar entre 1 e 100.");
        }
        validateScope(organizationId, systemId, null);
        Page<Issue> result = issues.findByOrganizationIdAndSystemId(organizationId, systemId,
                PageRequest.of(0, size,
                        Sort.by(Sort.Order.desc("lastSeen"), Sort.Order.desc("id"))));
        Names names = names(organizationId, result.getContent());
        return new IssuePage(result.getContent().stream().map(issue -> view(issue, names)).toList(),
                result.getNumber(), result.getSize(), result.getTotalPages(), result.getTotalElements());
    }

    @Transactional(readOnly = true)
    public IssueView detail(UUID organizationId, UUID issueId) {
        Issue issue = require(organizationId, issueId);
        return view(issue, names(organizationId, List.of(issue)));
    }

    @Transactional
    public IssueView changeStatus(UUID organizationId, UUID issueId, IssueStatus status) {
        Issue issue = require(organizationId, issueId);
        issue.changeStatus(status);
        Issue saved = issues.save(issue);
        return view(saved, names(organizationId, List.of(saved)));
    }

    private Issue require(UUID organizationId, UUID issueId) {
        return issues.findByIdAndOrganizationId(issueId, organizationId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                        "issue_not_found", "Erro agrupado não encontrado."));
    }

    private IssueFilter normalize(IssueFilter value) {
        int page = value.page() == null ? 0 : value.page();
        int size = value.size() == null ? 50 : value.size();
        if (page < 0 || page > 100_000) throw badRequest("issue_page_invalid", "Página inválida.");
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw badRequest("issue_page_size_invalid", "O tamanho da página deve estar entre 1 e 100.");
        }
        String search = value.search();
        if (search != null) {
            search = search.trim();
            if (search.isEmpty()) search = null;
            else if (search.length() > 200) {
                throw badRequest("issue_search_invalid", "A busca excede 200 caracteres.");
            }
        }
        return new IssueFilter(value.systemId(), value.environmentId(), value.status(), search, page, size);
    }

    private void validateScope(UUID organizationId, UUID systemId, UUID environmentId) {
        if (systemId != null && systems.findByIdAndOrganizationId(systemId, organizationId).isEmpty()) {
            throw badRequest("issue_system_invalid", "Sistema inválido para esta organização.");
        }
        if (environmentId != null) {
            Environment environment = environments.findByIdAndOrganizationId(environmentId, organizationId)
                    .orElseThrow(() -> badRequest("issue_environment_invalid",
                            "Ambiente inválido para esta organização."));
            if (systemId != null && !systemId.equals(environment.getSystemId())) {
                throw badRequest("issue_environment_invalid", "O ambiente não pertence ao sistema informado.");
            }
        }
    }

    private Names names(UUID organizationId, List<Issue> values) {
        List<UUID> systemIds = values.stream().map(Issue::getSystemId).distinct().toList();
        List<UUID> environmentIds = values.stream().map(Issue::getEnvironmentId).distinct().toList();
        Map<UUID, String> systemNames = systemIds.isEmpty() ? Map.of() : systems
                .findAllByOrganizationIdAndIdIn(organizationId, systemIds).stream()
                .collect(Collectors.toMap(MonitoredSystem::getId, MonitoredSystem::getName));
        Map<UUID, String> environmentNames = environmentIds.isEmpty() ? Map.of() : environments
                .findAllByOrganizationIdAndIdIn(organizationId, environmentIds).stream()
                .collect(Collectors.toMap(Environment::getId, Environment::getName));
        return new Names(systemNames, environmentNames);
    }

    private IssueView view(Issue issue, Names names) {
        return new IssueView(issue.getId(), issue.getFingerprint(), issue.getFingerprintVersion(),
                issue.getTitle(), issue.getMainFrame(), issue.getFirstSeen(), issue.getLastSeen(),
                issue.getOccurrences(), issue.getRetainedOccurrences(), issue.getStatus(),
                new ResourceReference(issue.getSystemId(), names.systems().get(issue.getSystemId())),
                new ResourceReference(issue.getEnvironmentId(), names.environments().get(issue.getEnvironmentId())));
    }

    private ApiException badRequest(String code, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message);
    }

    public record IssueFilter(UUID systemId, UUID environmentId, IssueStatus status,
            String search, Integer page, Integer size) {}
    public record IssuePage(List<IssueView> content, int page, int size,
            int totalPages, long totalElements) {}
    public record IssueView(UUID id, String fingerprint, String fingerprintVersion,
            String title, String mainFrame, java.time.Instant firstSeen, java.time.Instant lastSeen,
            long occurrences, long retainedOccurrences, IssueStatus status,
            ResourceReference system, ResourceReference environment) {}
    public record ResourceReference(UUID id, String name) {}
    private record Names(Map<UUID, String> systems, Map<UUID, String> environments) {}
}
