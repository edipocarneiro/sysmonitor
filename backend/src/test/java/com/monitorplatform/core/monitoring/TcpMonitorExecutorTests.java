package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import java.net.ServerSocket;
import java.time.Instant;
import java.util.UUID;
import com.monitorplatform.core.web.ApiException;
import org.springframework.http.HttpStatus;
import org.junit.jupiter.api.Test;

class TcpMonitorExecutorTests {
    @Test void distinguishesConnectedAndRefusedPorts() throws Exception {
        MonitorNetworkPolicy policy=mock(MonitorNetworkPolicy.class);when(policy.validateHost(anyString())).thenReturn("127.0.0.1");
        TcpMonitorExecutor executor=new TcpMonitorExecutor(policy);
        try(ServerSocket server=new ServerSocket(0)){
            var connected=executor.execute(monitor(server.getLocalPort()));
            assertThat(connected.success()).isTrue();assertThat(connected.result()).isEqualTo("CONNECTED");
        }
        try(ServerSocket closed=new ServerSocket(0)){
            int port=closed.getLocalPort();closed.close();var refused=executor.execute(monitor(port));
            assertThat(refused.success()).isFalse();assertThat(refused.result()).isEqualTo("REFUSED");
        }
    }
    @Test void reportsDnsFailureWithoutExposingExceptionDetails(){MonitorNetworkPolicy policy=mock(MonitorNetworkPolicy.class);when(policy.validateHost(anyString())).thenThrow(new ApiException(HttpStatus.BAD_REQUEST,"monitor_dns_unresolved","unresolved"));var result=new TcpMonitorExecutor(policy).execute(monitor(443));assertThat(result.result()).isEqualTo("DNS_ERROR");assertThat(result.error()).isEqualTo("DNS_ERROR");}
    private TcpMonitorService.View monitor(int port){return new TcpMonitorService.View(UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),"database","127.0.0.1",port,60,1000,true,MonitorState.UNKNOWN,0,0,null,null,null,null,Instant.now(),Instant.now(),Instant.now());}
}
