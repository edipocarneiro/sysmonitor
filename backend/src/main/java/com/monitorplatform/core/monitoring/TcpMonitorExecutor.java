package com.monitorplatform.core.monitoring;

import java.net.*;
import org.springframework.stereotype.Component;

@Component
public class TcpMonitorExecutor {
    private final MonitorNetworkPolicy networkPolicy;
    public TcpMonitorExecutor(MonitorNetworkPolicy networkPolicy) { this.networkPolicy = networkPolicy; }

    public Result execute(TcpMonitorService.View monitor) {
        long started = System.nanoTime();
        try {
            String host = networkPolicy.validateHost(monitor.host());
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(host, monitor.port()), monitor.timeoutMs());
            }
            return new Result(true, elapsed(started), "CONNECTED", null);
        } catch (UnknownHostException exception) {
            return new Result(false, elapsed(started), "DNS_ERROR", "DNS_ERROR");
        } catch (SocketTimeoutException exception) {
            return new Result(false, elapsed(started), "TIMEOUT", "TIMEOUT");
        } catch (ConnectException exception) {
            return new Result(false, elapsed(started), "REFUSED", "CONNECTION_REFUSED");
        } catch (com.monitorplatform.core.web.ApiException exception) {
            if ("monitor_dns_unresolved".equals(exception.getCode())) {
                return new Result(false, elapsed(started), "DNS_ERROR", "DNS_ERROR");
            }
            return new Result(false, elapsed(started), "BLOCKED", "TARGET_BLOCKED");
        } catch (Exception exception) {
            return new Result(false, elapsed(started), "CONNECTION_ERROR", "CONNECTION_FAILED");
        }
    }
    private int elapsed(long start) { return (int) Math.min(Integer.MAX_VALUE, (System.nanoTime() - start) / 1_000_000L); }
    public record Result(boolean success, int responseTimeMs, String result, String error) {}
}
