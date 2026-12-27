package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.net.InetAddress;
import java.net.URI;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class HttpMonitorExecutorTests {
    @Test
    void validatesAndPinsEveryRedirectTargetBeforeConnecting() throws Exception {
        MonitorNetworkPolicy policy = mock(MonitorNetworkPolicy.class);
        PinnedHttpTransport transport = mock(PinnedHttpTransport.class);
        MonitorNetworkPolicy.ResolvedTarget initial = target("https://api.example.test/health", "93.184.216.34");
        MonitorNetworkPolicy.ResolvedTarget redirected = target("https://status.example.test/ready", "93.184.216.35");
        when(policy.resolve(initial.uri().toString())).thenReturn(initial);
        when(policy.resolve(redirected.uri().toString())).thenReturn(redirected);
        when(transport.execute(eq(initial), any())).thenReturn(new PinnedHttpTransport.Response(302,
                redirected.uri().toString()));
        when(transport.execute(eq(redirected), any())).thenReturn(new PinnedHttpTransport.Response(200, null));
        HttpMonitor monitor = new HttpMonitor(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "Public API", initial.uri().toString(), MonitorHttpMethod.GET, 60, 5_000, 200, true);

        HttpMonitorExecutor.Result result = new HttpMonitorExecutor(policy, transport).execute(monitor);

        assertThat(result.success()).isTrue();
        assertThat(result.httpStatus()).isEqualTo(200);
        verify(policy).resolve(initial.uri().toString());
        verify(policy).resolve(redirected.uri().toString());
        verify(transport).execute(eq(initial), any());
        verify(transport).execute(eq(redirected), any());
    }

    private MonitorNetworkPolicy.ResolvedTarget target(String uri, String address) throws Exception {
        return new MonitorNetworkPolicy.ResolvedTarget(URI.create(uri),
                new InetAddress[] { InetAddress.getByName(address) });
    }
}
