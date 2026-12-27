package com.monitorplatform.core.events;

import com.monitorplatform.core.security.CorrelationIdFilter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.zip.GZIPInputStream;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
public class IngestionPayloadFilter extends OncePerRequestFilter {
    static final int MAX_BYTES = 1024 * 1024;

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/v1/ingest/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        String encoding = request.getHeader("Content-Encoding");
        boolean gzip = encoding != null && "gzip".equals(encoding.toLowerCase(Locale.ROOT).trim());
        if (encoding != null && !encoding.isBlank() && !gzip && !"identity".equalsIgnoreCase(encoding)) {
            problem(request, response, 415, "content_encoding_unsupported",
                    "Use Content-Encoding gzip or identity.");
            return;
        }
        try (InputStream source = gzip ? new GZIPInputStream(request.getInputStream()) : request.getInputStream()) {
            byte[] body = source.readNBytes(MAX_BYTES + 1);
            if (body.length > MAX_BYTES) {
                problem(request, response, 413, "payload_too_large",
                        "The body of the request exceeds 1 MiB after decompression.");
                return;
            }
            filterChain.doFilter(new BufferedRequest(request, body), response);
        } catch (java.util.zip.ZipException exception) {
            problem(request, response, 400, "invalid_gzip", "The gzip body is invalid.");
        }
    }

    private void problem(HttpServletRequest request, HttpServletResponse response, int status,
            String code, String detail) throws IOException {
        Object correlationId = request.getAttribute(CorrelationIdFilter.ATTRIBUTE);
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"type\":\"urn:monitor:problem:" + code
                + "\",\"title\":\"" + title(status) + "\",\"status\":" + status
                + ",\"code\":\"" + code + "\",\"detail\":\"" + detail
                + "\",\"correlationId\":\"" + correlationId + "\"}");
    }

    private String title(int status) {
        return switch (status) {
            case 400 -> "Bad Request";
            case 413 -> "Payload Too Large";
            case 415 -> "Unsupported Media Type";
            default -> "Request Failed";
        };
    }

    private static final class BufferedRequest extends HttpServletRequestWrapper {
        private final byte[] body;
        BufferedRequest(HttpServletRequest request, byte[] body) {
            super(request);
            this.body = body;
        }
        @Override public int getContentLength() { return body.length; }
        @Override public long getContentLengthLong() { return body.length; }
        @Override public String getHeader(String name) {
            if ("content-encoding".equalsIgnoreCase(name)) return null;
            if ("content-length".equalsIgnoreCase(name)) return Integer.toString(body.length);
            return super.getHeader(name);
        }
        @Override public ServletInputStream getInputStream() {
            ByteArrayInputStream input = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override public int read() { return input.read(); }
                @Override public int read(byte[] bytes, int offset, int length) {
                    return input.read(bytes, offset, length);
                }
                @Override public boolean isFinished() { return input.available() == 0; }
                @Override public boolean isReady() { return true; }
                @Override public void setReadListener(ReadListener listener) {
                    try {
                        if (!isFinished()) listener.onDataAvailable();
                        if (isFinished()) listener.onAllDataRead();
                    } catch (IOException exception) {
                        listener.onError(exception);
                    }
                }
            };
        }
        @Override public BufferedReader getReader() {
            return new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8));
        }
    }
}
