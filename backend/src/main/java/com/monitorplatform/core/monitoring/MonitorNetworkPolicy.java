package com.monitorplatform.core.monitoring;

import com.monitorplatform.core.web.ApiException;
import java.net.*;
import java.util.Arrays;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class MonitorNetworkPolicy {
    private final AddressResolver resolver;

    public MonitorNetworkPolicy() {
        this(InetAddress::getAllByName);
    }

    MonitorNetworkPolicy(AddressResolver resolver) {
        this.resolver = resolver;
    }

    public URI validate(String value) {
        return resolve(value).uri();
    }

    public ResolvedTarget resolve(String value) {
        try {
            URI uri = URI.create(value.trim());
            if (!("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))
                    || uri.getHost() == null || uri.getUserInfo() != null) {
                throw invalid();
            }
            List<InetAddress> addresses = List.of(resolver.resolve(uri.getHost()));
            if (addresses.isEmpty() || addresses.stream().anyMatch(this::blocked)) throw blockedTarget();
            return new ResolvedTarget(uri, addresses.toArray(InetAddress[]::new));
        } catch (UnknownHostException exception) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "monitor_dns_unresolved",
                    "O host do monitor não pôde ser resolvido.");
        } catch (IllegalArgumentException exception) {
            throw invalid();
        }
    }

    public String validateHost(String value) {
        String host = value == null ? "" : value.trim();
        if (host.isBlank() || host.length() > 253 || host.contains("://") || host.contains("/")
                || host.contains("@")) throw invalidHost();
        try {
            List<InetAddress> addresses = List.of(resolver.resolve(host));
            if (addresses.isEmpty() || addresses.stream().anyMatch(this::blocked)) throw blockedTarget();
            return host;
        } catch (UnknownHostException exception) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "monitor_dns_unresolved",
                    "O host do monitor não pôde ser resolvido.");
        }
    }

    private boolean blocked(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) return true;
        byte[] value = address.getAddress();
        return value.length == 16 && ((value[0] & 0xfe) == 0xfc);
    }
    private ApiException invalid() { return new ApiException(HttpStatus.BAD_REQUEST, "invalid_monitor_url",
            "Informe uma URL HTTP ou HTTPS pública, sem credenciais embutidas."); }
    private ApiException blockedTarget() { return new ApiException(HttpStatus.BAD_REQUEST, "monitor_target_blocked",
            "O destino pertence a uma rede bloqueada pela política SSRF."); }
    private ApiException invalidHost() { return new ApiException(HttpStatus.BAD_REQUEST, "invalid_monitor_host",
            "Informe um hostname ou endereço IP público, sem protocolo, caminho ou credenciais."); }

    @FunctionalInterface
    interface AddressResolver {
        InetAddress[] resolve(String host) throws UnknownHostException;
    }

    public record ResolvedTarget(URI uri, InetAddress[] addresses) {
        public ResolvedTarget {
            addresses = Arrays.copyOf(addresses, addresses.length);
        }

        @Override
        public InetAddress[] addresses() {
            return Arrays.copyOf(addresses, addresses.length);
        }
    }
}
