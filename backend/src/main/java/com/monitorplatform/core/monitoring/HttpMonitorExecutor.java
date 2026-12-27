package com.monitorplatform.core.monitoring;

import java.net.SocketTimeoutException;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

@Component
public class HttpMonitorExecutor {
    private static final Set<Integer> REDIRECTS = Set.of(301, 302, 303, 307, 308);
    private final MonitorNetworkPolicy networkPolicy;
    private final PinnedHttpTransport transport;
    public HttpMonitorExecutor(MonitorNetworkPolicy networkPolicy, PinnedHttpTransport transport) {
        this.networkPolicy = networkPolicy;
        this.transport = transport;
    }

    public Result execute(HttpMonitor monitor) {
        long started = System.nanoTime(); Integer status = null;
        try {
            MonitorNetworkPolicy.ResolvedTarget target = networkPolicy.resolve(monitor.getUrl());
            for (int redirects = 0; redirects <= 5; redirects++) {
                PinnedHttpTransport.Response response = transport.execute(target,
                        PinnedHttpTransport.Request.withoutBody(monitor.getMethod().name(), monitor.getTimeoutMs(),
                                Map.of("User-Agent", "MonitorPlatform/1.0")));
                status = response.status();
                if (!REDIRECTS.contains(status)) {
                    int elapsed = elapsed(started);
                    return new Result(status == monitor.getExpectedStatus(), elapsed, status,
                            status == monitor.getExpectedStatus() ? null : "HTTP_STATUS_MISMATCH");
                }
                if (redirects == 5) return new Result(false, elapsed(started), status, "TOO_MANY_REDIRECTS");
                String location = response.location();
                if (location == null) return new Result(false, elapsed(started), status, "REDIRECT_WITHOUT_LOCATION");
                target = networkPolicy.resolve(target.uri().resolve(location).toString());
            }
            return new Result(false, elapsed(started), status, "EXECUTION_FAILED");
        } catch (SocketTimeoutException | org.apache.hc.core5.http.ConnectionRequestTimeoutException exception) {
            return new Result(false, elapsed(started), status, "TIMEOUT");
        } catch (Exception exception) {
            return new Result(false, elapsed(started), status, errorCode(exception));
        }
    }
    private int elapsed(long start) { return (int) Math.min(Integer.MAX_VALUE, (System.nanoTime() - start) / 1_000_000L); }
    private String errorCode(Exception exception) {
        if (exception instanceof java.net.ConnectException) return "CONNECTION_FAILED";
        if (exception instanceof java.net.UnknownHostException) return "DNS_ERROR";
        if (exception instanceof javax.net.ssl.SSLException) return "TLS_ERROR";
        if (exception instanceof com.monitorplatform.core.web.ApiException) return "TARGET_BLOCKED";
        return "REQUEST_FAILED";
    }
    public record Result(boolean success, int responseTimeMs, Integer httpStatus, String error) {}
}
