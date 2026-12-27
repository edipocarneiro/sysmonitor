package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import com.monitorplatform.core.web.ApiException;
import java.net.InetAddress;
import org.junit.jupiter.api.Test;

class MonitorNetworkPolicyTests {
    private final MonitorNetworkPolicy policy = new MonitorNetworkPolicy();
    @Test void blocksLoopbackAndPrivateNetworks() {
        assertThatThrownBy(() -> policy.validate("http://127.0.0.1/health"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("monitor_target_blocked");
        assertThatThrownBy(() -> policy.validate("http://10.0.0.1/health"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("monitor_target_blocked");
    }
    @Test void rejectsCredentialsAndNonHttpSchemes() {
        assertThatThrownBy(() -> policy.validate("https://user:secret@example.com/health"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("invalid_monitor_url");
        assertThatThrownBy(() -> policy.validate("file:///etc/passwd"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("invalid_monitor_url");
    }
    @Test void appliesTheSameBoundaryToTcpHosts() {
        assertThatThrownBy(() -> policy.validateHost("127.0.0.1"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("monitor_target_blocked");
        assertThatThrownBy(() -> policy.validateHost("https://example.com/path"))
                .isInstanceOf(ApiException.class).extracting("code").isEqualTo("invalid_monitor_host");
    }

    @Test void retainsTheValidatedAddressesForTheConnection() throws Exception {
        InetAddress approved = InetAddress.getByName("93.184.216.34");
        MonitorNetworkPolicy deterministic = new MonitorNetworkPolicy(host -> new InetAddress[] { approved });

        MonitorNetworkPolicy.ResolvedTarget target = deterministic.resolve("https://example.test/health");

        assertThat(target.uri().toString()).isEqualTo("https://example.test/health");
        assertThat(target.addresses()).containsExactly(approved);
        InetAddress[] exposed = target.addresses();
        exposed[0] = InetAddress.getLoopbackAddress();
        assertThat(target.addresses()).containsExactly(approved);
    }
}
