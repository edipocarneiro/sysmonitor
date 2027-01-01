package com.monitorplatform.core.operations;

import com.monitorplatform.core.monitoring.MonitorNetworkPolicy;
import com.monitorplatform.core.monitoring.MonitorNetworkPolicy.ResolvedTarget;
import com.monitorplatform.core.monitoring.PinnedHttpTransport;
import com.monitorplatform.core.web.ApiException;
import java.io.IOException;
import java.net.URI;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Semaphore;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
public class CvEngineClient {
    private static final int SIZE = 20;
    private static final Set<String> SEVERITIES = Set.of("critical", "high", "medium", "low", "info", "unknown");
    private static final Set<String> CHANGES = Set.of("new", "changed", "unchanged", "resolved");
    private final MonitorNetworkPolicy network;
    private final PinnedHttpTransport transport;
    private final ObjectMapper mapper;
    private final Semaphore slots = new Semaphore(4);

    public CvEngineClient(MonitorNetworkPolicy network, PinnedHttpTransport transport, ObjectMapper mapper) {
        this.network = network;
        this.transport = transport;
        this.mapper = mapper;
    }

    public String origin(String input) {
        try {
            URI uri = URI.create(input);
            String host = uri.getHost();
            if (host != null && host.matches("[A-Za-z0-9.-]+[.][A-Za-z]{2,63}")
                    && "https".equalsIgnoreCase(uri.getScheme()) && uri.getRawUserInfo() == null
                    && (uri.getPort() == -1 || uri.getPort() == 443)
                    && uri.getRawQuery() == null && uri.getRawFragment() == null
                    && ("".equals(uri.getPath()) || "/".equals(uri.getRawPath()))) {
                return "https://" + host.toLowerCase(Locale.ROOT);
            }
        } catch (IllegalArgumentException ignored) {
            // A URI exception may include credentials from malformed input.
        }
        throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_cvengine_origin",
                "Enter the public HTTPS origin without a path, parameters or credentials.");
    }

    public Page findings(String origin, String project, String token, int page) {
        if (page < 1 || page > 1_000_000 || !project.matches("[A-Za-z0-9][A-Za-z0-9_-]{0,99}")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_cvengine_query", "Check the project and page.");
        }
        String base = origin(origin);
        if (!slots.tryAcquire()) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "cvengine_busy", "Requests in progress. Try again shortly.");
        try {
            var target = network.resolve(base + "/api/v1/me");
            JsonNode me = mapper.readTree(transport.readJson(target, token, 128 * 1024));
            JsonNode projects = me.path("projects");
            JsonNode readOnly = me.at("/token/read_only");
            if (!readOnly.isBoolean() || !readOnly.asBoolean() || !projects.isArray() || projects.size() != 1
                    || !project.equals(projects.get(0).path("slug").stringValue())) {
                throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "cvengine_scope",
                        "Use a read-only credential limited to this project.");
            }
            URI uri = URI.create(base + "/api/v1/projects/" + project
                    + "/findings?type=cve&status=all&page_size=" + SIZE + "&page=" + page);
            var pinned = new ResolvedTarget(uri, target.addresses());
            return parse(mapper.readTree(transport.readJson(pinned, token, 1024 * 1024)), page, project,
                    CvEngineBridge.ORIGIN.equals(base) && project.startsWith("mon-"));
        } catch (ApiException e) {
            throw e;
        } catch (IOException | RuntimeException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "cvengine_unavailable",
                    "Query unavailable. Check the connection, credential and cvENGINE version.");
        } finally {
            slots.release();
        }
    }

    private Page parse(JsonNode json, int page, String project, boolean local) {
        JsonNode results = json.path("results");
        long offset = (page - 1L) * SIZE;
        long total = json.path("total").asLong(-1);
        boolean more = total > offset + SIZE;
        if (!results.isArray() || !json.path("total").isIntegralNumber() || total < 0
                || json.path("page").asInt() != page || json.path("page_size").asInt() != SIZE
                || !json.path("truncated").isBoolean() || json.path("truncated").asBoolean()
                || !json.path("has_more").isBoolean()
                || json.path("has_more").asBoolean() != more
                || (more && json.path("next_page").asInt() != page + 1)
                || results.size() != Math.min(SIZE, Math.max(0, total - offset))) {
            throw new IllegalArgumentException();
        }
        List<Finding> items = new ArrayList<>();
        for (JsonNode row : results) {
            String cve = row.path("title").stringValue();
            String severity = row.path("severity").stringValue();
            String diff = row.path("diff").stringValue();
            if (!"cve".equals(row.path("type").stringValue()) || !"match".equals(row.path("kind").stringValue())
                    || cve == null || !cve.matches("CVE-[0-9]{4}-[0-9]{4,12}") || !SEVERITIES.contains(severity)
                    || !row.path("id").isIntegralNumber() || row.path("id").asLong() < 1
                    || (row.has("project") && !project.equals(row.path("project").stringValue()))
                    || (row.hasNonNull("diff") && (diff == null || !CHANGES.contains(diff)))) {
                throw new IllegalArgumentException();
            }
            if (local && (!row.path("system").isString() || !row.path("environment").isString()
                    || !row.path("observedAt").isString())) throw new IllegalArgumentException();
            items.add(new Finding(cve, severity, diff, row.path("id").asLong(),
                    local ? row.path("system").stringValue() : null,
                    local ? row.path("environment").stringValue() : null,
                    local ? Instant.parse(row.path("observedAt").stringValue()) : null));
        }
        return new Page(page, total, more, Instant.now(), List.copyOf(items));
    }

    public record Finding(String cve, String severity, String diff, long id,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String system,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String environment,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) Instant observedAt) {}
    public record Page(int page, long total, boolean hasMore, Instant queriedAt, List<Finding> items) {}
}
