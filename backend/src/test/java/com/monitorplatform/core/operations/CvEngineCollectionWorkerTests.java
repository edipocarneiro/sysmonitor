package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;

class CvEngineCollectionWorkerTests {
    private CvEngineClient.Finding finding(long id, String severity, String diff) {
        return new CvEngineClient.Finding("CVE-2099-1000", severity, diff, id, null, null, null);
    }

    private CvEngineClient.Page page(int number, int total, CvEngineClient.Finding... rows) {
        return new CvEngineClient.Page(number, total, number == 1 && rows.length < total, Instant.now(), List.of(rows));
    }

    @Test
    void foldsActiveMatchesAcrossPagesKeepingHighestSeverity() {
        var first = page(1, 4, finding(4,"high","unchanged"), finding(3,"critical","resolved"));
        var second = page(2, 4, finding(2,"critical","changed"), finding(1,"high","new"));
        var snapshot = CvEngineCollectionWorker.read(n -> n == 1 ? first : second);
        assertThat(snapshot.total()).isEqualTo(4);
        assertThat(snapshot.eligible()).containsOnlyKeys("CVE-2099-1000").containsValue("CRITICAL");
    }

    @Test
    void ignoresResolvedAndLowerSeverities() {
        assertThat(CvEngineCollectionWorker.read(n -> page(1, 3, finding(3,"medium",null),
                finding(2,"high","resolved"), finding(1,"critical","resolved"))).eligible()).isEmpty();
    }

    @Test
    void rejectsRepeatedIdsChangedTotalsAndOversizedReads() {
        var row = finding(1,"high","new");
        var first = page(1,2,row);
        for (var second : List.of(page(2,2,row), page(2,3,finding(2,"high",null)), page(2,2))) {
            assertThatThrownBy(() -> CvEngineCollectionWorker.read(n -> n == 1 ? first : second))
                    .isInstanceOf(IllegalStateException.class);
        }
        assertThatThrownBy(() -> CvEngineCollectionWorker.read(n -> page(1,5001,row)))
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void rejectsChangedFirstPageAndPartialFailures() {
        var calls = new AtomicInteger();
        assertThatThrownBy(() -> CvEngineCollectionWorker.read(n ->
                page(n,2,finding(calls.incrementAndGet(),"high","new"))))
                .hasMessage("Changed results");
        assertThatThrownBy(() -> CvEngineCollectionWorker.read(n -> {
            if (n == 2) throw new IllegalStateException("missing page");
            return page(1,2,finding(1,"high","new"));
        })).hasMessage("missing page");
    }
}
