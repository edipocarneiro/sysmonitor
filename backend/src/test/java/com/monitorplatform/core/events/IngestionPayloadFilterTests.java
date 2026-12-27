package com.monitorplatform.core.events;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.GZIPOutputStream;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class IngestionPayloadFilterTests {
    private final IngestionPayloadFilter filter = new IngestionPayloadFilter();

    @Test
    void decompressesGzipBeforePassingRequest() throws Exception {
        byte[] json = "{\"message\":\"ok\"}".getBytes(StandardCharsets.UTF_8);
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/ingest/events");
        request.addHeader("Content-Encoding", "gzip");
        request.setContent(gzip(json));
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> received = new AtomicReference<>();

        filter.doFilter(request, response, (wrapped, ignored) -> received.set(
                new String(wrapped.getInputStream().readAllBytes(), StandardCharsets.UTF_8)));

        assertThat(received.get()).isEqualTo(new String(json, StandardCharsets.UTF_8));
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void rejectsDecodedPayloadAboveOneMib() throws Exception {
        byte[] large = new byte[IngestionPayloadFilter.MAX_BYTES + 1];
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/ingest/events");
        request.setContent(large);
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, (wrapped, ignored) -> {});

        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(response.getContentAsString()).contains("payload_too_large");
    }

    private byte[] gzip(byte[] input) throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (GZIPOutputStream gzip = new GZIPOutputStream(output)) { gzip.write(input); }
        return output.toByteArray();
    }
}
