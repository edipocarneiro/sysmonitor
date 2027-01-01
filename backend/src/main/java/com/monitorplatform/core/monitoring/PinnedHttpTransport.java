package com.monitorplatform.core.monitoring;

import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Locale;
import java.util.Map;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.classic.methods.HttpUriRequestBase;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.http.io.entity.StringEntity;
import org.apache.hc.core5.http.io.HttpClientResponseHandler;
import org.apache.hc.core5.util.Timeout;
import org.springframework.stereotype.Component;

@Component
public class PinnedHttpTransport {
    public Response execute(MonitorNetworkPolicy.ResolvedTarget target, Request request) throws IOException {
        return execute(target, request, response -> new Response(response.getCode(),
                response.getFirstHeader("Location") == null ? null : response.getFirstHeader("Location").getValue()));
    }

    public byte[] readJson(MonitorNetworkPolicy.ResolvedTarget target, String bearer, int maxBytes) throws IOException {
        var request = Request.withoutBody("GET", 4000,
                Map.of("Accept", "application/json", "Authorization", "Bearer " + bearer));
        return execute(target, request, response -> {
            var entity = response.getEntity();
            if (response.getCode() != 200 || entity == null || entity.getContentType() == null
                    || entity.getContentLength() > maxBytes
                    || !"application/json".equalsIgnoreCase(ContentType.parse(entity.getContentType()).getMimeType())) {
                throw new IOException("Invalid provider response");
            }
            byte[] bytes = entity.getContent().readNBytes(maxBytes + 1);
            if (bytes.length > maxBytes) throw new IOException("Provider response too large");
            return bytes;
        });
    }

    private <T> T execute(MonitorNetworkPolicy.ResolvedTarget target, Request request,
            HttpClientResponseHandler<T> handler) throws IOException {
        String expectedHost = normalize(target.uri().getHost());
        DnsResolver pinnedResolver = new DnsResolver() {
            @Override
            public InetAddress[] resolve(String host) throws UnknownHostException {
                if (!expectedHost.equals(normalize(host))) {
                    throw new UnknownHostException("Host outside the validated target");
                }
                return target.addresses();
            }

            @Override
            public String resolveCanonicalHostname(String host) throws UnknownHostException {
                if (!expectedHost.equals(normalize(host))) {
                    throw new UnknownHostException("Host outside the validated target");
                }
                return target.uri().getHost();
            }
        };
        ConnectionConfig connectionConfig = ConnectionConfig.custom()
                .setConnectTimeout(Timeout.ofMilliseconds(request.timeoutMs()))
                .setSocketTimeout(Timeout.ofMilliseconds(request.timeoutMs()))
                .build();
        PoolingHttpClientConnectionManager manager = PoolingHttpClientConnectionManagerBuilder.create()
                .setDnsResolver(pinnedResolver)
                .setDefaultConnectionConfig(connectionConfig)
                .setMaxConnTotal(1)
                .setMaxConnPerRoute(1)
                .build();
        RequestConfig requestConfig = RequestConfig.custom()
                .setConnectionRequestTimeout(Timeout.ofMilliseconds(request.timeoutMs()))
                .setResponseTimeout(Timeout.ofMilliseconds(request.timeoutMs()))
                .setRedirectsEnabled(false)
                .setAuthenticationEnabled(false)
                .setProtocolUpgradeEnabled(false)
                .build();
        HttpUriRequestBase httpRequest = new HttpUriRequestBase(request.method(), target.uri());
        httpRequest.setConfig(requestConfig);
        request.headers().forEach(httpRequest::setHeader);
        if (request.body() != null) {
            httpRequest.setEntity(new StringEntity(request.body(), ContentType.APPLICATION_JSON));
        }
        try (manager; CloseableHttpClient client = HttpClients.custom()
                .setConnectionManager(manager)
                .disableRedirectHandling()
                .disableAutomaticRetries()
                .disableCookieManagement()
                .build()) {
            return client.execute(httpRequest, handler);
        }
    }

    private String normalize(String host) {
        return host == null ? "" : host.toLowerCase(Locale.ROOT);
    }

    public record Request(String method, int timeoutMs, Map<String, String> headers, String body) {
        public Request {
            if (timeoutMs <= 0) throw new IllegalArgumentException("timeoutMs must be positive");
            headers = Map.copyOf(headers);
        }

        @Override public String toString() { return "Request[method=" + method + "]"; }

        public static Request withoutBody(String method, int timeoutMs, Map<String, String> headers) {
            return new Request(method, timeoutMs, headers, null);
        }
    }

    public record Response(int status, String location) {}
}
