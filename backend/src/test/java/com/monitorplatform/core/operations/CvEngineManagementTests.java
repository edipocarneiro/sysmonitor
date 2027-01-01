package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.monitorplatform.core.web.ApiException;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class CvEngineManagementTests {
    private final UUID org = UUID.randomUUID();
    private final CvEngineBridge bridge = mock(CvEngineBridge.class);
    private final CvEngineManagement management = new CvEngineManagement(null, null, null, bridge);
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void firstVisitHasNoCredentialOrProject() {
        when(bridge.call(org, "state", Map.of())).thenReturn(mapper.createObjectNode().put("enabled", false));
        assertThat(management.status(org)).isEqualTo(new CvEngineManagement.Status(false, null, null, null));
    }

    @Test
    void stateDoesNotExposeProviderInternals() {
        var saved = mapper.createObjectNode().put("enabled", true).put("project", "sample")
                .put("revision", UUID.randomUUID().toString()).put("ciphertext", "private-fixture").put("tokenId", 42);
        when(bridge.call(org, "state", Map.of())).thenReturn(saved);
        String result = mapper.writeValueAsString(management.status(org));
        assertThat(result).contains("sample").doesNotContain("ciphertext", "private-fixture", "tokenId");
        assertThatThrownBy(() -> management.page(org, UUID.randomUUID(), 1)).isInstanceOf(ApiException.class);
    }
}
