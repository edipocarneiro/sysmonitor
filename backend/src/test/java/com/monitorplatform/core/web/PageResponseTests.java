package com.monitorplatform.core.web;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

class PageResponseTests {

    @Test
    void exposesOnlyTheStablePaginationContract() {
        PageResponse<String> result = PageResponse.from(
                new PageImpl<>(List.of("item"), PageRequest.of(1, 1), 3));

        assertThat(result.content()).containsExactly("item");
        assertThat(result.number()).isEqualTo(1);
        assertThat(result.size()).isEqualTo(1);
        assertThat(result.totalElements()).isEqualTo(3);
        assertThat(result.totalPages()).isEqualTo(3);
    }
}
