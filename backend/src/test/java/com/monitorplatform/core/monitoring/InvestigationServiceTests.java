package com.monitorplatform.core.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.monitorplatform.core.events.ClickHouseClient;
import com.monitorplatform.core.events.ClickHouseProperties;
import com.monitorplatform.core.web.ApiException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class InvestigationServiceTests {
    private final Instant now = Instant.parse("2026-12-11T19:15:00Z");

    @Test
    void boundsWindowAndRejectsTimeOutsideRetention() {
        for (String period : List.of("15m", "1h", "6h", "24h", "7d")) {
            var window = InvestigationService.window(period, null, now);
            assertThat(window.slots()).isBetween(15, 96);
            assertThat(window.from().plusSeconds((long) window.slots() * window.stepSeconds())).isEqualTo(now);
        }
        assertThatThrownBy(() -> InvestigationService.window("1h", now.plusSeconds(90), now))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> InvestigationService.window("24h", Instant.EPOCH, now))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void bulkLoadsAllSeriesWithTenantAndRetentionFilters() {
        var client = mock(ClickHouseClient.class);
        UUID org = UUID.randomUUID();
        var sources = List.of("HTTP","TCP","HEARTBEAT","SERVER","EVENT").stream()
                .map(kind -> new InvestigationService.Source(UUID.randomUUID(),kind,"Test",null,null,null,null,true))
                .toList();
        when(client.query(anyString(), anyMap(), any())).thenAnswer(invocation -> {
            String sql = invocation.getArgument(0);
            Map<String,String> bindings = invocation.getArgument(1);
            assertThat(bindings).containsEntry("org", org.toString()).containsEntry("step", "60000");
            assertThat(sql.split("organization_id=\\{org:UUID}", -1)).hasSize(6);
            assertThat(sql).contains("expires_at>now64(3)", "UNION ALL","server_metric_samples FINAL");
            for (var source : sources) assertThat(bindings).containsValue(source.id().toString());
            return """
                    {"kind":"TCP","source":"%s","slot":"2","observations":"7","failures":"1","reading":18.4,"last_ms":"73000","first_failure":"70000"}
                    """.formatted(sources.get(1).id());
        });
        var service = new InvestigationService(null, client, new ClickHouseProperties(), new ObjectMapper());
        var result = service.samples(org,sources,InvestigationService.window("1h",null,now));
        assertThat(result).containsExactly(new InvestigationService.Sample(sources.get(1).id(),"TCP",2,7,1,18.4,73000,70000L));
    }
}
