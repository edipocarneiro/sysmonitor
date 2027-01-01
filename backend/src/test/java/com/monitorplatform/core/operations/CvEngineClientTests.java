package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.monitoring.MonitorNetworkPolicy;
import com.monitorplatform.core.monitoring.MonitorNetworkPolicy.ResolvedTarget;
import com.monitorplatform.core.monitoring.PinnedHttpTransport;
import com.monitorplatform.core.web.ApiException;
import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import tools.jackson.databind.ObjectMapper;

class CvEngineClientTests {
    private static final String BASE = "https://reports.example.test";
    private static final String ME = """
            {"token":{"read_only":true},"projects":[{"slug":"orders"}]}
            """;
    private static final String PAGE = """
            {"page":2,"page_size":20,"total":21,"truncated":false,"has_more":false,"next_page":null,
             "results":[{"type":"cve","kind":"match","id":42,"title":"CVE-2099-0012","severity":"critical",
               "key":null,"diff":null,"host":"private","note":"private","url":"private","assignee":"private"}]}
            """;
    private final MonitorNetworkPolicy network = mock(MonitorNetworkPolicy.class);
    private final PinnedHttpTransport transport = mock(PinnedHttpTransport.class);
    private final CvEngineClient client = new CvEngineClient(network, transport, new ObjectMapper());

    @BeforeEach
    void resolve() {
        when(network.resolve(BASE + "/api/v1/me")).thenReturn(new ResolvedTarget(
                URI.create(BASE + "/api/v1/me"), new InetAddress[]{InetAddress.getLoopbackAddress()}));
    }

    private void provider(String me, String page) throws Exception {
        when(transport.readJson(any(), eq("sample"), anyInt()))
                .thenReturn(me.getBytes(StandardCharsets.UTF_8), page.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void keepsTheApprovedAddressAndOnlyProjectsSafeCveFields() throws Exception {
        provider(ME, PAGE);
        var page = client.findings(BASE, "orders", "sample", 2);
        assertThat(page.items()).containsExactly(new CvEngineClient.Finding("CVE-2099-0012", "critical", null, 42, null, null, null));
        assertThat(page.total()).isEqualTo(21);
        var target = ArgumentCaptor.forClass(ResolvedTarget.class);
        verify(transport, times(2)).readJson(target.capture(), eq("sample"), anyInt());
        assertThat(target.getValue().uri().toString())
                .isEqualTo(BASE + "/api/v1/projects/orders/findings?type=cve&status=all&page_size=20&page=2");
        assertThat(target.getValue().addresses()).containsExactly(InetAddress.getLoopbackAddress());
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://example.test", "https://user@example.test", "https://example.test/other",
            "https://127.0.0.1", "https://example.test:8000", "https://example.test?q=1"})
    void rejectsNonOriginsBeforeConnecting(String origin) {
        assertThatThrownBy(() -> client.findings(origin, "orders", "sample", 1)).isInstanceOf(ApiException.class);
        verifyNoInteractions(transport);
    }

    @Test
    void rejectsAggregateProjectBeforeConnecting() {
        assertThatThrownBy(() -> client.findings(BASE, "_all", "sample", 1)).isInstanceOf(ApiException.class);
        verifyNoInteractions(transport);
    }

    @ParameterizedTest
    @ValueSource(strings = {"false", "\"true\"", "null"})
    void refusesWritableOrAmbiguousCredentials(String readOnly) throws Exception {
        provider(ME.replace("true", readOnly), PAGE);
        assertThatThrownBy(() -> client.findings(BASE, "orders", "sample", 2)).isInstanceOf(ApiException.class);
        verify(transport).readJson(any(), anyString(), anyInt());
    }

    @Test
    void refusesCrossProjectToken() throws Exception {
        provider(ME.replace("orders", "foreign"), PAGE);
        assertThatThrownBy(() -> client.findings(BASE, "orders", "sample", 2)).isInstanceOf(ApiException.class);
        verify(transport).readJson(any(), anyString(), anyInt());
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "invalid private", "{\"page\":2,\"total\":21,\"results\":[]}"})
    void neverConvertsFailuresIntoAnEmptyPage(String body) throws Exception {
        provider(ME, body);
        assertThatThrownBy(() -> client.findings(BASE, "orders", "sample", 2))
                .isInstanceOf(ApiException.class).hasMessageNotContaining("private");
    }
}
