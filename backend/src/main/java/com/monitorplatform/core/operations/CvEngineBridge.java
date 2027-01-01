package com.monitorplatform.core.operations;

import com.monitorplatform.core.web.ApiException;
import java.io.IOException;
import java.net.StandardProtocolFamily;
import java.net.UnixDomainSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SelectionKey;
import java.nio.channels.Selector;
import java.nio.channels.SocketChannel;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
public class CvEngineBridge {
    public static final String ORIGIN = "https://reports.example.test";
    private final ObjectMapper mapper;
    private final boolean enabled;
    private final Semaphore slots = new Semaphore(4);

    public CvEngineBridge(ObjectMapper mapper, @Value("${app.cvengine.managed:false}") boolean enabled) {
        this.mapper = mapper;
        this.enabled = enabled;
    }

    public boolean enabled() { return enabled; }

    public JsonNode call(UUID organization, String action, Map<String, ?> fields) {
        if (!enabled || !slots.tryAcquire()) throw unavailable();
        try {
            var body = new java.util.HashMap<String, Object>(fields);
            body.put("organizationId", organization.toString());
            body.put("action", action);
            JsonNode result = mapper.readTree(exchange(mapper.writeValueAsBytes(body)));
            if (!result.isObject()) throw unavailable();
            if (result.has("error")) throw error(result.path("error").asString());
            return result;
        } catch (IOException | tools.jackson.core.JacksonException ex) {
            throw unavailable();
        } finally {
            slots.release();
        }
    }

    // Only the local broker can manage projects. Bound the duration and size of socket operations.
    private byte[] exchange(byte[] command) throws IOException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(8);
        try (var channel = SocketChannel.open(StandardProtocolFamily.UNIX); var selector = Selector.open()) {
            channel.configureBlocking(false);
            var key = channel.register(selector, SelectionKey.OP_CONNECT);
            channel.connect(UnixDomainSocketAddress.of("/run/monitor-cve-bridge/api.sock"));
            while (!channel.finishConnect()) await(selector, deadline);
            key.interestOps(SelectionKey.OP_WRITE);
            var request = ByteBuffer.allocate(command.length + 1).put(command).put((byte) '\n').flip();
            while (request.hasRemaining()) {
                if (channel.write(request) == 0) await(selector, deadline);
            }
            key.interestOps(SelectionKey.OP_READ);
            var response = ByteBuffer.allocate(65536);
            while (response.hasRemaining()) {
                int count = channel.read(response);
                if (count < 0) break;
                if (count == 0) await(selector, deadline);
                else if (response.get(response.position() - 1) == '\n') {
                    return java.util.Arrays.copyOf(response.array(), response.position());
                }
            }
            throw new IOException("Invalid response");
        }
    }

    private void await(Selector selector, long deadline) throws IOException {
        long remaining = deadline - System.nanoTime();
        if (remaining <= 0 || selector.select(Math.max(1, TimeUnit.NANOSECONDS.toMillis(remaining))) == 0) {
            throw new IOException("Timeout");
        }
        selector.selectedKeys().clear();
    }

    private ApiException error(String code) {
        if ("revision".equals(code)) return new ApiException(HttpStatus.CONFLICT, "cvengine_revision",
                "The connection or report changed. Reload and review the preview.");
        if ("unavailable".equals(code)) return unavailable();
        String message = switch (code) {
            case "date" -> "Check the timestamp. Use a report newer than the last import.";
            case "limit" -> "Reports are limited to 1 MiB and 5,000 rows.";
            case "conflict" -> "The same CVE has conflicting severities on one asset.";
            case "empty" -> "The CSV must contain at least one finding.";
            default -> "Invalid format. Check the fields, CVE IDs and severity levels.";
        };
        return new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "cvengine_invalid_report", message);
    }

    private ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "cvengine_management_unavailable",
                "Management unavailable. Refresh the integration before retrying.");
    }
}
